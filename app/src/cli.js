#!/usr/bin/env node
"use strict";
// MeshLink CLI chat. Run:  node src/cli.js   (or: npx meshlink)
// Options: --name NAME  --mode private|public|hybrid  --relay ws://host:8787  --no-lan  --dir PATH
const readline = require("readline");
const { boot } = require("./boot");

function args() {
  const a = process.argv.slice(2), o = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i] === "--name") o.name = a[++i]; else if (a[i] === "--mode") o.mode = a[++i];
    else if (a[i] === "--relay") o.relay = a[++i]; else if (a[i] === "--no-lan") o.lan = false;
    else if (a[i] === "--dir") o.dir = a[++i]; else if (a[i] === "--help" || a[i] === "-h") o.help = true;
  }
  if (!o.relay && process.env.MESHLINK_RELAY) o.relay = process.env.MESHLINK_RELAY;
  return o;
}
const HELP = `
MeshLink commands
  /me                      show your unique ID and settings
  /name NAME               change your display name
  /mode private|public|hybrid
        private = invisible, contacts only      public = visible, open rooms      hybrid = visible + contacts (default)
  /peers                   who is nearby / online right now
  /add ID [note]           send a contact request to a unique ID
  /requests                list incoming requests      /accept ID      /decline ID
  /contacts                list contacts               /remove ID
  /msg ID text             private end-to-end encrypted message
  /chat ID                 open a private chat (then just type)      /back to leave
  /join ROOM               join a public room          /leave ROOM     /rooms
  /say ROOM text           post in a public room       /room ROOM  (then just type)
  /history [ID|room:NAME]  show saved messages
  /block ID   /unblock ID
  /relay URL               connect to an internet relay (ws://host:8787)
  /help   /quit
Tip: you can use the last 4 characters of an ID if they are unique among peers/contacts.`;

(async () => {
  const o = args();
  if (o.help) { console.log(HELP); return; }
  const node = await boot(o);
  let target = null; // {type:"chat",id} | {type:"room",room}
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "> " });
  const out = (s) => { readline.clearLine(process.stdout, 0); readline.cursorTo(process.stdout, 0); console.log(s); rl.prompt(true); };
  const label = (id) => (node.state.contacts[id]?.name || node.peers.get(id)?.name || "?") + " " + id;
  const resolve = (t) => {
    if (!t) return null; const full = require("./crypto").normId(t); if (full) return full;
    const q = t.toUpperCase().replace(/[^A-Z2-7]/g, ""); if (q.length < 4) return null;
    const all = [...new Set([...Object.keys(node.state.contacts), ...node.peers.keys(), ...Object.keys(node.state.requestsIn)])].filter(i => i.replace(/-/g, "").endsWith(q) || i.replace(/-/g, "").includes(q));
    return all.length === 1 ? all[0] : null;
  };
  console.log(`MeshLink  |  your unique ID: ${node.id}\nname: ${node.name}  mode: ${node.mode}  lan: ${node.lan ? "on (offline-capable)" : "off"}  relay: ${node.relay ? o.relay : "off"}\nType /help`);
  node.on("peer", p => out(`* found ${p.name} ${p.id} [${p.mode}]`));
  node.on("request", r => out(`* contact request from ${r.name} ${r.id}: "${r.note}"  ->  /accept ${r.id}`));
  node.on("contact", c => out(`* ${c.name} is now your contact (${c.id})`));
  node.on("message", m => out(`[private] ${m.name}: ${m.text}${m.contact ? "" : "  (not a contact)"}`));
  node.on("room-message", m => out(`[#${m.room}] ${m.name}: ${m.text}`));
  node.on("status", s => out(`* delivered`));
  node.on("mode", m => out(`* mode: ${m}`));
  rl.setPrompt(`> `); rl.prompt();
  const run = (line) => {
    line = line.trim(); if (!line) return;
    if (!line.startsWith("/")) {
      if (!target) return console.log("Not in a chat. Use /chat ID or /room NAME, or /help.");
      try { if (target.type === "chat") node.send(target.id, line); else node.say(target.room, line); } catch (e) { console.log("! " + e.message); }
      return;
    }
    const [cmd, ...rest] = line.slice(1).split(/\s+/); const arg = rest[0], tail = rest.slice(1).join(" ");
    try {
      switch (cmd) {
        case "help": console.log(HELP); break;
        case "me": console.log(`ID: ${node.id}\nname: ${node.name}\nmode: ${node.mode}\nrooms: ${Object.keys(node.state.rooms).join(", ")}`); break;
        case "name": node.setName(rest.join(" ")); console.log("name: " + node.name); break;
        case "mode": node.setMode(arg); break;
        case "peers": { const p = node.peerList(); console.log(p.length ? p.map(x => `${x.name}  ${x.id}  [${x.mode}]${x.contact ? " contact" : ""}`).join("\n") : "nobody nearby yet"); break; }
        case "add": { const id = resolve(arg); if (!id) throw new Error("unknown or invalid ID"); node.request(id, tail); console.log("request queued; it is sent as soon as they are reachable"); break; }
        case "requests": { const r = Object.values(node.state.requestsIn); console.log(r.length ? r.map(x => `${x.name} ${x.id} "${x.note}"`).join("\n") : "no requests"); break; }
        case "accept": { const id = resolve(arg); if (!id) throw new Error("unknown ID"); node.accept(id); break; }
        case "decline": { const id = resolve(arg); if (!id) throw new Error("unknown ID"); node.decline(id); console.log("declined"); break; }
        case "contacts": { const c = node.contactList(); console.log(c.length ? c.map(x => `${x.name}  ${x.id}`).join("\n") : "no contacts yet"); break; }
        case "remove": node.removeContact(resolve(arg)); console.log("removed"); break;
        case "msg": { const id = resolve(arg); if (!id) throw new Error("unknown or invalid ID"); node.send(id, tail); break; }
        case "chat": { const id = resolve(arg); if (!id) throw new Error("unknown or invalid ID"); target = { type: "chat", id }; console.log(`chatting with ${label(id)} (end-to-end encrypted). /back to leave`); node.history(id).slice(-10).forEach(m => console.log(`${m.dir === "out" ? "me" : m.name}: ${m.text}`)); break; }
        case "back": target = null; console.log("left chat"); break;
        case "join": console.log("joined #" + node.join(arg)); break;
        case "leave": node.leave(arg); console.log("left"); break;
        case "rooms": console.log(Object.keys(node.state.rooms).map(r => "#" + r).join(" ")); break;
        case "say": node.say(arg, tail); break;
        case "room": target = { type: "room", room: String(arg || "lobby").toLowerCase() }; console.log(`in #${target.room} (public, signed). /back to leave`); node.history("room:" + target.room).slice(-10).forEach(m => console.log(`${m.name}: ${m.text}`)); break;
        case "history": { const k = arg ? (resolve(arg) || arg) : (target?.id || (target ? "room:" + target.room : "")); node.history(k).slice(-30).forEach(m => console.log(`${new Date(m.ts).toLocaleTimeString()} ${m.dir === "out" ? "me" : m.name}: ${m.text}`)); break; }
        case "block": node.block(resolve(arg) || arg); console.log("blocked"); break;
        case "unblock": node.unblock(resolve(arg) || arg); console.log("unblocked"); break;
        case "relay": { const { RelayTransport } = require("./relayclient"); const r = new RelayTransport(arg, node); node.attach(r); r.start(); node.relay = r; console.log("connecting to " + arg); break; }
        case "quit": case "exit": rl.close(); return;
        default: console.log("unknown command. /help");
      }
    } catch (e) { console.log("! " + e.message); }
  };
  rl.on("line", l => { run(l); rl.prompt(); });
  rl.on("close", () => { node.stop(); process.exit(0); });
})();
