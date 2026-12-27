"use strict";
// Tiny JSON file store. Identity secret is kept in a 0600 file. Atomic writes so a crash never corrupts data.
const fs = require("fs"), path = require("path"), os = require("os");
function defaultDir() { return process.env.MESHLINK_HOME || path.join(os.homedir(), ".meshlink"); }
class Store {
  constructor(dir) { this.dir = dir || defaultDir(); fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); }
  p(n) { return path.join(this.dir, n); }
  read(n, dflt) { try { return JSON.parse(fs.readFileSync(this.p(n), "utf8")); } catch { return dflt; } }
  write(n, obj, mode = 0o600) {
    const tmp = this.p(n + ".tmp");
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 1), { mode });
    fs.renameSync(tmp, this.p(n));
  }
}
module.exports = { Store };
