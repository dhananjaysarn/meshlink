import os, unittest
from identity import Identity, discovery_id
from sealed import seal, open_, SealError
from meshsim import Node, encode, decode, MAX_PAYLOAD, CHAT

N = 1_000_000.0


class S(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.c = Identity(), Identity(), Identity()
        self.pid, self.exp = os.urandom(16), int(N + 60)
        self.dest = discovery_id(self.c.dh_pub, N)

    def sealed(self, body=b"hello"):
        return seal(self.a, self.c.dh_pub, body, CHAT, self.pid, self.dest, self.exp)

    def test_roundtrip_reveals_sender_only_to_recipient(self):
        p = self.sealed()
        sp, dp, body = open_(self.c, p, CHAT, self.pid, self.dest, self.exp)
        self.assertEqual((sp, dp, body), (self.a.sign_pub, self.a.dh_pub, b"hello"))
        self.assertNotIn(self.a.sign_pub, p); self.assertNotIn(self.a.dh_pub, p)      # sender id not visible on the wire

    def test_other_party_cannot_open(self):
        with self.assertRaises(SealError): open_(self.b, self.sealed(), CHAT, self.pid, self.dest, self.exp)

    def test_binding_to_packet_header(self):
        p = self.sealed()
        for args in ((CHAT, os.urandom(16), self.dest, self.exp), (CHAT, self.pid, os.urandom(8), self.exp), (CHAT, self.pid, self.dest, self.exp + 1), (5, self.pid, self.dest, self.exp)):
            with self.assertRaises(SealError): open_(self.c, p, *args)

    def test_tamper_and_short(self):
        p = bytearray(self.sealed()); p[-1] ^= 1
        with self.assertRaises(SealError): open_(self.c, bytes(p), CHAT, self.pid, self.dest, self.exp)
        with self.assertRaises(SealError): open_(self.c, b"x" * 50, CHAT, self.pid, self.dest, self.exp)

    def test_impersonation_with_stolen_card_fails(self):
        # attacker puts victim A's public card in but signs with own key -> signature check fails
        from sealed import _aad, _key
        from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
        from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
        from identity import RAW
        m = Identity(); e = X25519PrivateKey.generate(); ep = e.public_key().public_bytes(**RAW)
        aad = _aad(CHAT, self.pid, self.dest, self.exp); body = b"i am A"
        sig = m.sign.sign(b"mlp1-sealed-sig" + aad + body); n = os.urandom(12)
        ct = ChaCha20Poly1305(_key(e.exchange(X25519PublicKey.from_public_bytes(self.c.dh_pub)), ep)).encrypt(n, self.a.card() + sig + body, aad)
        with self.assertRaises(SealError): open_(self.c, ep + n + ct, CHAT, self.pid, self.dest, self.exp)

    def test_fits_in_packet_and_multihop_with_blind_relay(self):
        body = b"x" * 600; p = self.sealed(body); self.assertLessEqual(len(p), MAX_PAYLOAD)
        raw = encode(CHAT, 0, 8, self.pid, self.dest, self.exp, p)
        relay = Node("B", relay=True)
        kind, fwd = relay.receive(raw, None, now=N)                 # relay learns nothing: no sender, no body
        self.assertEqual(kind, "forward")
        self.assertNotIn(self.a.sign_pub, fwd); self.assertNotIn(body[:20], fwd)
        d = decode(fwd)
        self.assertEqual(open_(self.c, d["payload"], d["ptype"], d["pid"], d["dest"], d["expiry"])[2], body)   # hop_limit change is fine

    def test_max_body_size(self):
        overhead = len(self.sealed(b""))
        self.assertEqual(MAX_PAYLOAD - overhead, 1200 - 252)      # 948 bytes of body per packet; bigger data goes via FILE_CHUNK


if __name__ == "__main__":
    unittest.main()
