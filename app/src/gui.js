#!/usr/bin/env node
"use strict";
// MeshLink GUI: a simple web interface running ON YOUR OWN DEVICE (127.0.0.1 only). Nothing is sent to us or any company.
// Run:  node src/gui.js   -> opens http://127.0.0.1:7777 in your browser.
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const { boot } = require("./boot");

const TOKEN = crypto.randomBytes(16).toString("hex");   // blocks other websites/programs from driving your chat
const MAX_BODY = 64 * 1024;

function args() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "--name") o.name = a[++i]; else if (a[i] === "--mode") o.mode = a[++i]; else if (a[i] === "--relay") o.relay = a[++i];
    else if (a[i] === "--no-lan") o.lan = false; else if (a[i] === "--dir") o.dir = a[++i]; else if (a[i] === "--port") o.guiPort = Number(a[++i]);
    else if (a[i] === "--no-open") o.noOpen = true;
  }
  if (!o.relay && process.env.MESHLINK_RELAY) o.relay = process.env.MESHLINK_RELAY;
  return o;
}
function openBrowser(url) {
  const { spawn } = require("child_process");
  const cmd = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { const p = spawn(cmd[0], cmd[1], { stdio: "ignore", detached: true }); p.on("error", () => {}); p.unref(); } catch {}
}
const json = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { "content-type": "application/json", "cache-control": "no-store" }); res.end(b); };
const body = (req) => new Promise((ok, no) => { let n = 0, c = []; req.on("data", d => { n += d.length; if (n > MAX_BODY) { no(new Error("too large")); req.destroy(); } else c.push(d); }); req.on("end", () => { try { ok(JSON.parse(Buffer.concat(c).toString() || "{}")); } catch { no(new Error("bad json")); } }); req.on("error", no); });

async function startGui(o = {}) {
  const node = await boot(o);
  const sse = new Set();
  const push = (type, data) => { const m = `data: ${JSON.stringify({ type, data })}\n\n`; for (const r of sse) { try { r.write(m); } catch { sse.delete(r); } } };
  for (const ev of ["peer", "request", "contact", "message", "room-message", "status", "mode"]) node.on(ev, d => push(ev, d));
  const view = () => ({
    id: node.id, name: node.name, mode: node.mode, lan: !!node.lan, relay: node.relay ? { ready: !!node.relay.ready, url: String(node.relay.url) } : null,
    peers: node.peerList(), contacts: node.contactList().map(c => ({ id: c.id, name: c.name })), requests: Object.values(node.state.requestsIn).map(r => ({ id: r.id, name: r.name, note: r.note })),
    outgoing: Object.values(node.state.requestsOut).map(r => ({ id: r.id, note: r.note, sent: r.sent })), rooms: Object.keys(node.state.rooms), blocked: node.state.blocked, queued: node.state.queue.length
  });
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const server = http.createServer(async (req, res) => {
    try {
      const host = String(req.headers.host || "");
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) { res.writeHead(403); return res.end("forbidden"); }   // DNS-rebinding protection
      const u = new URL(req.url, "http://x");
      if (req.method === "GET" && u.pathname === "/") {
        if (process.env.MESHLINK_PAGE_KEY && u.searchParams.get("k") !== process.env.MESHLINK_PAGE_KEY) { res.writeHead(403); return res.end("forbidden"); } res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" }); return res.end(html.replace("__TOKEN__", TOKEN)); }
      if (u.searchParams.get("t") !== TOKEN && req.headers["x-token"] !== TOKEN) { res.writeHead(401); return res.end("unauthorized"); }
      if (req.method === "GET" && u.pathname === "/api/state") return json(res, 200, view());
      if (req.method === "GET" && u.pathname === "/api/history") { const k = String(u.searchParams.get("k") || ""); return json(res, 200, node.history(k).slice(-200)); }
      if (req.method === "GET" && u.pathname === "/api/events") {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" }); res.write("retry: 2000\n\n"); sse.add(res); req.on("close", () => sse.delete(res)); return;
      }
      if (req.method === "POST") {
        const b = await body(req); let r = {};
        switch (u.pathname) {
          case "/api/name": node.setName(b.name); break;
          case "/api/mode": node.setMode(b.mode); break;
          case "/api/add": node.request(b.id, b.note || ""); break;
          case "/api/accept": node.accept(b.id); break;
          case "/api/decline": node.decline(b.id); break;
          case "/api/remove": node.removeContact(b.id); break;
          case "/api/send": r = node.send(b.id, b.text); break;
          case "/api/join": r = { room: node.join(b.room) }; break;
          case "/api/leave": node.leave(String(b.room || "")); break;
          case "/api/say": r = node.say(b.room, b.text); break;
          case "/api/block": node.block(b.id); break;
          case "/api/unblock": node.unblock(b.id); break;
          case "/api/relay": { const { RelayTransport } = require("./relayclient"); if (node.relay) node.relay.close(); const rt = new RelayTransport(String(b.url), node); node.attach(rt); await rt.start(); node.relay = rt; break; }
          default: return json(res, 404, { error: "not found" });
        }
        return json(res, 200, { ok: true, ...r });
      }
      res.writeHead(404); res.end("not found");
    } catch (e) { json(res, 400, { error: String(e.message || e) }); }
  });
  const port = await new Promise((ok, no) => { server.once("error", no); server.listen(o.guiPort ?? 7777, "127.0.0.1", () => ok(server.address().port)); })
    .catch(() => new Promise(ok => { server.listen(0, "127.0.0.1", () => ok(server.address().port)); }));   // port busy -> pick another
  const url = `http://127.0.0.1:${port}/`;
  return { node, server, port, url, token: TOKEN, close: () => { for (const r of sse) try { r.end(); } catch {} server.close(); node.stop(); } };
}

// never crash: log and keep running
function hardening() {
  process.on("uncaughtException", e => console.error("recovered from error:", e && e.message));
  process.on("unhandledRejection", e => console.error("recovered from error:", e && e.message));
}
if (require.main === module) {
  hardening();
  const o = args();
  startGui(o).then(g => {
    console.log(`MeshLink is running.\nYour unique ID: ${g.node.id}\nOpen: ${g.url}\n(only this device can see this page; nothing is sent to any company)`);
    if (!o.noOpen) openBrowser(g.url);
    const bye = () => { g.close(); process.exit(0); }; process.on("SIGINT", bye); process.on("SIGTERM", bye);
  }).catch(e => { console.error("could not start:", e.message); process.exit(1); });
}
module.exports = { startGui };
