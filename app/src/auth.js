"use strict";
// Authentication + authorization for MeshLink.
//
// AUTHENTICATION (who are you?): no passwords exist to steal or brute-force. Every user owns an Ed25519 key; their unique ID is the hash of it.
//   - Relay login: challenge/response (sign a fresh nonce). Replays fail because every nonce is new.
//   - Multiple devices, one person: export the identity (see exportBackup) and import it on another device. Both devices are the same ID.
//   - Optional passphrase protection of the identity file (scrypt + ChaCha20-Poly1305), so a stolen laptop file is useless without it.
//
// AUTHORIZATION (what may you do?): roles per room. owner > moderator > member > (none). Banned IDs are refused.
//   Every grant is a signed statement by an owner, so any device can verify it without trusting a server.
const c = require("crypto");
const { verifyCard, verifySig, userId } = require("./crypto");

const ROLES = { owner: 3, moderator: 2, member: 1, banned: -1 };
const can = {
  post: r => r >= ROLES.member, read: r => r >= ROLES.member,
  invite: r => r >= ROLES.moderator, kick: r => r >= ROLES.moderator, ban: r => r >= ROLES.moderator,
  promote: r => r >= ROLES.owner, rename: r => r >= ROLES.owner, delete: r => r >= ROLES.owner
};

// --- signed room grants: { room, subject(ID), role, by(ID), ts, sig } ---
function grantPayload(g) { return Buffer.from(JSON.stringify(["mlp1-grant", g.room, g.subject, g.role, g.by, g.ts])); }
function makeGrant(identity, room, subject, role) {
  if (!(role in ROLES)) throw new Error("unknown role");
  const g = { room: String(room), subject, role, by: identity.id, ts: Date.now() };
  g.card = identity.card().toString("base64"); g.sig = identity.sign(grantPayload(g)).toString("base64"); return g;
}
function verifyGrant(g) {
  try {
    const card = Buffer.from(String(g.card), "base64"); const v = verifyCard(card);
    if (!v || v.id !== g.by) return false;
    return verifySig(v.signPub, grantPayload(g), Buffer.from(String(g.sig), "base64"));
  } catch { return false; }
}

// Room access-control list. The first owner is whoever created the room. Only owners can promote; moderators can ban/kick.
class RoomACL {
  constructor(room, ownerId) { this.room = room; this.roles = new Map([[ownerId, "owner"]]); this.log = []; }
  roleOf(id) { return this.roles.get(id) || null; }
  level(id) { const r = this.roles.get(id); return r ? ROLES[r] : 0; }
  allowed(id, action) { const l = this.level(id); return l !== ROLES.banned && !!can[action] && can[action](l); }
  // Apply a signed grant. Returns true if accepted.
  apply(g) {
    if (!verifyGrant(g) || g.room !== this.room) return false;
    const actor = this.level(g.by), target = this.level(g.subject), newLevel = ROLES[g.role];
    if (newLevel === undefined) return false;
    const ok = g.role === "banned" ? (actor >= ROLES.moderator && actor > target)       // can ban only people below your level
      : g.role === "owner" ? actor >= ROLES.owner
      : (actor >= ROLES.owner || (g.role === "member" && actor >= ROLES.moderator && target < actor));
    if (!ok) return false;
    if (this.roles.get(g.subject) === "owner" && g.subject === g.by && g.role !== "owner") { const owners = [...this.roles.values()].filter(r => r === "owner").length; if (owners <= 1) return false; }   // never leave a room ownerless
    this.roles.set(g.subject, g.role); this.log.push(g); if (this.log.length > 1000) this.log.shift(); return true;
  }
  export() { return { room: this.room, roles: [...this.roles], log: this.log }; }
}

// --- optional passphrase protection for the identity file ---
function lock(obj, passphrase) {
  const salt = c.randomBytes(16), nonce = c.randomBytes(12);
  const key = c.scryptSync(String(passphrase), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
  const ci = c.createCipheriv("chacha20-poly1305", key, nonce, { authTagLength: 16 });
  const ct = Buffer.concat([ci.update(JSON.stringify(obj)), ci.final(), ci.getAuthTag()]);
  return { v: 1, kdf: "scrypt", salt: salt.toString("hex"), nonce: nonce.toString("hex"), ct: ct.toString("hex") };
}
function unlock(box, passphrase) {
  try {
    const key = c.scryptSync(String(passphrase), Buffer.from(box.salt, "hex"), 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 });
    const ct = Buffer.from(box.ct, "hex"), de = c.createDecipheriv("chacha20-poly1305", key, Buffer.from(box.nonce, "hex"), { authTagLength: 16 });
    de.setAuthTag(ct.subarray(ct.length - 16)); return JSON.parse(Buffer.concat([de.update(ct.subarray(0, ct.length - 16)), de.final()]).toString());
  } catch { return null; }
}
// Multi-device: a passphrase-locked backup string you can move to another device (QR/text). Same ID everywhere.
function exportBackup(identity, passphrase) { if (!passphrase || String(passphrase).length < 8) throw new Error("passphrase must be at least 8 characters"); return Buffer.from(JSON.stringify(lock(identity.export(), passphrase))).toString("base64"); }
function importBackup(text, passphrase) { try { return unlock(JSON.parse(Buffer.from(String(text), "base64").toString()), passphrase); } catch { return null; } }

module.exports = { ROLES, can, makeGrant, verifyGrant, RoomACL, lock, unlock, exportBackup, importBackup };
