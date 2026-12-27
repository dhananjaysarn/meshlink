"use strict";
// Internet transport: connects to a MeshLink relay over WebSocket (ws:// or wss://). Auto-reconnects. Zero dependencies.
const net = require("net"), tls = require("tls"), crypto = require("crypto"), EventEmitter = require("events");

function maskedFrame(str) {
  const p = Buffer.from(str), n = p.length, mask = crypto.randomBytes(4);
  const h = n < 126 ? Buffer.from([0x81, 0x80 | n]) : n < 65536 ? Buffer.from([0x81, 0x80 | 126, n >> 8, n & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 0x80 | 127; b.writeBigUInt64BE(BigInt(n), 2); return b; })();
  const d = Buffer.from(p); for (let i = 0; i < d.length; i++) d[i] ^= mask[i & 3];
  return Buffer.concat([h, mask, d]);
}
class RelayTransport extends EventEmitter {
  constructor(url, node) { super(); this.name = "relay"; this.url = new URL(url); this.node = node; this.sock = null; this.ready = false; this.closed = false; this.backoff = 1000; }
  async start() { this.connect(); return this; }
  connect() {
    if (this.closed) return;
    const u = this.url, secure = u.protocol === "wss:", port = Number(u.port || (secure ? 443 : 80));
    const s = (secure ? tls.connect({ host: u.hostname, port, servername: u.hostname }) : net.connect(port, u.hostname));
    this.sock = s; let buf = Buffer.alloc(0), upgraded = false, frag = [];
    const key = crypto.randomBytes(16).toString("base64");
    s.once(secure ? "secureConnect" : "connect", () => s.write(`GET / HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
    s.on("data", d => {
      buf = Buffer.concat([buf, d]);
      if (!upgraded) { const i = buf.indexOf("\r\n\r\n"); if (i < 0) return; if (!buf.subarray(0, i).toString().startsWith("HTTP/1.1 101")) return s.destroy(); buf = buf.subarray(i + 4); upgraded = true; }
      for (;;) {
        if (buf.length < 2) return;
        const fin = !!(buf[0] & 128), op = buf[0] & 15; let len = buf[1] & 127, off = 2;
        if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + len) return;
        const data = buf.subarray(off, off + len); buf = buf.subarray(off + len);
        if (op === 8) return s.destroy(); if (op === 9 || op === 10) continue;
        frag.push(data); if (fin) { const t = Buffer.concat(frag).toString("utf8"); frag = []; this.onText(t); }
      }
    });
    s.on("error", () => {});
    s.on("close", () => { this.ready = false; this.sock = null; if (!this.closed) { setTimeout(() => this.connect(), this.backoff).unref(); this.backoff = Math.min(this.backoff * 2, 30000); } });
  }
  onText(text) {
    let f; try { f = JSON.parse(text); } catch { return; }
    if (f.t === "challenge") {
      const me = this.node.me;
      const sig = me.sign(Buffer.from("mlp1-relay-auth" + f.nonce));
      return this.raw({ t: "auth", card: me.card().toString("base64"), sig: sig.toString("base64"), name: this.node.name, mode: this.node.mode });
    }
    if (f.t === "ready") { this.ready = true; this.backoff = 1000; this.emit("ready"); this.node.announce(); this.node.flush(); return; }
    this.emit("frame", f, null);
  }
  raw(o) { if (this.sock && !this.sock.destroyed) { this.sock.write(maskedFrame(JSON.stringify(o))); return true; } return false; }
  sendTo(id, frame) { return this.ready && this.raw(frame); }
  broadcast(frame) {
    if (!frame || !this.ready) return false;
    if (frame.t === "hello") return this.raw(frame);
    return this.raw(frame);
  }
  lookup(id) { return this.ready && this.raw({ t: "lookup", id }); }
  close() { this.closed = true; try { this.sock && this.sock.destroy(); } catch {} }
}
module.exports = { RelayTransport };
