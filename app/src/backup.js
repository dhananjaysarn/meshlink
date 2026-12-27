#!/usr/bin/env node
"use strict";
// Move your ID to another device.   node src/backup.js save FILE   |   node src/backup.js restore FILE
// Uses MESHLINK_HOME or ~/.meshlink. Close MeshLink first.
const fs = require("fs"), readline = require("readline");
const { Store } = require("./store");
const { Identity } = require("./crypto");
const { exportBackup, importBackup } = require("./auth");

function ask(q) {
  return new Promise(ok => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
    let answered = false;
    rl.question(q, a => { answered = true; rl.close(); process.stdout.write("\n"); ok(a); });
    rl._writeToOutput = s => { if (s.includes(q)) process.stdout.write(q); };   // hide typed passphrase
    rl.on("close", () => { if (!answered) ok(""); });
  });
}
(async () => {
  const [cmd, file] = process.argv.slice(2);
  if (!["save", "restore"].includes(cmd) || !file) throw new Error("usage: node src/backup.js save|restore FILE");
  const store = new Store();
  const pass = process.env.MESHLINK_PASS || await ask("Passphrase (8+ characters): ");
  if (cmd === "save") {
    const saved = store.read("identity.json");
    if (!saved) throw new Error("no ID yet: start MeshLink once first");
    fs.writeFileSync(file, exportBackup(Identity.import(saved), pass), { mode: 0o600, flag: "wx" });
    console.log("Saved " + file);
  } else {
    const keys = importBackup(fs.readFileSync(file, "utf8").trim(), pass);
    if (!keys) throw new Error("wrong passphrase or damaged file");
    const id = Identity.import(keys).id;
    if (fs.existsSync(store.p("identity.json"))) fs.copyFileSync(store.p("identity.json"), store.p("identity.old-" + Date.now() + ".json"));
    store.write("identity.json", keys);
    console.log("Restored ID " + id);
  }
})().catch(e => { console.error("Error: " + e.message); process.exit(1); });
