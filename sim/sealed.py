"""Sealed-sender payload (first contact / store-and-forward). Sender identity lives INSIDE the ciphertext, so relays never see it.
payload = eph_pub(32) | nonce(12) | AEAD( sender_card(128) | sig(64) | body )   key = HKDF(X25519(eph, dest_dh_pub))
AAD = ptype|pid|dest|expiry (binds body to this packet, so it cannot be replayed under a different packet id).
Sender-ephemeral only: no forward secrecy against later theft of the recipient's static key. Use Noise sessions once established."""
import os, struct
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes
from cryptography.exceptions import InvalidTag, InvalidSignature
from identity import RAW, verify_card


class SealError(Exception): pass


def _aad(ptype, pid, dest, expiry): return bytes([ptype]) + pid + dest + struct.pack(">Q", expiry)
def _key(dh, eph_pub): return HKDF(hashes.SHA256(), 32, eph_pub, b"mlp1-sealed").derive(dh)


def seal(sender, dest_dh_pub, body, ptype, pid, dest, expiry):
    e = X25519PrivateKey.generate(); ep = e.public_key().public_bytes(**RAW)
    aad = _aad(ptype, pid, dest, expiry)
    sig = sender.sign.sign(b"mlp1-sealed-sig" + aad + body)
    nonce = os.urandom(12)
    ct = ChaCha20Poly1305(_key(e.exchange(X25519PublicKey.from_public_bytes(dest_dh_pub)), ep)).encrypt(nonce, sender.card() + sig + body, aad)
    return ep + nonce + ct


def open_(recipient, payload, ptype, pid, dest, expiry):
    """Returns (sender_sign_pub, sender_dh_pub, body). Caller decides whether the sender is a known/trusted contact."""
    if len(payload) < 32 + 12 + 128 + 64 + 16: raise SealError("short")
    ep, nonce, ct = payload[:32], payload[32:44], payload[44:]
    aad = _aad(ptype, pid, dest, expiry)
    try: pt = ChaCha20Poly1305(_key(recipient.dh.exchange(X25519PublicKey.from_public_bytes(ep)), ep)).decrypt(nonce, ct, aad)
    except InvalidTag: raise SealError("auth failed")
    card, sig, body = pt[:128], pt[128:192], pt[192:]
    v = verify_card(card)
    if v is None: raise SealError("bad sender card")
    try: Ed25519PublicKey.from_public_bytes(v[0]).verify(sig, b"mlp1-sealed-sig" + aad + body)
    except InvalidSignature: raise SealError("bad sender signature")
    return v[0], v[1], body
