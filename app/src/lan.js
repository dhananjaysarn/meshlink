"use strict";
// LAN transport: works with NO internet on any shared Wi-Fi, router, or phone hotspot.
// UDP broadcast announces presence; TCP carries newline-delimited JSON frames between peers.
const dgram = require("dgram"), net = require("net"), os = require("os"), EventEmitter = require("events");
const PORT_UDP = 47810;
const MAX_FRAME = 256 * 1024;

function localAddrs() {
  const out = [];
  let nets = {}; try { nets = os.networkInterfaces(); } catch {}
  for (const list of Object.values(nets)) for (const a of list || []) if (a.family === "IPv4" && !a.internal) out.push(a);
  return out;
}
function broadcastAddrs() {
  const r = [];
  for (const a of localAddrs()) {
    const ip = a.address.split(".").map(Number), m = a.netmask.split(".").map(Number);
    r.push(ip.map((o, i) => (o & m[i]) | (~m[i] & 255)).join("."));
  }
  return r.length ? r : ["255.255.255.255"];
}

class LanTransport extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.name = "lan"; this.udpPort = opts.udpPort || PORT_UDP; this.tcpPort = opts.tcpPort || 0;
    this.targets = opts.targets || null; this.extraPorts = opts.extraPorts || [];                    // override broadcast targets (used by tests: ["127.0.0.1"])
    this.conns = new Map();                                 // peerId -> socket
    this.addrs = new Map();                                 // peerId -> {host,port}
    this.myId = null; this.closed = false;
  }
  async start(myId) {
    this.myId = myId;
    await new Promise((res, rej) => {
      this.server = net.createServer(s => this.accept(s));
      this.server.once("error", rej);
      this.server.listen(this.tcpPort, "0.0.0.0", () => { this.tcpPort = this.server.address().port; res(); });
    });
    this.udp = dgram.createSocket({ type: "udp4", reuseAddr: true });
    this.udp.on("error", () => {});
    this.udp.on("message", (m, r) => this.onUdp(m, r));
    await new Promise(res => this.udp.bind(this.udpPort, () => { try { this.udp.setBroadcast(true); } catch {} res(); }));
    return this;
  }
  onUdp(msg, rinfo) {
    if (msg.length > 8192) return;
    let f; try { f = JSON.parse(msg.toString("utf8")); } catch { return; }
    if (!f || f.t !== "hello" || !f.card) return;
    const port = Number(f.tcp); if (!(port > 0 && port < 65536)) return;
    this.hostFor = this.hostFor || new Map();
    this.emit("hello-udp", f, rinfo, port);
  }
  // hand a hello (from UDP) to the node and remember how to reach that peer over TCP
  learn(id, host, port) { this.addrs.set(id, { host, port }); }
  accept(sock) {
    sock.setNoDelay(true); this.read(sock, null);
  }
  read(sock, peerId) {
    let buf = "";
    sock.setEncoding("utf8");
    sock.on("data", d => {
      buf += d; if (buf.length > MAX_FRAME * 2) return sock.destroy();
      let i; while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (line.length > MAX_FRAME) continue;
        try { const f = JSON.parse(line); if (f && f.t === "hello" && f._from) { peerId = f._from; this.conns.set(peerId, sock); } this.emit("frame", f, peerId); } catch {}
      }
    });
    sock.on("error", () => {}); sock.on("close", () => { if (peerId && this.conns.get(peerId) === sock) this.conns.delete(peerId); });
  }
  connect(id) {
    return new Promise(res => {
      const a = this.addrs.get(id); if (!a) return res(null);
      const s = net.connect(a.port, a.host); let done = false;
      const fin = v => { if (!done) { done = true; res(v); } };
      s.setNoDelay(true); s.setTimeout(3000, () => { s.destroy(); fin(null); });
      s.once("connect", () => { s.setTimeout(0); this.conns.set(id, s); this.read(s, id); fin(s); });
      s.once("error", () => fin(null));
    });
  }
  sendTo(id, frame) {
    const line = JSON.stringify(frame) + "\n";
    const s = this.conns.get(id);
    if (s && !s.destroyed) { s.write(line); return true; }
    if (!this.addrs.has(id)) return false;
    this.connect(id).then(c => { if (c) c.write(line); });
    return true;
  }
  broadcast(frame) {
    if (!frame || this.closed || !this.udp) return false;
    if (frame.t === "hello") {
      const msg = Buffer.from(JSON.stringify({ ...frame, tcp: this.tcpPort }));
      for (const h of (this.targets || broadcastAddrs())) for (const p of [this.udpPort, ...this.extraPorts]) { try { this.udp.send(msg, p, h); } catch {} }
      return true;
    }
    // other frames: push to every connected peer
    let n = 0; const line = JSON.stringify(frame) + "\n";
    for (const [id, s] of this.conns) if (!s.destroyed) { s.write(line); n++; }
    for (const id of this.addrs.keys()) if (!this.conns.has(id)) { this.sendTo(id, frame); n++; }
    return n > 0;
  }
  close() { this.closed = true; try { this.udp && this.udp.close(); } catch {} try { this.server && this.server.close(); } catch {} for (const s of this.conns.values()) s.destroy(); }
}
module.exports = { LanTransport, PORT_UDP };
