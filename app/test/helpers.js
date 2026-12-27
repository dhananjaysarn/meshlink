const fs = require("fs"), os = require("os"), path = require("path");
const { boot } = require("../src/boot");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "ml-"));
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 4000) { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await wait(25); } return false; }
let port = 48000 + Math.floor(Math.random() * 1000);
// each LAN test uses its own UDP port so tests never see each other
const nextUdp = () => port++;
module.exports = { tmp, wait, until, boot, nextUdp };
