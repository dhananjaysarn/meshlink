"""Forward-secret session (sim). STS-style authenticated ephemeral X25519 + symmetric ratchet.
NOT Noise: in the Rust core replace the handshake with Noise XX/IK via an audited library (e.g. snow)."""
import hmac, hashlib
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes
from cryptography.exceptions import InvalidSignature, InvalidTag
from identity import RAW

MAX_SKIP = 50


class SessionError(Exception): pass


def _h(k, tag): return hmac.new(k, tag, hashlib.sha256).digest()


class Session:
    def __init__(self, root, initiator):
        a, b = (b"i2r", b"r2i") if initiator else (b"r2i", b"i2r")
        self.send_ck, self.recv_ck = _h(root, a), _h(root, b)
        self.ns = self.nr = 0
        self.skipped = {}

    def encrypt(self, pt, ad=b""):
        mk, self.send_ck = _h(self.send_ck, b"\1"), _h(self.send_ck, b"\2")
        n = self.ns; self.ns += 1
        return n.to_bytes(4, "big") + ChaCha20Poly1305(mk).encrypt(n.to_bytes(12, "big"), pt, ad)

    def decrypt(self, blob, ad=b""):
        if len(blob) < 20: raise SessionError("short")
        n, ct = int.from_bytes(blob[:4], "big"), blob[4:]
        ck, nr, skipped = self.recv_ck, self.nr, dict(self.skipped)   # work on copies: bad packets must not desync
        if n in skipped:
            mk = skipped.pop(n)
        elif n < nr:
            raise SessionError("replay")
        else:
            if n - nr > MAX_SKIP: raise SessionError("too far ahead")
            while nr < n:
                skipped[nr] = _h(ck, b"\1"); ck = _h(ck, b"\2"); nr += 1
            mk, ck = _h(ck, b"\1"), _h(ck, b"\2"); nr += 1
        try:
            pt = ChaCha20Poly1305(mk).decrypt(n.to_bytes(12, "big"), ct, ad)
        except InvalidTag:
            raise SessionError("auth failed")
        self.recv_ck, self.nr, self.skipped = ck, nr, skipped      # commit; used key is gone (forward secrecy)
        return pt


def _root(dh, ea, eb):
    return HKDF(hashes.SHA256(), 32, hashlib.sha256(ea + eb).digest(), b"mlp1-session").derive(dh)


def hs_start(ident):
    e = X25519PrivateKey.generate(); ep = e.public_key().public_bytes(**RAW)
    return e, ep + ident.sign_pub + ident.sign.sign(b"mlp1-hs1" + ep)


def hs_respond(ident, msg1, expect_sign_pub):
    ea, sa, sig = msg1[:32], msg1[32:64], msg1[64:]
    if sa != expect_sign_pub: raise SessionError("unexpected identity")
    try: Ed25519PublicKey.from_public_bytes(sa).verify(sig, b"mlp1-hs1" + ea)
    except InvalidSignature: raise SessionError("bad signature")
    e = X25519PrivateKey.generate(); eb = e.public_key().public_bytes(**RAW)
    root = _root(e.exchange(X25519PublicKey.from_public_bytes(ea)), ea, eb)
    return Session(root, False), eb + ident.sign_pub + ident.sign.sign(b"mlp1-hs2" + eb + ea)


def hs_finish(e, ea, msg2, expect_sign_pub):
    eb, sb, sig = msg2[:32], msg2[32:64], msg2[64:]
    if sb != expect_sign_pub: raise SessionError("unexpected identity")
    try: Ed25519PublicKey.from_public_bytes(sb).verify(sig, b"mlp1-hs2" + eb + ea)
    except InvalidSignature: raise SessionError("bad signature")
    return Session(_root(e.exchange(X25519PublicKey.from_public_bytes(eb)), ea, eb), True)
