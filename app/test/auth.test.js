const test = require("node:test"), assert = require("node:assert");
const { Identity } = require("../src/crypto");
const { RoomACL, makeGrant, verifyGrant, lock, unlock, exportBackup, importBackup } = require("../src/auth");

test("authz: owner promotes, moderator bans members, members cannot do anything", () => {
  const owner = new Identity(), mod = new Identity(), user = new Identity(), troll = new Identity();
  const acl = new RoomACL("club", owner.id);
  assert.ok(acl.apply(makeGrant(owner, "club", mod.id, "moderator")));
  assert.ok(acl.apply(makeGrant(owner, "club", user.id, "member")));
  assert.ok(acl.apply(makeGrant(owner, "club", troll.id, "member")));
  assert.ok(acl.allowed(user.id, "post")); assert.ok(!acl.allowed(user.id, "ban")); assert.ok(acl.allowed(mod.id, "ban"));
  assert.ok(acl.apply(makeGrant(mod, "club", troll.id, "banned")), "moderator can ban a member");
  assert.ok(!acl.allowed(troll.id, "post"), "banned user cannot post");
  assert.ok(!acl.apply(makeGrant(user, "club", mod.id, "banned")), "member cannot ban moderator");
  assert.ok(!acl.apply(makeGrant(mod, "club", owner.id, "banned")), "moderator cannot ban owner");
  assert.ok(!acl.apply(makeGrant(mod, "club", user.id, "moderator")), "moderator cannot promote");
  assert.ok(!acl.apply(makeGrant(user, "club", user.id, "owner")), "cannot self-promote");
});
test("authz: forged, tampered, wrong-room and replayed-to-other-room grants are rejected", () => {
  const owner = new Identity(), evil = new Identity(), u = new Identity(); const acl = new RoomACL("a", owner.id);
  const g = makeGrant(owner, "a", u.id, "moderator");
  const t = { ...g, role: "owner" }; assert.ok(!verifyGrant(t) && !acl.apply(t), "tampered role");
  const other = new RoomACL("b", owner.id); assert.ok(!other.apply(g), "grant for room a does not work in room b");
  const forged = { ...g, by: owner.id, card: evil.card().toString("base64") }; assert.ok(!acl.apply(forged), "forged author");
  assert.ok(acl.apply(g));
});
test("authz: room can never become ownerless by the last owner demoting themselves", () => {
  const o = new Identity(); const acl = new RoomACL("r", o.id);
  assert.ok(!acl.apply(makeGrant(o, "r", o.id, "member")));
  assert.equal(acl.roleOf(o.id), "owner");
});
test("authn: passphrase-locked identity; wrong passphrase fails; multi-device import keeps the same ID", () => {
  const a = new Identity(); const box = lock(a.export(), "correct horse battery");
  assert.equal(unlock(box, "wrong pass"), null); assert.ok(!JSON.stringify(box).includes(a.export().sign));
  const b = exportBackup(a, "correct horse battery");
  assert.equal(importBackup(b, "nope nope nope"), null);
  const dev2 = Identity.import(importBackup(b, "correct horse battery")); assert.equal(dev2.id, a.id, "second device = same ID");
  assert.throws(() => exportBackup(a, "short"), /8 characters/);
});
