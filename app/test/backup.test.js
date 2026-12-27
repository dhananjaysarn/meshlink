const test = require("node:test"), assert = require("node:assert");
const { spawnSync } = require("child_process");
const fs = require("fs"), path = require("path");
const { tmp, boot } = require("./helpers");
const run = (home, args, pass) => spawnSync(process.execPath, [path.join(__dirname, "../src/backup.js"), ...args], { env: { ...process.env, MESHLINK_HOME: home, MESHLINK_PASS: pass }, encoding: "utf8" });

test("backup on one device, restore on another keeps the same ID", async () => {
  const one = tmp(), two = tmp(), file = path.join(tmp(), "id.bak");
  const a = await boot({ dir: one, lan: false }); a.stop();
  assert.equal(run(one, ["save", file], "long passphrase").status, 0);
  assert.equal(run(two, ["restore", file], "wrong passphrase").status, 1);
  assert.ok(!fs.existsSync(path.join(two, "identity.json")));
  assert.equal(run(two, ["restore", file], "long passphrase").status, 0);
  const b = await boot({ dir: two, lan: false }); assert.equal(b.id, a.id); b.stop();
});
