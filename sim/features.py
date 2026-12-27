"""Delivery + safety features on top of meshsim: retry/ACK, rate limits, files, location sharing."""
import hashlib, os


class Outbox:
    """Store-carry-forward queue: retry with backoff until ACK or expiry."""
    def __init__(self, base=2.0, max_tries=6):
        self.items, self.base, self.max_tries = {}, base, max_tries

    def add(self, pid, raw, expiry, now):
        self.items[pid] = dict(raw=raw, expiry=expiry, tries=0, next=now)

    def ack(self, pid):
        self.items.pop(pid, None)

    def status(self, pid, now):
        it = self.items.get(pid)
        if it is None: return "delivered"          # only after a real ACK removed it
        if it["expiry"] <= now or it["tries"] >= self.max_tries: return "failed"
        return "queued"

    def due(self, now):
        out = []
        for pid, it in self.items.items():
            if it["expiry"] > now and it["tries"] < self.max_tries and it["next"] <= now:
                it["tries"] += 1; it["next"] = now + self.base * 2 ** it["tries"]
                out.append(it["raw"])
        return out


class RateLimiter:
    """Per-peer packet budget per window (anti-spam / DoS)."""
    def __init__(self, limit=30, window=10.0):
        self.limit, self.window, self.hits = limit, window, {}

    def allow(self, peer, now):
        h = [t for t in self.hits.get(peer, []) if now - t < self.window]
        ok = len(h) < self.limit
        if ok: h.append(now)
        self.hits[peer] = h
        return ok


def make_file(data, chunk=1000):
    meta = dict(file_id=os.urandom(8), size=len(data), sha256=hashlib.sha256(data).digest(), chunk=chunk,
                n=(len(data) + chunk - 1) // chunk)
    return meta, [data[i:i + chunk] for i in range(0, len(data), chunk)]


class Reassembler:
    """Resumable: ask missing(), resend only those; verify SHA-256 at the end."""
    def __init__(self, meta): self.meta, self.parts = meta, {}
    def add(self, i, b):
        if 0 <= i < self.meta["n"]: self.parts[i] = b
    def missing(self): return [i for i in range(self.meta["n"]) if i not in self.parts]
    def finish(self):
        if self.missing(): return None
        data = b"".join(self.parts[i] for i in range(self.meta["n"]))
        return data if hashlib.sha256(data).digest() == self.meta["sha256"] else None


class LocationShare:
    """Explicit, per-recipient, time-limited, revocable. Nothing is shared by default."""
    def __init__(self): self.grants = {}
    def grant(self, recipient, expires_at): self.grants[recipient] = expires_at
    def revoke(self, recipient): self.grants.pop(recipient, None)
    def may_share(self, recipient, now): return self.grants.get(recipient, 0) > now
