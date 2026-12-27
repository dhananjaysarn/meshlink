const test = require("node:test"), assert = require("node:assert");
const { tmp, wait, until, boot, nextUdp } = require("./helpers");
const { createRelay } = require("../src/relay");

async function lanPair(modeA = "hybrid", modeB = "hybrid") {
  const udp = nextUdp();
  const a = await boot({ dir: tmp(), name: "alice", mode: modeA, udpPort: udp, extraPorts: [udp + 5000], lanTargets: ["127.0.0.1"] });
  const b = await boot({ dir: tmp(), name: "bob", mode: modeB, udpPort: udp + 5000, extraPorts: [udp], lanTargets: ["127.0.0.1"] });
  return { a, b, udp };
}

test("unique IDs are valid, stable across restart", async () => {
  const dir = tmp();
  const a = await boot({ dir, lan: false, name: "x" }); const id = a.id; a.stop();
  const b = await boot({ dir, lan: false }); assert.equal(b.id, id); assert.match(id, /^ML-[A-Z2-7]{4}(-[A-Z2-7]{4}){4}-[A-Z2-7]{2}$/); b.stop();
});

test("mode must be private/public/hybrid", async () => {
  const a = await boot({ dir: tmp(), lan: false });
  assert.throws(() => a.setMode("weird"));
  for (const m of ["private", "public", "hybrid"]) { a.setMode(m); assert.equal(a.mode, m); }
  a.stop();
});

test("ID typo is rejected", async () => {
  const a = await boot({ dir: tmp(), lan: false });
  assert.throws(() => a.send("ML-AAAA-AAAA-AAAA-AAAA-AAAA-AA", "hi"), /invalid ID/);
  assert.throws(() => a.request("nonsense"), /invalid ID/);
  a.stop();
});

test("sealed box: only recipient reads, relay/eavesdropper cannot, tamper rejected", () => {
  const { Identity, seal, open } = require("../src/crypto");
  const a = new Identity(), b = new Identity(), e = new Identity(); const aad = Buffer.from("m1");
  const s = seal(a, b.dhPub, Buffer.from("secret"), aad);
  assert.equal(open(b, s, aad).body.toString(), "secret"); assert.equal(open(b, s, aad).id, a.id);
  assert.equal(open(e, s, aad), null); assert.equal(open(b, s, Buffer.from("m2")), null);
  const t = Buffer.from(s); t[50] ^= 1; assert.equal(open(b, t, aad), null);
  assert.ok(!s.includes(Buffer.from("secret")));
});

test("LAN offline: discover, request by ID, accept, private message, delivery receipt", async () => {
  const { a, b } = await lanPair();
  try {
    assert.ok(await until(() => a.peers.has(b.id) && b.peers.has(a.id)), "peers discover each other over LAN");
    a.request(b.id, "hi it is alice");
    assert.ok(await until(() => Object.keys(b.state.requestsIn).length === 1), "request arrives");
    assert.equal(b.state.requestsIn[a.id].note, "hi it is alice");
    b.accept(a.id);
    assert.ok(await until(() => a.state.contacts[b.id]), "alice becomes a contact after accept");
    const rec = a.send(b.id, "hello bob");
    assert.ok(await until(() => b.history(a.id).some(m => m.text === "hello bob")), "message arrives");
    assert.ok(await until(() => a.history(b.id).find(m => m.id === rec.id).status === "delivered"), "delivery receipt");
    assert.ok(await until(() => !a.state.queue.some(q => q.mid === rec.id)), "message purged from queue after ack");
  } finally { a.stop(); b.stop(); }
});

test("private mode is invisible and ignores strangers", async () => {
  const { a, b } = await lanPair("hybrid", "private");
  try {
    await wait(700);
    assert.ok(!a.peers.has(b.id), "private node is not discoverable");
    assert.throws(() => b.say("lobby", "x"), /private mode/);
    assert.throws(() => b.send(a.id, "x"), /private mode/);
  } finally { a.stop(); b.stop(); }
});

test("public rooms: signed messages, forged messages rejected", async () => {
  const { a, b } = await lanPair("public", "public");
  try {
    assert.ok(await until(() => a.peers.has(b.id) && b.peers.has(a.id)));
    a.say("lobby", "hello everyone");
    assert.ok(await until(() => b.history("room:lobby").some(m => m.text === "hello everyone")), "room message arrives");
    const before = b.history("room:lobby").length;
    b.onRoom({ t: "room", mid: "forged1", room: "lobby", name: "alice", text: "forged", ts: Date.now(), card: a.me.card().toString("base64"), sig: Buffer.alloc(64).toString("base64") }, {});
    assert.equal(b.history("room:lobby").length, before, "bad signature rejected");
  } finally { a.stop(); b.stop(); }
});

test("block stops messages", async () => {
  const { a, b } = await lanPair();
  try {
    assert.ok(await until(() => a.peers.has(b.id) && b.peers.has(a.id)));
    b.block(a.id); a.send(b.id, "spam");
    await wait(600); assert.equal(b.history(a.id).length, 0);
  } finally { a.stop(); b.stop(); }
});

test("internet relay: two nodes with no LAN find each other and chat by ID", async () => {
  const relay = createRelay(); const port = await relay.listen(0, "127.0.0.1");
  const url = `ws://127.0.0.1:${port}`;
  const a = await boot({ dir: tmp(), name: "alice", lan: false, relay: url });
  const b = await boot({ dir: tmp(), name: "bob", lan: false, relay: url });
  try {
    assert.ok(await until(() => a.peers.has(b.id) && b.peers.has(a.id), 5000), "peers meet through relay");
    a.request(b.id, "via internet"); assert.ok(await until(() => b.state.requestsIn[a.id]));
    b.accept(a.id); assert.ok(await until(() => a.state.contacts[b.id]));
    a.send(b.id, "over the internet"); assert.ok(await until(() => b.history(a.id).some(m => m.text === "over the internet")));
    a.say("lobby", "public hi"); assert.ok(await until(() => b.history("room:lobby").some(m => m.text === "public hi")));
  } finally { a.stop(); b.stop(); relay.close(); }
});

test("relay cannot read private messages", async () => {
  const relay = createRelay(); const port = await relay.listen(0, "127.0.0.1");
  const seen = []; const origSend = relay.server.listeners("upgrade")[0];
  const a = await boot({ dir: tmp(), name: "alice", lan: false, relay: `ws://127.0.0.1:${port}` });
  const b = await boot({ dir: tmp(), name: "bob", lan: false, relay: `ws://127.0.0.1:${port}` });
  try {
    assert.ok(await until(() => a.peers.has(b.id)));
    const orig = a.relay.raw.bind(a.relay); a.relay.raw = (o) => { seen.push(JSON.stringify(o)); return orig(o); };
    a.request(b.id, "x"); await until(() => b.state.requestsIn[a.id]); b.accept(a.id); await until(() => a.state.contacts[b.id]);
    a.send(b.id, "TOP-SECRET-PLAINTEXT");
    assert.ok(await until(() => b.history(a.id).some(m => m.text === "TOP-SECRET-PLAINTEXT")));
    assert.ok(!seen.join("").includes("TOP-SECRET-PLAINTEXT"), "plaintext never on the wire to relay");
  } finally { a.stop(); b.stop(); relay.close(); }
});

test("store-and-forward: message queued while offline is delivered when peer appears", async () => {
  const relay = createRelay(); const port = await relay.listen(0, "127.0.0.1"); const url = `ws://127.0.0.1:${port}`;
  const dirB = tmp();
  const a = await boot({ dir: tmp(), name: "alice", lan: false, relay: url });
  let b = await boot({ dir: dirB, name: "bob", lan: false, relay: url });
  try {
    assert.ok(await until(() => a.peers.has(b.id)));
    a.request(b.id, "x"); await until(() => b.state.requestsIn[a.id]); b.accept(a.id); await until(() => a.state.contacts[b.id]);
    const bid = b.id; b.stop(); await wait(300);
    a.send(bid, "while you were away");
    await wait(300); assert.ok(a.state.queue.some(q => q.to === bid), "kept in queue");
    b = await boot({ dir: dirB, lan: false, relay: url });
    assert.ok(await until(() => b.history(a.id).some(m => m.text === "while you were away"), 8000), "delivered after reconnect");
  } finally { a.stop(); b.stop(); relay.close(); }
});
