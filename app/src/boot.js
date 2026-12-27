"use strict";
// Wires a MeshNode to LAN and/or Relay transports.
const { MeshNode } = require("./node");
const { LanTransport } = require("./lan");
const { RelayTransport } = require("./relayclient");
const { verifyCard } = require("./crypto");

async function boot(opts = {}) {
  const node = new MeshNode(opts);
  node.lan = null; node.relay = null;
  if (opts.lan !== false) {
    const lan = new LanTransport({ udpPort: opts.udpPort, tcpPort: opts.tcpPort, targets: opts.lanTargets, extraPorts: opts.extraPorts });
    await lan.start(node.id);
    // UDP hello -> learn TCP address of that peer -> hand to node as a normal hello frame
    lan.on("hello-udp", (f, rinfo, tcpPort) => {
      const v = verifyCard(Buffer.from(String(f.card || ""), "base64"));
      if (!v || v.id === node.id) return;
      lan.learn(v.id, rinfo.address, tcpPort);
      const { tcp, ...hello } = f;
      lan.emit("frame", hello, v.id);
    });
    // our own outgoing hellos over TCP identify us so the other side can reply on the same socket
    const origSendTo = lan.sendTo.bind(lan);
    lan.sendTo = (id, fr) => origSendTo(id, fr && fr.t === "hello" ? { ...fr, _from: node.id } : fr);
    node.attach(lan); node.lan = lan;
  }
  if (opts.relay) { const r = new RelayTransport(opts.relay, node); node.attach(r); await r.start(); node.relay = r; }
  node.start();
  return node;
}
module.exports = { boot };
