"use strict";
// MeshLink crypto. Node built-ins only. Ed25519 signs, X25519 agrees keys, ChaCha20-Poly1305 encrypts.
const c = require("crypto");

const b32a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32(buf) {
  let bits = 0, val = 0, out = "";
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += b32a[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += b32a[(val << (5 - bits)) & 31];
  return out;
}
const sha = (...p) => { const h = c.createHash("sha256"); p.forEach(x => h.update(x)); return h.digest(); };

// same ID format as sim/ids.py: ML-XXXX-XXXX-XXXX-XXXX-XXXX-CC
function chk(prefix, body) { return b32(sha(Buffer.from("mlp1-id-chk" + prefix + body)).subarray(0, 2)).slice(0, 2); }
function formatId(prefix, body) { return prefix + "-" + body.match(/.{4}/g).join("-") + "-" + chk(prefix, body); }
function userId(signPub) { return formatId("ML", b32(sha(Buffer.from("mlp1-id"), signPub).subarray(0, 13)).slice(0, 20)); }
function parseId(text, prefix = "ML") {
  const t = String(text).toUpperCase().replace(/[\s\-_]/g, "");
  if (!t.startsWith(prefix) || t.length !== prefix.length + 22) return null;
  const body = t.slice(prefix.length, -2), ck = t.slice(-2);
  if (![...(body + ck)].every(ch => b32a.includes(ch)) || ck !== chk(prefix, body)) return null;
  return body;
}
const normId = (t) => { const b = parseId(t); return b ? formatId("ML", b) : null; };

// raw 32-byte keys <-> node KeyObjects
const SPKI_ED = Buffer.from("302a300506032b6570032100", "hex");
const SPKI_X = Buffer.from("302a300506032b656e032100", "hex");
const PKCS8_ED = Buffer.from("302e020100300506032b657004220420", "hex");
const PKCS8_X = Buffer.from("302e020100300506032b656e04220420", "hex");
const pubObj = (raw, ed) => c.createPublicKey({ key: Buffer.concat([ed ? SPKI_ED : SPKI_X, raw]), format: "der", type: "spki" });
const privObj = (raw, ed) => c.createPrivateKey({ key: Buffer.concat([ed ? PKCS8_ED : PKCS8_X, raw]), format: "der", type: "pkcs8" });
const rawPub = (k) => k.export({ format: "der", type: "spki" }).subarray(-32);
const rawPriv = (k) => k.export({ format: "der", type: "pkcs8" }).subarray(-32);

class Identity {
  constructor(signSeed, dhSeed) {
    const s = signSeed ? privObj(signSeed, true) : c.generateKeyPairSync("ed25519").privateKey;
    const d = dhSeed ? privObj(dhSeed, false) : c.generateKeyPairSync("x25519").privateKey;
    this.signPriv = s; this.dhPriv = d;
    this.signPub = rawPub(c.createPublicKey(s)); this.dhPub = rawPub(c.createPublicKey(d));
    this.id = userId(this.signPub);
  }
  export() { return { sign: rawPriv(this.signPriv).toString("hex"), dh: rawPriv(this.dhPriv).toString("hex") }; }
  static import(o) { return new Identity(Buffer.from(o.sign, "hex"), Buffer.from(o.dh, "hex")); }
  sign(data) { return c.sign(null, data, this.signPriv); }
  // 128-byte contact card (same layout as sim/identity.py): signPub | dhPub | sig(dhPub)
  card() { return Buffer.concat([this.signPub, this.dhPub, this.sign(Buffer.concat([Buffer.from("mlp1-card"), this.dhPub]))]); }
}
function verifyCard(card) {
  if (!Buffer.isBuffer(card) || card.length !== 128) return null;
  const sp = card.subarray(0, 32), dp = card.subarray(32, 64), sig = card.subarray(64);
  try { if (!c.verify(null, Buffer.concat([Buffer.from("mlp1-card"), dp]), pubObj(sp, true), sig)) return null; } catch { return null; }
  return { signPub: Buffer.from(sp), dhPub: Buffer.from(dp), id: userId(sp) };
}
function verifySig(signPub, data, sig) { try { return c.verify(null, data, pubObj(signPub, true), sig); } catch { return false; } }

// Sealed box: only the recipient can read; sender is authenticated inside (signed), relays see ciphertext only.
// layout: ephPub(32) | nonce(12) | ct+tag ; inner plaintext = senderSignPub(32) | sig(64) | body
function seal(me, theirDhPub, body, aad) {
  const eph = c.generateKeyPairSync("x25519");
  const ephPub = rawPub(eph.publicKey);
  const shared = c.diffieHellman({ privateKey: eph.privateKey, publicKey: pubObj(theirDhPub, false) });
  const key = Buffer.from(c.hkdfSync("sha256", shared, ephPub, Buffer.concat([Buffer.from("mlp1-seal"), theirDhPub]), 32));
  const nonce = c.randomBytes(12);
  const sig = me.sign(Buffer.concat([Buffer.from("mlp1-seal-sig"), ephPub, theirDhPub, aad, body]));
  const inner = Buffer.concat([me.signPub, sig, body]);
  const ci = c.createCipheriv("chacha20-poly1305", key, nonce, { authTagLength: 16 });
  ci.setAAD(aad);
  const ct = Buffer.concat([ci.update(inner), ci.final(), ci.getAuthTag()]);
  return Buffer.concat([ephPub, nonce, ct]);
}
function open(me, blob, aad) {
  if (!Buffer.isBuffer(blob) || blob.length < 32 + 12 + 16 + 96) return null;
  const ephPub = blob.subarray(0, 32), nonce = blob.subarray(32, 44), ct = blob.subarray(44, blob.length - 16), tag = blob.subarray(blob.length - 16);
  try {
    const shared = c.diffieHellman({ privateKey: me.dhPriv, publicKey: pubObj(ephPub, false) });
    const key = Buffer.from(c.hkdfSync("sha256", shared, ephPub, Buffer.concat([Buffer.from("mlp1-seal"), me.dhPub]), 32));
    const de = c.createDecipheriv("chacha20-poly1305", key, nonce, { authTagLength: 16 });
    de.setAAD(aad); de.setAuthTag(tag);
    const inner = Buffer.concat([de.update(ct), de.final()]);
    const signPub = inner.subarray(0, 32), sig = inner.subarray(32, 96), body = inner.subarray(96);
    if (!verifySig(signPub, Buffer.concat([Buffer.from("mlp1-seal-sig"), ephPub, me.dhPub, aad, body]), sig)) return null;
    return { signPub: Buffer.from(signPub), id: userId(signPub), body: Buffer.from(body) };
  } catch { return null; }
}
module.exports = { Identity, verifyCard, verifySig, seal, open, userId, parseId, normId, formatId, sha, b32 };
