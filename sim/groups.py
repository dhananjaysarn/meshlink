"""Groups and communities. IDs: MG-... (group), MC-... (community), random 100 bits. Membership by SIGNED invites; roles admin/mod/member.
Group state here is a single-replica model (the admin device). Multi-device state sync (signed operations / CRDT) and sender keys are NOT built:
fan-out encrypts once per member, so it is capped at FANOUT_MAX."""
import os, struct
from ids import user_id, format_id, _b32
from identity import discovery_id
from sealed import seal
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.exceptions import InvalidSignature

FANOUT_MAX = 50
INVITE_RIGHTS = ("admin", "mod")


class GroupError(Exception): pass


def _canon(t): return b"mlp1-invite" + t["gid"].encode() + t["name"].encode() + t["inviter"].encode() + struct.pack(">Q", t["exp"]) + t["nonce"]


class Group:
    def __init__(self, admin, name, kind="group", max_members=50):
        self.kind, self.name, self.max = kind, name[:40], max_members
        self.id = format_id("MG" if kind == "group" else "MC", _b32(os.urandom(13))[:20])
        me = user_id(admin.sign_pub)
        self.members = {me: dict(role="admin", keys=(admin.sign_pub, admin.dh_pub))}
        self.banned, self.invites = set(), {}
        self.channels = {"general": dict(admins_only=False)}
        if kind == "community": self.channels["announcements"] = dict(admins_only=True)

    def _role(self, uid): return self.members.get(uid, {}).get("role")

    def invite(self, by, now, ttl=86400, max_uses=1):
        uid = user_id(by.sign_pub)
        if self._role(uid) not in INVITE_RIGHTS: raise GroupError("no permission to invite")
        t = dict(gid=self.id, name=self.name, inviter=uid, exp=int(now + ttl), nonce=os.urandom(8), sign_pub=by.sign_pub)
        t["sig"] = by.sign.sign(_canon(t)); self.invites[t["nonce"]] = max_uses; return t

    def join(self, token, sign_pub, dh_pub, now):
        try: Ed25519PublicKey.from_public_bytes(token["sign_pub"]).verify(token["sig"], _canon(token))
        except (InvalidSignature, KeyError, ValueError): raise GroupError("invalid invite")
        if token["gid"] != self.id or user_id(token["sign_pub"]) != token["inviter"] or self._role(token["inviter"]) not in INVITE_RIGHTS: raise GroupError("invite not from a member with rights")
        if token["exp"] <= now: raise GroupError("invite expired")
        if self.invites.get(token["nonce"], 0) <= 0: raise GroupError("invite already used up")
        uid = user_id(sign_pub)
        if uid in self.banned: raise GroupError("banned")
        if uid in self.members: raise GroupError("already a member")
        if len(self.members) >= self.max: raise GroupError("group is full")
        self.invites[token["nonce"]] -= 1; self.members[uid] = dict(role="member", keys=(sign_pub, dh_pub)); return uid

    def remove(self, by, target, ban=False):
        r, t = self._role(user_id(by.sign_pub)), self._role(target)
        if r not in INVITE_RIGHTS or t is None: raise GroupError("not allowed")
        if t == "admin" or (t == "mod" and r != "admin"): raise GroupError("cannot remove that role")
        del self.members[target]
        if ban: self.banned.add(target)

    def set_role(self, by, target, role):
        if self._role(user_id(by.sign_pub)) != "admin" or target not in self.members or role not in ("admin", "mod", "member"): raise GroupError("not allowed")
        self.members[target]["role"] = role

    def leave(self, uid):
        if uid not in self.members: raise GroupError("not a member")
        if self.members[uid]["role"] == "admin" and sum(m["role"] == "admin" for m in self.members.values()) == 1: raise GroupError("last admin must promote someone first")
        del self.members[uid]

    def fanout(self, sender, body, now, channel="general", ptype=1, ttl=86400):
        sid = user_id(sender.sign_pub)
        if sid not in self.members: raise GroupError("not a member")
        ch = self.channels.get(channel)
        if ch is None: raise GroupError("no such channel")
        if ch["admins_only"] and self._role(sid) != "admin": raise GroupError("only admins can post here")
        if len(self.members) > FANOUT_MAX: raise GroupError("too many members for per-member encryption; sender keys needed (not built)")
        msg = self.id.encode() + b"|" + channel.encode() + b"|" + body
        out = {}
        for m, v in self.members.items():
            if m == sid: continue
            pid, dest, exp = os.urandom(16), discovery_id(v["keys"][1], now), int(now + ttl)
            out[m] = dict(payload=seal(sender, v["keys"][1], msg, ptype, pid, dest, exp), ptype=ptype, pid=pid, dest=dest, expiry=exp)
        return out
