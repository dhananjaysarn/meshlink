// Joins the app into one file (dist/meshlink.js) so it can be packed into a single executable.
const fs = require("fs"), path = require("path");
const root = path.join(__dirname, "..");
const mods = ["crypto", "store", "node", "lan", "relay", "relayclient", "boot", "gui"];
const html = fs.readFileSync(path.join(root, "public/index.html"), "utf8");
let out = 'const __m = {}, __c = {}, __native = require;\nfunction __r(n) { if (!n.startsWith("./")) return __native(n); const k = n.slice(2); if (!__c[k]) { __c[k] = { exports: {} }; __m[k](__c[k], __c[k].exports, __r); } return __c[k].exports; }\n';
for (const n of mods) {
  let src = fs.readFileSync(path.join(root, "src", n + ".js"), "utf8").replace(/\r\n/g, "\n").replace(/^#!.*\n/, "");
  if (n === "gui") {
    const line = /const html = fs\.readFileSync\([^\n]*\n/;
    if (!line.test(src)) throw new Error("html line not found");
    src = src.replace(line, () => "const html = " + JSON.stringify(html) + ";\n");
  }
  out += `__m[${JSON.stringify(n)}] = function (module, exports, require) {\n${src}\n};\n`;
}
out += `
process.on("uncaughtException", e => console.error("recovered:", e && e.message));
process.on("unhandledRejection", e => console.error("recovered:", e && e.message));
const noOpen = process.argv.includes("--no-open");
__r("./gui").startGui().then(g => {
  if (process.env.MESHLINK_PORT_FILE) require("fs").writeFileSync(process.env.MESHLINK_PORT_FILE, String(g.port));
  console.log("MeshLink is running: " + g.url + "\\nKeep this window open. Close it to quit.");
  if (noOpen) return;
  const { spawn } = require("child_process");
  const c = process.platform === "win32" ? ["cmd", ["/c", "start", "", g.url]] : process.platform === "darwin" ? ["open", [g.url]] : ["xdg-open", [g.url]];
  const p = spawn(c[0], c[1], { stdio: "ignore", detached: true }); p.on("error", () => {}); p.unref();
}).catch(e => { console.error("could not start:", e.message); setTimeout(() => process.exit(1), 15000); });
`;
fs.mkdirSync(path.join(root, "dist"), { recursive: true });
fs.writeFileSync(path.join(root, "dist/meshlink.js"), out);
fs.writeFileSync(path.join(root, "dist/sea.json"), JSON.stringify({ main: "dist/meshlink.js", output: "dist/sea.blob", disableExperimentalSEAWarning: true }));
