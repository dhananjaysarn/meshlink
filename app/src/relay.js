#!/usr/bin/env node
"use strict";
// MeshLink relay: a tiny free server anyone can host (PC, Raspberry Pi, free cloud VM).
// It forwards opaque frames by unique ID. It can NOT read private messages (sealed end-to-end).
// Run:  node src/relay.js [port]      Env: PORT, MAX_CLIENTS, MAX_PER_IP, RATE
//
// ABUSE RESISTANCE (built in):
//  - challenge/response auth: a client must sign a fresh nonce with its private key to own an ID (no passwords to steal)
//  - per-IP connection cap, new-connection rate limit, and temporary bans for abusers
//  - per-client token-bucket rate limit + strike system (repeat offenders are disconnected, then IP-banned)
//  - auth deadline: unauthenticated sockets are dropped after a few seconds (slowloris defence)
//  - idle timeout, max frame size, bounded buffers, bounded backpressure (slow readers are dropped, never queued forever)
//  - global fan-out budget so one room message cannot be amplified into a flood
//  - never throws: every handler is guarded; the process also survives unexpected errors
const http = require("http"), crypto = require("crypto");
const { verifyCard, verifySig } = require("./crypto");

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const accept = (key) => crypto.createHash("sha1").update(key + GUID).digest("base64");
function encode(str) {
  const p = Buffer.from(str), n = p.length;
  const h = n < 126 ? Buffer.from([0x81, n]) : n < 65536 ? Buffer.from([0x81, 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
  return Buffer.concat([h, p]);
}
class Parser {
  constructor(onText, onClose, maxFrame) { this.buf = Buffer.alloc(0); this.onText = onText; this.onClose = onClose; this.frag = []; this.fragLen = 0; this.max = maxFrame; }
  push(d) {
    this.buf = Buffer.concat([this.buf, d]);
    if (this.buf.length > this.max * 2 + 16) return this.onClose(1009);
    for (;;) {
      if (this.buf.length < 2) return;
      const b0 = this.buf[0], b1 = this.buf[1], fin = !!(b0 & 128), op = b0 & 15, masked = !!(b1 & 128);
      let len = b1 & 127, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; const big = this.buf.readBigUInt64BE(2); if (big > BigInt(this.max)) return this.onClose(1009); len = Number(big); off = 10; }
      if (len > this.max) return this.onClose(1009);
      if (!masked) return this.onClose(1002);
      if (this.buf.length < off + 4 + len) return;
      const mask = this.buf.subarray(off, off + 4); const data = Buffer.from(this.buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      this.buf = this.buf.subarray(off + 4 + len);
      if (op === 8) return this.onClose(1000);
      if (op === 9 || op === 10) continue;
      this.fragLen += data.length; if (this.fragLen > this.max) return this.onClose(1009);
      this.frag.push(data);
      if (fin) { const full = Buffer.concat(this.frag); this.frag = []; this.fragLen = 0; this.onText(full.toString("utf8")); }
    }
  }
}

function createRelay(o = {}) {
  const cfg = {
    maxClients: o.maxClients || Number(process.env.MAX_CLIENTS) || 5000,
    maxPerIp: o.maxPerIp || Number(process.env.MAX_PER_IP) || 20,
    connPerSecPerIp: o.connPerSecPerIp || 10,
    rate: o.rate || Number(process.env.RATE) || 60,           // frames/sec per client (burst = 2x)
    maxFrame: o.maxFrame || 256 * 1024,
    authMs: o.authMs || 8000, idleMs: o.idleMs || 120000,
    maxBuffered: o.maxBuffered || 2 * 1024 * 1024,            // slow readers are dropped past this
    strikesToDrop: 5, strikesToBan: 3, banMs: o.banMs || 10 * 60 * 1000,
    roomFanout: o.roomFanout || 2000,                         // max recipients per room message
    trustProxy: !!o.trustProxy
  };
  const clients = new Map(), rooms = new Map(), ips = new Map(), bans = new Map(), offences = new Map(), idBans = new Map();
  const stats = { accepted: 0, rejected: 0, banned: 0, dropped: 0, frames: 0 };
  const ipOf = (req) => { const x = cfg.trustProxy && req.headers["x-forwarded-for"]; return (x ? String(x).split(",")[0].trim() : req.socket.remoteAddress) || "?"; };
  const ipState = (ip) => { let s = ips.get(ip); if (!s) ips.set(ip, s = { n: 0, stamps: [] }); return s; };
  const idBanned = (id) => { const t = idBans.get(id); if (!t) return false; if (Date.now() > t) { idBans.delete(id); return false; } return true; };
  const isBanned = (ip) => { const t = bans.get(ip); if (!t) return false; if (Date.now() > t) { bans.delete(ip); return false; } return true; };
  const offend = (ip) => { const n = (offences.get(ip) || 0) + 1; offences.set(ip, n); if (n >= cfg.strikesToBan) { bans.set(ip, Date.now() + cfg.banMs); offences.delete(ip); stats.banned++; } };

  const server = http.createServer((req, res) => {
    try {
      if (req.url === "/health") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ ok: true, clients: clients.size })); }
      if (req.url === "/stats") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ clients: clients.size, rooms: rooms.size, ...stats, banned_ips: bans.size })); }
      res.writeHead(200, { "content-type": "text/plain" }); res.end("MeshLink relay. Connect with a MeshLink client.\n");
    } catch {}
  });
  server.headersTimeout = 10000; server.requestTimeout = 15000; server.keepAliveTimeout = 5000; server.maxHeadersCount = 50;
  server.on("clientError", (e, sock) => { try { sock.destroy(); } catch {} });

  const send = (c, obj) => {
    try {
      if (!c.sock || c.sock.destroyed) return false;
      if (c.sock.writableLength > cfg.maxBuffered) { stats.dropped++; c.sock.destroy(); return false; }   // slow/stalled reader: cut it loose
      c.sock.write(encode(JSON.stringify(obj))); return true;
    } catch { return false; }
  };
  const roomsOf = (c) => c.rooms;
  const leaveAllRooms = (c) => { for (const r of c.rooms) { const s = rooms.get(r); if (s) { s.delete(c.id); if (!s.size) rooms.delete(r); } } c.rooms = new Set(); };
  const drop = (c) => {
    if (c.timer) clearTimeout(c.timer); if (c.idle) clearTimeout(c.idle);
    if (c.id && clients.get(c.id) === c) { clients.delete(c.id); leaveAllRooms(c); }
    if (!c.counted) return; c.counted = false; const s = ips.get(c.ip); if (s) { s.n = Math.max(0, s.n - 1); if (!s.n && !s.stamps.length) ips.delete(c.ip); }
  };
  const helloOf = (o) => ({ t: "hello", card: o.card.toString("base64"), name: o.name, mode: o.mode, rooms: [...o.rooms] });

  server.on("upgrade", (req, sock) => {
    let c;
    try {
      const ip = ipOf(req), key = req.headers["sec-websocket-key"];
      sock.on("error", () => {});
      if (!key || isBanned(ip) || clients.size >= cfg.maxClients) { stats.rejected++; return sock.destroy(); }
      const st = ipState(ip), now = Date.now(); st.stamps = st.stamps.filter(t => now - t < 1000);
      if (st.n >= cfg.maxPerIp || st.stamps.length >= cfg.connPerSecPerIp) { stats.rejected++; offend(ip); return sock.destroy(); }
      st.stamps.push(now); st.n++;
      sock.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept(key) + "\r\n\r\n");
      sock.setNoDelay(true); stats.accepted++;
      const nonce = crypto.randomBytes(16).toString("hex");
      c = { sock, ip, id: null, counted: true, tokens: cfg.rate * 2, last: now, rooms: new Set(), strikes: 0, card: null, name: "", mode: "hybrid" };
      c.timer = setTimeout(() => { if (!c.id) sock.destroy(); }, cfg.authMs);          // must authenticate quickly
      const bump = () => { clearTimeout(c.idle); c.idle = setTimeout(() => sock.destroy(), cfg.idleMs); }; bump();
      const strike = () => { if (++c.strikes >= cfg.strikesToDrop) { if (c.id) idBans.set(c.id, Date.now() + cfg.banMs); else offend(ip); sock.destroy(); } };
      send(c, { t: "challenge", nonce });

      const onText = (text) => {
        try {
          bump(); stats.frames++;
          const t = Date.now(); c.tokens = Math.min(cfg.rate * 2, c.tokens + (t - c.last) / 1000 * cfg.rate); c.last = t;
          if (c.tokens < 1) return strike(); c.tokens -= 1;                               // over the limit: ignore + strike
          let f; try { f = JSON.parse(text); } catch { return strike(); }
          if (!f || typeof f !== "object" || Array.isArray(f)) return strike();
          if (!c.id) {
            if (f.t !== "auth") return strike();
            const card = Buffer.from(String(f.card || ""), "base64"); const v = verifyCard(card);
            if (!v || !verifySig(v.signPub, Buffer.from("mlp1-relay-auth" + nonce), Buffer.from(String(f.sig || ""), "base64"))) { offend(ip); return sock.destroy(); }
            if (idBanned(v.id)) return sock.destroy();
            const old = clients.get(v.id); if (old && old !== c) { old.sock.destroy(); drop(old); }
            c.id = v.id; c.card = card; c.name = String(f.name || "").replace(/[\u0000-\u001f]/g, "").slice(0, 32); c.mode = ["private", "public", "hybrid"].includes(f.mode) ? f.mode : "hybrid";
            clearTimeout(c.timer); clients.set(c.id, c); send(c, { t: "ready", id: c.id, clients: clients.size });
            if (c.mode !== "private") {
              // tell the newcomer about up to 200 visible peers, and tell them about the newcomer (bounded: no O(n^2) storms on huge relays)
              let n = 0; for (const [id, o] of clients) { if (id === c.id || o.mode === "private") continue; send(c, helloOf(o)); if (++n >= 200) break; }
              const mine = helloOf(c); n = 0; for (const [id, o] of clients) { if (id === c.id || o.mode === "private") continue; send(o, mine); if (++n >= 200) break; }
            }
            return;
          }
          if (f.t === "hello") {                                                    // presence/room update from the client: update server-side state only (no re-broadcast storm)
            leaveAllRooms(c);
            if (f.mode === "private") { c.mode = "private"; return; }
            c.name = String(f.name || "").replace(/[\u0000-\u001f]/g, "").slice(0, 32); c.mode = f.mode === "public" ? "public" : "hybrid";
            c.rooms = new Set((Array.isArray(f.rooms) ? f.rooms : []).slice(0, 20).map(r => String(r).slice(0, 24)));
            for (const r of c.rooms) { let s = rooms.get(r); if (!s) rooms.set(r, s = new Set()); s.add(c.id); }
            return;
          }
          if (f.t === "sealed") { const o = clients.get(String(f.to)); if (o) send(o, f); return; }       // direct, opaque
          if (f.t === "room") {
            const room = String(f.room), set = rooms.get(room); if (!set || !set.has(c.id)) return;            // must be a member to post
            let n = 0; for (const id of set) { if (id === c.id) continue; const o = clients.get(id); if (o) send(o, f); if (++n >= cfg.roomFanout) break; }
            return;
          }
          if (f.t === "lookup") { const o = clients.get(String(f.id)); if (o && o.mode !== "private") send(c, helloOf(o)); return; }
          strike();
        } catch { try { sock.destroy(); } catch {} }
      };
      const parser = new Parser(onText, () => { try { sock.destroy(); } catch {} }, cfg.maxFrame);
      sock.on("data", d => { try { parser.push(d); } catch { try { sock.destroy(); } catch {} } });
      sock.on("close", () => drop(c));
    } catch { try { sock.destroy(); } catch {} if (c) drop(c); }
  });
  const gc = setInterval(() => { const t = Date.now(); for (const [ip, until] of bans) if (t > until) bans.delete(ip); if (offences.size > 10000) offences.clear(); }, 30000); gc.unref();
  return {
    server, clients, rooms, stats, cfg, bans, idBans,
    listen: (port, host = "0.0.0.0") => new Promise((ok, no) => { server.once("error", no); server.listen(port, host, () => ok(server.address().port)); }),
    close: () => { clearInterval(gc); for (const c of clients.values()) try { c.sock.destroy(); } catch {} server.close(); }
  };
}
if (require.main === module) {
  process.on("uncaughtException", e => console.error("recovered:", e && e.message));
  process.on("unhandledRejection", e => console.error("recovered:", e && e.message));
  const port = Number(process.argv[2] || process.env.PORT || 8787);
  createRelay({ trustProxy: process.env.TRUST_PROXY === "1" }).listen(port).then(p => console.log(`MeshLink relay listening on port ${p}. Clients connect to ws://YOUR_HOST:${p}  (health: /health, stats: /stats)`)).catch(e => { console.error("cannot start:", e.message); process.exit(1); });
}
module.exports = { createRelay, encode, Parser, accept };
