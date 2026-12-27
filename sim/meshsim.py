"""MeshLink MLP/1 reference simulator (software only; no radios).
Mirrors core/src/packet.rs + router.rs and adds E2E crypto and store-carry-forward."""
import os, struct, time
from collections import deque
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.exceptions import InvalidTag

MAGIC, VERSION, HEADER_LEN, MAX_PAYLOAD = b"ML", 1, 40, 1200
CHAT, FILE_OFFER, FILE_CHUNK, LOCATION, SOS, ACK = 1, 2, 3, 4, 5, 6
_HDR = ">2sBBBB16s8sQH"
assert struct.calcsize(_HDR) == HEADER_LEN


class PacketError(Exception):
    pass


def encode(ptype, prio, hops, pid, dest, expiry, payload):
    if len(payload) > MAX_PAYLOAD:
        raise PacketError("payload too large")
    return struct.pack(_HDR, MAGIC, VERSION, ptype, prio, hops, pid, dest, expiry, len(payload)) + payload


def decode(b):
    if len(b) < HEADER_LEN:
        raise PacketError("too short")
    magic, ver, ptype, prio, hops, pid, dest, expiry, n = struct.unpack(_HDR, b[:HEADER_LEN])
    if magic != MAGIC: raise PacketError("bad magic")
    if ver != VERSION: raise PacketError("bad version")
    if n > MAX_PAYLOAD or len(b) != HEADER_LEN + n: raise PacketError("bad length")
    return dict(ptype=ptype, prio=prio, hops=hops, pid=pid, dest=dest, expiry=expiry, payload=b[HEADER_LEN:])


def _aad(p):  # hop_limit excluded: relays change it
    return bytes([p["ptype"]]) + p["pid"] + p["dest"] + struct.pack(">Q", p["expiry"])


def _key(priv, pub_bytes):
    shared = priv.exchange(X25519PublicKey.from_public_bytes(pub_bytes))
    return HKDF(hashes.SHA256(), 32, None, b"meshlink-mlp1-chat").derive(shared)


class Node:
    def __init__(self, name, relay=False, cache=1024):
        self.name, self.relay, self.cache = name, relay, cache
        self.priv = X25519PrivateKey.generate()
        self.pub = self.priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
        self.dest = self.pub[:8]  # opaque id (real design: rotating)
        self.seen, self.order = set(), deque()
        self.inbox, self.outbox, self.wire_log = [], [], []

    def _remember(self, pid):
        if len(self.order) >= self.cache:
            self.seen.discard(self.order.popleft())
        self.seen.add(pid); self.order.append(pid)

    def seal(self, peer_pub, text, ttl=60, hops=8, now=None, pid=None, ptype=CHAT, prio=0):
        now = time.time() if now is None else now
        p = dict(ptype=ptype, prio=prio, hops=hops, pid=pid or os.urandom(16), dest=peer_pub[:8], expiry=int(now + ttl))
        nonce = os.urandom(12)
        ct = ChaCha20Poly1305(_key(self.priv, peer_pub)).encrypt(nonce, text.encode(), _aad(p))
        return encode(p["ptype"], p["prio"], p["hops"], p["pid"], p["dest"], p["expiry"], nonce + ct)

    def receive(self, raw, sender_pub, now=None):
        """Returns ('deliver', text) | ('forward', bytes) | ('drop', reason)."""
        now = time.time() if now is None else now
        self.wire_log.append(raw)
        try:
            p = decode(raw)
        except PacketError as e:
            return ("drop", f"malformed:{e}")
        if p["expiry"] <= now: return ("drop", "expired")
        if p["pid"] in self.seen: return ("drop", "duplicate")
        if p["dest"] == self.dest:
            try:
                pt = ChaCha20Poly1305(_key(self.priv, sender_pub)).decrypt(p["payload"][:12], p["payload"][12:], _aad(p))
            except InvalidTag:
                return ("drop", "auth-failed")
            self._remember(p["pid"]); self.inbox.append(pt.decode())
            return ("deliver", pt.decode())
        self._remember(p["pid"])
        if not self.relay: return ("drop", "relay-disabled")
        if p["hops"] == 0: return ("drop", "hop-limit")
        return ("forward", encode(p["ptype"], p["prio"], p["hops"] - 1, p["pid"], p["dest"], p["expiry"], p["payload"]))
