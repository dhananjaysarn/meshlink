const test = require("node:test"), assert = require("node:assert");
const net = require("net"), crypto = require("crypto");
const { tmp, until, wait, boot } = require("./helpers");
const { createRelay, encode } = require("../src/relay");
const { Identity } = require("../src/crypto");

function wsClient(port) {
  return new Promise((ok, no) => {
    const s = net.connect(port, "127.0.0.1"); const key = crypto.randomBytes(16).toString("base64");
    s.on("connect", () => s.write(`GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
    s.once("data", () => ok(s)); s.on("error", () => {}); setTimeout(() => no(new Error("timeout")), 3000);
  });
}
const masked = (str) => { const p = Buffer.from(str), m = crypto.randomBytes(4), d = Buffer.from(p); for (let i = 0; i < d.length; i++) d[i] ^= m[i & 3]; return Buffer.concat([Buffer.from([0x81, 0x80 | p.length]), m, d]); };

test("relay survives garbage, huge frames, unmasked frames, bad auth, and keeps serving", async () => {
  const relay = createRelay({ maxPerIp: 500, connPerSecPerIp: 500 }); const port = await relay.listen(0, "127.0.0.1");
  try {
    for (let i = 0; i < 30; i++) { const s = await wsClient(port); s.write(crypto.randomBytes(1 + Math.floor(Math.random() * 300))); s.destroy(); }
    const s2 = await wsClient(port); s2.write(Buffer.from([0x81, 0x05, 1, 2, 3, 4, 5])); s2.destroy();                       // unmasked
    const s3 = await wsClient(port); s3.write(Buffer.from([0x81, 0xff, 0, 0, 0, 0, 0x10, 0, 0, 0])); s3.destroy();           // claims 256MB
    const s4 = await wsClient(port); s4.write(masked(JSON.stringify({ t: "auth", card: "AAAA", sig: "AAAA" }))); await wait(100); s4.destroy();
    const s5 = await wsClient(port); s5.write(masked(JSON.stringify({ t: "sealed", to: "x" }))); s5.destroy();               // before auth
    await wait(200);
    const a = await boot({ dir: tmp(), lan: false, relay: `ws://127.0.0.1:${port}` }), b = await boot({ dir: tmp(), lan: false, relay: `ws://127.0.0.1:${port}` });
    assert.ok(await until(() => a.peers.has(b.id) && b.peers.has(a.id), 5000), "relay still works after abuse"); a.stop(); b.stop();
  } finally { relay.close(); }
});

test("node ignores malformed / hostile frames without throwing", async () => {
  const a = await boot({ dir: tmp(), lan: false, name: "a" });
  const other = new Identity();
  const junk = [null, 1, "x", [], {}, { t: "hello" }, { t: "hello", card: "zzz" }, { t: "sealed" }, { t: "sealed", to: a.id, mid: "m", blob: "AAAA" }, { t: "sealed", to: a.id, mid: 5, blob: {} },
    { t: "room" }, { t: "room", room: "lobby", mid: "x", card: other.card().toString("base64"), sig: "AAAA", ts: Date.now() }, { t: "room", room: "lobby", mid: "y", card: other.card().toString("base64"), sig: other.sign(Buffer.from("zzz")).toString("base64"), ts: 1 },
    { t: "hello", card: other.card().toString("base64"), name: "x".repeat(10000), mode: "hax", rooms: "notarray" }, { t: "relayfwd" }, { t: "__proto__", a: 1 }, JSON.parse('{"t":"hello","__proto__":{"x":1}}')];
  const fake = { on() {}, broadcast: () => false, sendTo: () => false };
  for (const j of junk) assert.doesNotThrow(() => a.onFrame(j, null, fake));
  assert.ok(a.peers.get(other.id).name.length <= 32, "names are capped");
  assert.equal(a.state.rooms.lobby.joined, true); a.stop();
});

test("hostile text is stored as plain text (no control chars) and long text is capped", async () => {
  const a = await boot({ dir: tmp(), lan: false }), b = new Identity();
  a.peers.set(b.id, { id: b.id, card: b.card(), name: "b", mode: "public", rooms: [], seenAt: Date.now(), via: new Set([{ sendTo: () => true, broadcast: () => true }]) });
  const r = a.send(b.id, "hi\u0000\u0007\u001b[31m" + "x".repeat(10000));
  assert.ok(!/[\u0000-\u001f]/.test(r.text)); assert.ok(r.text.length <= 4000); a.stop();
});

test("state survives restart; corrupted state file does not crash startup", async () => {
  const dir = tmp(); const a = await boot({ dir, lan: false, name: "keep" }); a.join("games"); const id = a.id; a.stop();
  const b = await boot({ dir, lan: false }); assert.equal(b.id, id); assert.equal(b.name, "keep"); assert.ok(b.state.rooms.games); b.stop();
  require("fs").writeFileSync(dir + "/state.json", "{{{ not json");
  const c = await boot({ dir, lan: false }); assert.equal(c.id, id, "identity kept even if state is corrupt"); c.stop();
});

test("scale: 60 clients on one relay all discover and a room message reaches everyone", async () => {
  const relay = createRelay({ maxPerIp: 500, connPerSecPerIp: 500 }); const port = await relay.listen(0, "127.0.0.1"); const url = `ws://127.0.0.1:${port}`;
  const N = 60, nodes = [];
  try {
    for (let i = 0; i < N; i++) nodes.push(await boot({ dir: tmp(), lan: false, relay: url, name: "n" + i, mode: "public" }));
    assert.ok(await until(() => relay.clients.size === N, 15000), "all connected");
    assert.ok(await until(() => nodes.every(n => n.peers.size >= N - 1), 20000), "everyone sees everyone");
    nodes[0].say("lobby", "to all 60");
    assert.ok(await until(() => nodes.slice(1).every(n => n.history("room:lobby").some(m => m.text === "to all 60")), 15000), "room message reaches all");
  } finally { nodes.forEach(n => n.stop()); relay.close(); }
});

test("relay rate-limits a flooding client but honest users are unaffected", async () => {
  const relay = createRelay({ maxPerIp: 500, connPerSecPerIp: 500 }); const port = await relay.listen(0, "127.0.0.1"); const url = `ws://127.0.0.1:${port}`;
  const evil = await boot({ dir: tmp(), lan: false, relay: url, mode: "public" });
  const b = await boot({ dir: tmp(), lan: false, relay: url, mode: "public" }), c = await boot({ dir: tmp(), lan: false, relay: url, mode: "public" });
  try {
    assert.ok(await until(() => b.peers.has(c.id) && c.peers.has(b.id)));
    for (let i = 0; i < 2000; i++) evil.relay.raw({ t: "room", room: "lobby", mid: "f" + i, name: "e", text: "spam", ts: Date.now(), card: "", sig: "" });
    await wait(300);
    b.say("lobby", "still fine");
    assert.ok(await until(() => c.history("room:lobby").some(m => m.text === "still fine")), "honest delivery continues during flood");
    assert.ok(!c.history("room:lobby").some(m => m.text === "spam"), "unsigned spam never accepted");
  } finally { evil.stop(); b.stop(); c.stop(); relay.close(); }
});
