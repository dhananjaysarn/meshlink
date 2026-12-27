"""Crash-safe, encrypted-at-rest outbox (sqlite WAL). Key stands in for an Android Keystore-wrapped key."""
import sqlite3, os
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.exceptions import InvalidTag


class Store:
    def __init__(self, path, key):
        self.db = sqlite3.connect(path, isolation_level=None)   # explicit transactions
        self.db.execute("PRAGMA journal_mode=WAL"); self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("CREATE TABLE IF NOT EXISTS outbox(pid BLOB PRIMARY KEY, blob BLOB, expiry INT, tries INT, nxt REAL)")
        self.aead = ChaCha20Poly1305(key)

    def add(self, pid, raw, expiry, now, atomic=True):
        n = os.urandom(12)
        if atomic: self.db.execute("BEGIN IMMEDIATE")
        self.db.execute("INSERT OR IGNORE INTO outbox VALUES(?,?,?,0,?)", (pid, n + self.aead.encrypt(n, raw, pid), int(expiry), now))
        if atomic: self.db.execute("COMMIT")

    def due(self, now, max_tries=6, base=2.0):
        out = []
        for pid, blob, exp, tries, nxt in self.db.execute("SELECT * FROM outbox").fetchall():
            if exp <= now or tries >= max_tries or nxt > now: continue
            try: out.append(self.aead.decrypt(blob[:12], blob[12:], pid))
            except InvalidTag: continue                          # corrupted/tampered row is skipped, never sent
            self.db.execute("UPDATE outbox SET tries=?, nxt=? WHERE pid=?", (tries + 1, now + base * 2 ** (tries + 1), pid))
        return out

    def ack(self, pid): self.db.execute("DELETE FROM outbox WHERE pid=?", (pid,))
    def count(self): return self.db.execute("SELECT COUNT(*) FROM outbox").fetchone()[0]
    def purge_expired(self, now): self.db.execute("DELETE FROM outbox WHERE expiry<=?", (int(now),))
    def close(self): self.db.close()
