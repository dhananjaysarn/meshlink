"use strict";
// MeshLink node: identity, contacts, private/public/hybrid messaging, delivery receipts, store-and-forward queue.
// Transport-agnostic: LAN (udp/tcp) and Relay (internet) plug in via attach(transport).
const EventEmitter = require("events");
const crypto = require("crypto");
const { Identity, verifyCard, seal, open, normId, userId, verifySig, sha } = require("./crypto");
const { Store } = require("./store");

const MODES = ["private", "public", "hybrid"];
const MAX_TEXT = 4000, MAX_NAME = 32, TTL_MS = 7 * 24 * 3600e3, MAX_QUEUE = 500, MAX_SEEN = 5000;
const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, "").slice(0, n);

class MeshNode extends EventEmitter {
  constructor(opts = {}) {
    super();
    this.store = opts.store || new Store(opts.dir);
    const saved = this.store.read("identity.json");
    this.me = saved ? Identity.import(saved) : new Identity();
    if (!saved) this.store.write("identity.json", this.me.export());
    this.state = this.store.read("state.json", {});
    const s = this.state;
    s.name = clean(opts.name || s.name || "anon", MAX_NAME);
    s.mode = MODES.includes(opts.mode) ? opts.mode : (MODES.includes(s.mode) ? s.mode : "hybrid");
    s.contacts ||= {}; s.blocked ||= []; s.requestsIn ||= {}; s.requestsOut ||= {}; s.rooms ||= {}; s.queue ||= []; s.history ||= {}; s.seen ||= [];
    s.rooms.lobby ||= { joined: true };
    this.transports = []; this.peers = new Map(); // id -> {card, via:Set(transport)}
    this.seen = new Set(s.seen); this.timers = [];
    this.save();
  }
  get id() { return this.me.id; }
  get name() { return this.state.name; }
  get mode() { return this.state.mode; }
  save() { this.state.seen = [...this.seen].slice(-MAX_SEEN); this.store.write("state.json", this.state); }
  setName(n) { this.state.name = clean(n, MAX_NAME) || "anon"; this.save(); this.announce(); }
  setMode(m) { if (!MODES.includes(m)) throw new Error("mode must be private, public or hybrid"); this.state.mode = m; this.save(); this.announce(); this.emit("mode", m); }

  // ---------- transports ----------
  attach(t) {
    this.transports.push(t);
    t.on("frame", (f, from) => this.onFrame(f, from, t));
    t.on("peer-up", (info) => this.emit("transport-peer", info));
    return t;
  }
  announce() { for (const t of this.transports) t.broadcast(this.helloFrame()); }
  helloFrame() {
    // Private mode = invisible: do not advertise presence. Public/hybrid advertise a signed card.
    if (this.mode === "private") return null;
    const body = { t: "hello", card: this.me.card().toString("base64"), name: this.name, mode: this.mode, rooms: this.mode === "private" ? [] : Object.keys(this.state.rooms).filter(r => this.state.rooms[r].joined), ts: Date.now() };
    return body;
  }
  start() {
    this.timers.push(setInterval(() => { this.announce(); this.flush(); }, 5000).unref());
    this.announce();
    return this;
  }
  stop() { this.timers.forEach(clearInterval); this.transports.forEach(t => t.close && t.close()); this.save(); }

  // ---------- inbound ----------
  onFrame(f, from, t) {
    if (!f || typeof f !== "object") return;
    try {
      if (f.t === "hello") return this.onHello(f, t);
      if (f.t === "sealed") return this.onSealed(f, t);
      if (f.t === "room") return this.onRoom(f, t);
      if (f.t === "relayfwd") return this.onForward(f, t);
    } catch (e) { this.emit("error-frame", e); }
  }
  onHello(f, t) {
    const card = Buffer.from(String(f.card || ""), "base64"); const v = verifyCard(card);
    if (!v || v.id === this.id) return;
    const known = this.peers.get(v.id);
    const entry = { id: v.id, card, name: clean(f.name, MAX_NAME), mode: MODES.includes(f.mode) ? f.mode : "public", rooms: Array.isArray(f.rooms) ? f.rooms.slice(0, 20).map(r => clean(r, 24)) : [], seenAt: Date.now(), via: known ? known.via : new Set() };
    entry.via.add(t); this.peers.set(v.id, entry);
    if (this.state.contacts[v.id]) { this.state.contacts[v.id].card = card.toString("base64"); }
    if (!known) {
      this.emit("peer", { id: v.id, name: entry.name, mode: entry.mode });
      const hi = this.helloFrame(); if (hi) { t.sendTo(v.id, hi); t.broadcast(hi); }   // reply at once so both sides learn each other
    }
    // someone we have requested: send the request now they are reachable
    if (this.state.requestsOut[v.id] && !this.state.requestsOut[v.id].sent) this.sendRequest(v.id);
    this.flush();
  }
  onSealed(f, t) {
    if (f.to !== this.id) return this.forward(f, t);                 // not for me: maybe relay it (never readable)
    const key = f.mid + ":" + f.to; if (this.seen.has(key)) return; 
    const blob = Buffer.from(String(f.blob || ""), "base64");
    const o = open(this.me, blob, Buffer.from(f.mid + f.to));
    if (!o) return;
    this.seen.add(key);
    if (this.state.blocked.includes(o.id)) return;
    let m; try { m = JSON.parse(o.body.toString("utf8")); } catch { return; }
    if (!m || typeof m !== "object") return;
    if (m.k === "ack") return this.onAck(o.id, m);
    if (m.k === "req") return this.onRequest(o, m);
    if (m.k === "req-accept") return this.onAccepted(o, m);
    if (m.k === "msg") return this.onMsg(o, m, f.mid);
  }
  onRequest(o, m) {
    if (this.state.contacts[o.id]) return this.sendAck(o.id, m.mid, "request-already-contact");
    if (Object.keys(this.state.requestsIn).length >= 50 && !this.state.requestsIn[o.id]) return;   // flood cap
    const card = Buffer.from(String(m.card || ""), "base64"); const v = verifyCard(card);
    if (!v || v.id !== o.id) return;                                  // sender's key must match the card inside
    this.state.requestsIn[o.id] = { id: o.id, name: clean(m.name, MAX_NAME), note: clean(m.note, 140), card: card.toString("base64"), at: Date.now() };
    this.save(); this.emit("request", this.state.requestsIn[o.id]);
  }
  onAccepted(o, m) {
    const r = this.state.requestsOut[o.id]; if (!r) return;
    const card = Buffer.from(String(m.card || ""), "base64"); const v = verifyCard(card);
    if (!v || v.id !== o.id) return;
    this.state.contacts[o.id] = { id: o.id, name: clean(m.name, MAX_NAME) || r.name || o.id, card: card.toString("base64"), at: Date.now() };
    delete this.state.requestsOut[o.id]; this.save(); this.emit("contact", this.state.contacts[o.id]);
  }
  onMsg(o, m, mid) {
    if (!this.state.contacts[o.id] && this.mode === "private") return;     // private: contacts only
    const text = clean(m.text, MAX_TEXT); if (!text) return;
    const rec = { id: mid, from: o.id, name: this.state.contacts[o.id]?.name || clean(m.name, MAX_NAME) || o.id, text, ts: Date.now(), contact: !!this.state.contacts[o.id], dir: "in" };
    this.pushHistory(o.id, rec); this.save(); this.emit("message", rec);
    this.sendAck(o.id, mid, "delivered");
  }
  onAck(from, m) {
    const q = this.state.queue.findIndex(x => x.mid === m.mid && x.to === from);
    if (q >= 0) this.state.queue.splice(q, 1);
    const h = this.state.history[from]; const rec = h && h.find(x => x.id === m.mid);
    if (rec) { rec.status = "delivered"; this.emit("status", { id: m.mid, to: from, status: "delivered" }); }
    this.save();
  }
  onRoom(f, t) {
    // public/hybrid rooms are signed by the author, readable by everyone in the room, never trusted without a valid signature
    if (this.mode === "private") return;
    const room = clean(f.room, 24); if (!this.state.rooms[room]?.joined) return;
    if (this.seen.has("r:" + f.mid)) return;
    const card = Buffer.from(String(f.card || ""), "base64"); const v = verifyCard(card); if (!v) return;
    const payload = Buffer.from(JSON.stringify([f.mid, room, f.name, f.text, f.ts]));
    if (!verifySig(v.signPub, payload, Buffer.from(String(f.sig || ""), "base64"))) return;
    if (Math.abs(Date.now() - Number(f.ts)) > TTL_MS) return;
    this.seen.add("r:" + f.mid);
    if (this.state.blocked.includes(v.id)) return;
    const rec = { id: f.mid, from: v.id, name: clean(f.name, MAX_NAME), text: clean(f.text, MAX_TEXT), ts: Number(f.ts), room, dir: "in" };
    this.pushHistory("room:" + room, rec); this.save(); this.emit("room-message", rec);
    // gossip onward (hybrid and public nodes act as relays for public rooms)
    for (const x of this.transports) if (x !== t) x.broadcast(f);
  }
  forward(f, t) {
    // relay sealed frames for others. Allowed unless private mode. Relay can read nothing.
    if (this.mode === "private") return;
    const key = "fw:" + f.mid + f.to; if (this.seen.has(key)) return; this.seen.add(key);
    const hops = (f.hops | 0); if (hops >= 6) return;
    const peer = this.peers.get(f.to);
    const out = { ...f, hops: hops + 1 };
    if (peer) { for (const x of peer.via) x.sendTo(f.to, out); }
    else for (const x of this.transports) if (x !== t) x.broadcast(out);
  }
  onForward() {}

  // ---------- outbound ----------
  pushHistory(key, rec) { const h = (this.state.history[key] ||= []); h.push(rec); if (h.length > 500) h.splice(0, h.length - 500); }
  contactList() { return Object.values(this.state.contacts); }
  peerList() { return [...this.peers.values()].map(p => ({ id: p.id, name: p.name, mode: p.mode, seenAt: p.seenAt, contact: !!this.state.contacts[p.id] })); }
  cardOf(id) { const c = this.state.contacts[id]; if (c) return Buffer.from(c.card, "base64"); const p = this.peers.get(id); return p ? p.card : null; }

  seal(toId, obj, mid) {
    const card = this.cardOf(toId); if (!card) return null; const v = verifyCard(card); if (!v) return null;
    const blob = seal(this.me, v.dhPub, Buffer.from(JSON.stringify(obj)), Buffer.from(mid + toId));
    return { t: "sealed", mid, to: toId, blob: blob.toString("base64"), hops: 0 };
  }
  deliver(frame) {
    const peer = this.peers.get(frame.to); let sent = false;
    if (peer) for (const t of peer.via) sent = t.sendTo(frame.to, frame) || sent;
    if (!sent) for (const t of this.transports) { if (t.broadcast(frame)) sent = true; }   // let relays/neighbours forward it
    return sent;
  }
  enqueue(to, obj, mid, mustAck = true) {
    const frame = this.seal(to, obj, mid); if (!frame) return false;
    if (this.state.queue.length >= MAX_QUEUE) this.state.queue.shift();
    this.state.queue.push({ mid, to, frame, at: Date.now(), tries: 0, ack: mustAck });
    this.save(); this.deliver(frame); return true;
  }
  flush() {
    const now = Date.now();
    this.state.queue = this.state.queue.filter(q => now - q.at < TTL_MS);
    for (const q of this.state.queue) { if (q.tries < 50) { q.tries++; this.deliver(q.frame); } }
  }
  sendAck(to, mid, what) { const id = crypto.randomUUID(); const fr = this.seal(to, { k: "ack", mid, what }, id); if (fr) this.deliver(fr); }

  // Private/direct message to a contact (or, in public/hybrid mode, to any ID you can see).
  send(toId, text) {
    const id = normId(toId); if (!id) throw new Error("invalid ID (check for typos)");
    text = clean(text, MAX_TEXT); if (!text) throw new Error("empty message");
    if (this.state.blocked.includes(id)) throw new Error("you blocked this ID");
    if (!this.state.contacts[id] && this.mode === "private") throw new Error("private mode: add them as a contact first");
    if (!this.cardOf(id)) throw new Error("cannot reach that ID yet: they are not nearby/online. Send a request first and it will go out when they appear.");
    const mid = crypto.randomUUID();
    const ok = this.enqueue(id, { k: "msg", text, name: this.name }, mid);
    const rec = { id: mid, to: id, text, ts: Date.now(), status: "sent", dir: "out" };
    this.pushHistory(id, rec); this.save(); return rec;
  }
  // Contact request by unique ID. Goes out as soon as the person is reachable (store-and-forward).
  request(toId, note = "") {
    const id = normId(toId); if (!id) throw new Error("invalid ID (check for typos)");
    if (id === this.id) throw new Error("that is your own ID");
    if (this.state.contacts[id]) throw new Error("already a contact");
    this.state.requestsOut[id] = { id, note: clean(note, 140), at: Date.now(), sent: false }; this.save();
    if (this.cardOf(id)) this.sendRequest(id);
    return this.state.requestsOut[id];
  }
  sendRequest(id) {
    const r = this.state.requestsOut[id]; if (!r) return;
    const mid = crypto.randomUUID();
    const ok = this.enqueue(id, { k: "req", mid, name: this.name, note: r.note, card: this.me.card().toString("base64") }, mid);
    if (ok) { r.sent = true; this.save(); }
  }
  accept(id) {
    id = normId(id); const r = this.state.requestsIn[id]; if (!r) throw new Error("no such request");
    this.state.contacts[id] = { id, name: r.name || id, card: r.card, at: Date.now() };
    delete this.state.requestsIn[id]; this.save();
    this.enqueue(id, { k: "req-accept", name: this.name, card: this.me.card().toString("base64") }, crypto.randomUUID());
    this.emit("contact", this.state.contacts[id]); return this.state.contacts[id];
  }
  decline(id) { id = normId(id); delete this.state.requestsIn[id]; this.save(); }
  block(id) { id = normId(id); if (!id) throw new Error("invalid ID"); if (!this.state.blocked.includes(id)) this.state.blocked.push(id); delete this.state.requestsIn[id]; delete this.state.contacts[id]; this.save(); }
  unblock(id) { id = normId(id); this.state.blocked = this.state.blocked.filter(x => x !== id); this.save(); }
  removeContact(id) { id = normId(id); delete this.state.contacts[id]; this.save(); }

  // Public room message (signed, visible to everyone in the room, gossiped across the mesh).
  join(room) { room = clean(room, 24).toLowerCase() || "lobby"; this.state.rooms[room] = { joined: true }; this.save(); this.announce(); return room; }
  leave(room) { if (room !== "lobby") delete this.state.rooms[room]; this.save(); this.announce(); }
  say(room, text) {
    if (this.mode === "private") throw new Error("private mode: switch to public or hybrid to post in rooms");
    room = clean(room, 24).toLowerCase() || "lobby"; text = clean(text, MAX_TEXT); if (!text) throw new Error("empty message");
    if (!this.state.rooms[room]?.joined) throw new Error("join the room first");
    const mid = crypto.randomUUID(), ts = Date.now();
    const sig = this.me.sign(Buffer.from(JSON.stringify([mid, room, this.name, text, ts])));
    const f = { t: "room", mid, room, name: this.name, text, ts, card: this.me.card().toString("base64"), sig: sig.toString("base64") };
    this.seen.add("r:" + mid);
    const rec = { id: mid, from: this.id, name: this.name, text, ts, room, dir: "out" };
    this.pushHistory("room:" + room, rec); this.save();
    for (const t of this.transports) t.broadcast(f);
    return rec;
  }
  history(key) { return this.state.history[key] || []; }
}
module.exports = { MeshNode, MODES };
