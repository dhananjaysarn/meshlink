"""Signed identity cards + rotating discovery IDs (sim of P0 items)."""
import hmac, hashlib, struct
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives import serialization as S
from cryptography.exceptions import InvalidSignature

RAW = dict(encoding=S.Encoding.Raw, format=S.PublicFormat.Raw)
PERIOD = 900  # rotate every 15 min


class Identity:
    def __init__(self):
        self.sign = Ed25519PrivateKey.generate()
        self.dh = X25519PrivateKey.generate()
        self.sign_pub = self.sign.public_key().public_bytes(**RAW)
        self.dh_pub = self.dh.public_key().public_bytes(**RAW)

    def card(self):
        """Public contact card: both public keys, DH key signed by the signing key."""
        return self.sign_pub + self.dh_pub + self.sign.sign(b"mlp1-card" + self.dh_pub)


def verify_card(card):
    """Returns (sign_pub, dh_pub) or None if malformed/forged."""
    if len(card) != 128: return None
    sp, dp, sig = card[:32], card[32:64], card[64:]
    try:
        Ed25519PublicKey.from_public_bytes(sp).verify(sig, b"mlp1-card" + dp)
    except InvalidSignature:
        return None
    return sp, dp


def fingerprint(card):
    return hashlib.sha256(card[:64]).hexdigest()[:20]


def epoch(now): return int(now // PERIOD)


def discovery_id(dh_pub, now):
    """Opaque 8-byte id that changes every PERIOD. Only holders of dh_pub can compute/link it."""
    return hmac.new(dh_pub, b"mlp1-disc" + struct.pack(">Q", epoch(now)), hashlib.sha256).digest()[:8]


def accepts(dh_pub, dest, now):
    """Accept current and previous epoch (clock skew / in-flight packets)."""
    return dest in (discovery_id(dh_pub, now), discovery_id(dh_pub, now - PERIOD))
