"""MeshLink IDs: no central registry. ID = hash of the account's public signing key, so it is globally unique, self-generated at account creation,
and cannot be claimed by someone else (they would need a key that hashes to it). Format: ML-XXXX-XXXX-XXXX-XXXX-XXXX-CC (100 bits + 10-bit typo check).
IDs are NOT secret and NOT proof of identity by themselves: you still need the contact card (public keys) whose hash matches the ID."""
import base64, hashlib, re, time
from identity import verify_card
from sealed import seal, open_, SealError

FRIEND_REQ = 12
NOTE_MAX = 140
ALPHA = set("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")


def _b32(b): return base64.b32encode(b).decode().rstrip("=")
def _chk(prefix, body): return _b32(hashlib.sha256(b"mlp1-id-chk" + prefix.encode() + body.encode()).digest()[:2])[:2]


def format_id(prefix, body):
    return prefix + "-" + "-".join(body[i:i + 4] for i in range(0, 20, 4)) + "-" + _chk(prefix, body)


def user_id(sign_pub): return format_id("ML", _b32(hashlib.sha256(b"mlp1-id" + sign_pub).digest()[:13])[:20])


def parse_id(text, prefix="ML"):
    """Returns the 20-char body, or None if prefix/charset/length/checksum is wrong (typo protection)."""
    t = re.sub(r"[\s\-_]", "", text.upper())
    if not t.startswith(prefix) or len(t) != len(prefix) + 22: return None
    body, chk = t[len(prefix):-2], t[-2:]
    if not set(body + chk) <= ALPHA or chk != _chk(prefix, body): return None
    return body


def short(id_text): b = parse_id(id_text); return "…" + b[-4:] if b else "?"     # shown next to non-unique display names


def id_matches_card(id_text, card):
    v = verify_card(card); body = parse_id(id_text)
    return bool(v and body and parse_id(user_id(v[0])) == body)


class FriendError(Exception): pass


class FriendBook:
    def __init__(self, my_sign_pub, pending_ttl=7 * 86400, max_inbox=20, per_sender=3, per_hour=5):
        self.me, self.ttl, self.max_inbox, self.per_sender, self.per_hour = user_id(my_sign_pub), pending_ttl, max_inbox, per_sender, per_hour
        self.friends, self.blocked, self.pending_out, self.inbox, self.seen = {}, set(), {}, {}, {}

    def add_by_id(self, text, now):
        body = parse_id(text)
        if body is None: raise FriendError("invalid ID (check for typos)")
        fid = format_id("ML", body)
        if fid == self.me: raise FriendError("that is your own ID")
        if fid in self.blocked: raise FriendError("you blocked this ID")
        if fid in self.friends: return "already-friends"
        self.pending_out[fid] = now + self.ttl; return "pending"          # still needs their card to message them

    def resolve_card(self, card, now, scanned_in_person=False):
        """Attach keys to an ID. A card must match a pending ID (or be scanned in person), otherwise a stranger could answer with a different identity."""
        v = verify_card(card)
        if v is None: raise FriendError("invalid card")
        fid = user_id(v[0])
        if fid in self.blocked: raise FriendError("you blocked this ID")
        if not scanned_in_person and self.pending_out.get(fid, 0) <= now: raise FriendError("card does not match a pending ID")
        self.friends[fid] = v; self.pending_out.pop(fid, None); return fid

    def request(self, me, their_dh_pub, note, now, pid, dest, ttl=7 * 86400):
        n = "".join(c for c in note if c.isprintable())[:NOTE_MAX].encode()
        return seal(me, their_dh_pub, b"FREQ1" + n, FRIEND_REQ, pid, dest, int(now + ttl))

    def receive_request(self, rcpt, payload, pid, dest, expiry, now):
        """Never auto-accepts. Drops blocked senders, floods (per-sender and per-hour limits) and duplicates."""
        try: sp, dp, body = open_(rcpt, payload, FRIEND_REQ, pid, dest, expiry)
        except SealError: return None
        if not body.startswith(b"FREQ1") or expiry <= now: return None
        sid = user_id(sp)
        if sid in self.blocked or sid in self.friends or sid == self.me: return None
        hist = [t for t in self.seen.get(sid, []) if now - t < 3600]
        if len(hist) >= self.per_hour: return None
        self.seen[sid] = hist + [now]
        if sid in self.inbox: return None                                        # duplicate while pending
        if len(self.inbox) >= self.max_inbox: return None
        self.inbox[sid] = dict(keys=(sp, dp), note=body[5:].decode(errors="replace"), at=now); return sid

    def accept(self, sid):
        r = self.inbox.pop(sid, None)
        if r is None: raise FriendError("no such request")
        self.friends[sid] = r["keys"]

    def decline(self, sid): self.inbox.pop(sid, None)
    def block(self, sid): self.inbox.pop(sid, None); self.friends.pop(sid, None); self.blocked.add(sid)
