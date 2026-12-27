const test = require("node:test"), assert = require("node:assert");
const http = require("http");
const { tmp, until, wait } = require("./helpers");
const { startGui } = require("../src/gui");
const { createRelay } = require("../src/relay");

function req(g, method, path, body, token = g.token, host) {
  return new Promise((ok, no) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: "127.0.0.1", port: g.port, method, path: path + (path.includes("?") ? "&" : "?") + (token ? "t=" + token : ""), headers: { host: host || `127.0.0.1:${g.port}`, "content-type": "application/json", ...(data ? { "content-length": Buffer.byteLength(data) } : {}) } }, res => {
      let b = ""; res.on("data", d => b += d); res.on("end", () => { let j; try { j = JSON.parse(b); } catch { j = b; } ok({ status: res.statusCode, body: j, headers: res.headers }); });
    });
    r.on("error", no); if (data) r.write(data); r.end();
  });
}

test("GUI: page loads, API needs token, wrong Host header refused", async () => {
  const g = await startGui({ dir: tmp(), lan: false, guiPort: 0, name: "gui" });
  try {
    const page = await req(g, "GET", "/", null, ""); assert.equal(page.status, 200); assert.match(String(page.body), /MeshLink/);
    assert.ok(!String(page.body).includes("__TOKEN__"), "token injected");
    assert.match(page.headers["content-security-policy"], /default-src/);
    assert.equal((await req(g, "GET", "/api/state", null, "wrong")).status, 401);
    assert.equal((await req(g, "GET", "/api/state", null, g.token, "evil.com")).status, 403, "DNS rebinding blocked");
    const st = await req(g, "GET", "/api/state"); assert.equal(st.status, 200); assert.equal(st.body.id, g.node.id); assert.equal(st.body.name, "gui");
  } finally { g.close(); }
});

test("GUI: bad input never crashes the server", async () => {
  const g = await startGui({ dir: tmp(), lan: false, guiPort: 0 });
  try {
    for (const [p, b] of [["/api/send", { id: "bad", text: "x" }], ["/api/add", {}], ["/api/mode", { mode: "zzz" }], ["/api/say", { room: "x", text: "y" }], ["/api/accept", { id: "nope" }], ["/api/nothing", {}], ["/api/block", { id: null }]]) {
      const r = await req(g, "POST", p, b); assert.ok([200, 400, 404].includes(r.status), p + " -> " + r.status);
    }
    const raw = await new Promise(ok => { const r = http.request({ host: "127.0.0.1", port: g.port, method: "POST", path: "/api/send?t=" + g.token, headers: { host: `127.0.0.1:${g.port}` } }, res => { res.resume(); res.on("end", () => ok(res.statusCode)); }); r.write("{not json"); r.end(); });
    assert.equal(raw, 400);
    const big = await new Promise(ok => { const r = http.request({ host: "127.0.0.1", port: g.port, method: "POST", path: "/api/send?t=" + g.token, headers: { host: `127.0.0.1:${g.port}` } }, res => { res.resume(); res.on("end", () => ok(res.statusCode)); }); r.on("error", () => ok("closed")); r.write("x".repeat(200000)); r.end(); });
    assert.ok(big === 400 || big === "closed");
    assert.equal((await req(g, "GET", "/api/state")).status, 200, "still alive");
  } finally { g.close(); }
});

test("GUI: two GUIs chat end to end through a relay (request, accept, private msg, room, history)", async () => {
  const relay = createRelay(); const rp = await relay.listen(0, "127.0.0.1"); const url = `ws://127.0.0.1:${rp}`;
  const A = await startGui({ dir: tmp(), lan: false, guiPort: 0, name: "alice", relay: url });
  const B = await startGui({ dir: tmp(), lan: false, guiPort: 0, name: "bob", relay: url });
  try {
    assert.ok(await until(async () => (await req(A, "GET", "/api/state")).body.peers.some(p => p.id === B.node.id), 5000));
    assert.equal((await req(A, "POST", "/api/add", { id: B.node.id, note: "hello" })).status, 200);
    assert.ok(await until(async () => (await req(B, "GET", "/api/state")).body.requests.length === 1));
    assert.equal((await req(B, "POST", "/api/accept", { id: A.node.id })).status, 200);
    assert.ok(await until(async () => (await req(A, "GET", "/api/state")).body.contacts.length === 1));
    assert.equal((await req(A, "POST", "/api/send", { id: B.node.id, text: "<b>hi</b> bob" })).status, 200);
    assert.ok(await until(async () => (await req(B, "GET", "/api/history?k=" + encodeURIComponent(A.node.id))).body.some(m => m.text === "<b>hi</b> bob")));
    await req(A, "POST", "/api/say", { room: "lobby", text: "public hello" });
    assert.ok(await until(async () => (await req(B, "GET", "/api/history?k=room:lobby")).body.some(m => m.text === "public hello")));
    const bad = await req(A, "POST", "/api/mode", { mode: "private" }); assert.equal(bad.status, 200);
    assert.equal((await req(A, "POST", "/api/say", { room: "lobby", text: "x" })).status, 400, "private mode cannot post publicly");
  } finally { A.close(); B.close(); relay.close(); }
});
