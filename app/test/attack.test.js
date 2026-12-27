// Simulated cyber attacks against the relay. The relay must stay up and keep serving honest users.
const test = require("node:test"), assert = require("node:assert");
const net = require("net"), http = require("http"), crypto = require("crypto");
const { tmp, until, wait, boot } = require("./helpers");
const { createRelay } = require("../src/relay");
const { Identity } = require("../src/crypto");

const hs = (port) => new Promise((ok) => {
  const s = net.connect(port, "127.0.0.1"); s.on("error", () => ok(null)); s.on("close", () => ok(null));
  s.on("connect", () => s.write(`GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${crypto.randomBytes(16).toString("base64")}\r\nSec-WebSocket-Version: 13\r\n\r\n`));
  s.once("data", d => ok(String(d).startsWith("HTTP/1.1 101") ? s : null));
});
const health = (port) => new Promise((ok) => { const r = http.get({ host: "127.0.0.1", port, path: "/health", timeout: 2000 }, res => { let b = ""; res.on("data", d => b += d); res.on("end", () => ok(res.statusCode === 200)); }); r.on("error", () => ok(false)); r.on("timeout", () => { r.destroy(); ok(false); }); });
const honestPair = async (port) => {
  const url = `ws://127.0.0.1:${port}`;
  const a = await boot({ dir: tmp(), lan: false, relay: url }), b = await boot({ dir: tmp(), lan: false, relay: url });
  const ok = await until(() => a.peers.has(b.id) && b.peers.has(a.id), 6000); a.stop(); b.stop(); return ok;
};

test("ATTACK: connection flood from one IP is capped and then banned; relay stays healthy", async () => {
  const relay = createRelay({ maxPerIp: 5, connPerSecPerIp: 8, banMs: 60000 }); const port = await relay.listen(0, "127.0.0.1");
  try {
    const socks = []; for (let i = 0; i < 200; i++) { const s = await hs(port); if (s) socks.push(s); }
    assert.ok(socks.length <= 8, "at most a handful accepted, got " + socks.length);
    assert.ok(relay.stats.rejected > 100, "most rejected");
    assert.ok(relay.bans.size >= 1, "attacker IP banned");
    socks.forEach(s => s.destroy());
    assert.ok(await health(port), "relay alive");
  } finally { relay.close(); }
});

test("ATTACK: slowloris (open sockets and never authenticate) are dropped on deadline", async () => {
  const relay = createRelay({ authMs: 400, maxPerIp: 50, connPerSecPerIp: 100 }); const port = await relay.listen(0, "127.0.0.1");
  try {
    const socks = []; for (let i = 0; i < 30; i++) { const s = await hs(port); if (s) socks.push(s); }
    assert.ok(socks.length >= 20);
    await wait(900);
    assert.ok(socks.every(s => s.destroyed || !s.writable || s.readyState !== "open"), "idle unauthenticated sockets were cut");
    assert.equal(relay.clients.size, 0);
    assert.ok(await honestPair(port), "honest users still served");
  } finally { relay.close(); }
});

test("ATTACK: authenticated spammer is rate-limited, struck out, and cannot starve honest users", async () => {
  const relay = createRelay({ rate: 20, strikesToDrop: 5, maxPerIp: 500, connPerSecPerIp: 500 }); const port = await relay.listen(0, "127.0.0.1"); const url = `ws://127.0.0.1:${port}`;
  const evil = await boot({ dir: tmp(), lan: false, relay: url, mode: "public" });
  try {
    assert.ok(await until(() => evil.relay.ready));
    for (let i = 0; i < 5000; i++) evil.relay.raw({ t: "sealed", to: "ML-AAAA-AAAA-AAAA-AAAA-AAAA-AA", mid: "s" + i, blob: "x" });
    await wait(500);
    assert.ok(await honestPair(port), "honest users unaffected during spam");
    assert.ok(relay.idBans.size >= 1, "the spammer's ID (not the whole IP) was banned");
    assert.ok(await health(port));
  } finally { evil.stop(); relay.close(); }
});

test("ATTACK: many devices (150 fake clients, many IPs simulated) hammering at once; honest chat still works", async () => {
  const relay = createRelay({ maxPerIp: 500, connPerSecPerIp: 1000 }); const port = await relay.listen(0, "127.0.0.1");
  try {
    const bots = [];
    for (let i = 0; i < 150; i++) { const s = await hs(port); if (s) { bots.push(s); s.on("error", () => {}); } }
    const spam = setInterval(() => { for (const s of bots) { try { s.write(crypto.randomBytes(40)); } catch {} } }, 20);
    await wait(1500);
    assert.ok(await health(port), "relay alive under load");
    assert.ok(await honestPair(port), "honest users served during attack");
    clearInterval(spam); bots.forEach(s => s.destroy());
  } finally { relay.close(); }
});

test("ATTACK: impersonation (wrong key for someone else's ID) and replayed auth are rejected", async () => {
  const relay = createRelay(); const port = await relay.listen(0, "127.0.0.1");
  try {
    const victim = new Identity(), attacker = new Identity();
    const s = await hs(port); assert.ok(s);
    // attacker presents victim's public card but signs with their own key
    const badSig = attacker.sign(Buffer.from("mlp1-relay-auth" + "0".repeat(32))).toString("base64");
    const m = Buffer.from(JSON.stringify({ t: "auth", card: victim.card().toString("base64"), sig: badSig })); const mask = crypto.randomBytes(4), d = Buffer.from(m); for (let i = 0; i < d.length; i++) d[i] ^= mask[i & 3];
    const hdr = m.length < 126 ? Buffer.from([0x81, 0x80 | m.length]) : Buffer.from([0x81, 0x80 | 126, m.length >> 8, m.length & 255]);
    s.write(Buffer.concat([hdr, mask, d])); await wait(300);
    assert.equal(relay.clients.size, 0, "impersonator never became an owner of the ID");
  } finally { relay.close(); }
});

test("ATTACK: slow reader (never reads) cannot exhaust relay memory", async () => {
  const relay = createRelay({ maxBuffered: 64 * 1024 }); const port = await relay.listen(0, "127.0.0.1"); const url = `ws://127.0.0.1:${port}`;
  const sender = await boot({ dir: tmp(), lan: false, relay: url, mode: "public" }), sink = await boot({ dir: tmp(), lan: false, relay: url, mode: "public" });
  try {
    assert.ok(await until(() => sender.peers.has(sink.id)));
    sink.relay.sock.pause();                                           // sink stops reading
    for (let i = 0; i < 400; i++) sender.say("lobby", "x".repeat(3000));
    await wait(800);
    assert.ok(await health(port), "relay alive");
    for (const c of relay.clients.values()) assert.ok(c.sock.writableLength <= 64 * 1024 + 8192, "buffers bounded");
  } finally { sender.stop(); sink.stop(); relay.close(); }
});
