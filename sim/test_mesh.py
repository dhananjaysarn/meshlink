import unittest
from meshsim import Node, PacketError, decode

NOW = 1_000_000.0


class T(unittest.TestCase):
    def setUp(self):
        self.A, self.B, self.C = Node("A"), Node("B", relay=True), Node("C")

    def test_direct_message(self):
        raw = self.A.seal(self.C.pub, "hi", now=NOW)
        self.assertEqual(self.C.receive(raw, self.A.pub, now=NOW), ("deliver", "hi"))

    def test_relay_forwards_without_reading(self):
        raw = self.A.seal(self.B.pub[:0] + self.C.pub, "secret-text", now=NOW)
        kind, fwd = self.B.receive(raw, self.A.pub, now=NOW)
        self.assertEqual(kind, "forward")
        self.assertNotIn(b"secret-text", b"".join(self.B.wire_log) + fwd)
        self.assertEqual(self.C.receive(fwd, self.A.pub, now=NOW), ("deliver", "secret-text"))
        self.assertEqual(self.B.inbox, [])

    def test_relay_cannot_decrypt(self):
        raw = self.A.seal(self.C.pub, "x", now=NOW)
        p = decode(raw)
        from meshsim import ChaCha20Poly1305, _key, _aad
        from cryptography.exceptions import InvalidTag
        with self.assertRaises(InvalidTag):  # relay tries its own key
            ChaCha20Poly1305(_key(self.B.priv, self.A.pub)).decrypt(p["payload"][:12], p["payload"][12:], _aad(p))

    def test_duplicate_rejected(self):
        raw = self.A.seal(self.C.pub, "once", now=NOW)
        self.C.receive(raw, self.A.pub, now=NOW)
        self.assertEqual(self.C.receive(raw, self.A.pub, now=NOW), ("drop", "duplicate"))
        self.assertEqual(self.C.inbox, ["once"])

    def test_expired_rejected(self):
        raw = self.A.seal(self.C.pub, "old", ttl=10, now=NOW)
        self.assertEqual(self.C.receive(raw, self.A.pub, now=NOW + 11), ("drop", "expired"))

    def test_hop_limit(self):
        raw = self.A.seal(self.C.pub, "h", hops=0, now=NOW)
        self.assertEqual(self.B.receive(raw, self.A.pub, now=NOW), ("drop", "hop-limit"))

    def test_relay_disabled(self):
        self.B.relay = False
        raw = self.A.seal(self.C.pub, "h", now=NOW)
        self.assertEqual(self.B.receive(raw, self.A.pub, now=NOW), ("drop", "relay-disabled"))

    def test_malformed_and_tampered(self):
        self.assertEqual(self.C.receive(b"junk", self.A.pub, now=NOW)[0], "drop")
        raw = bytearray(self.A.seal(self.C.pub, "t", now=NOW)); raw[-1] ^= 1
        self.assertEqual(self.C.receive(bytes(raw), self.A.pub, now=NOW), ("drop", "auth-failed"))

    def test_hop_change_does_not_break_auth_but_header_tamper_does(self):
        raw = self.A.seal(self.C.pub, "t", now=NOW)
        self.B.receive(raw, self.A.pub, now=NOW)  # B decrements hop; C still ok (tested in relay test)
        bad = bytearray(raw); bad[22] ^= 1  # change dest byte -> not for C
        self.assertEqual(self.C.receive(bytes(bad), self.A.pub, now=NOW)[0], "drop")

    def test_store_carry_forward(self):
        raw = self.A.seal(self.C.pub, "later", ttl=100, now=NOW)
        self.B.relay = False
        self.assertEqual(self.B.receive(raw, self.A.pub, now=NOW)[0], "drop")  # no route now
        self.A.outbox.append(raw)                    # A keeps it queued
        self.B.relay = True; self.B.seen.clear(); self.B.order.clear()
        kind, fwd = self.B.receive(self.A.outbox[0], self.A.pub, now=NOW + 20)  # route returns, still unexpired
        self.assertEqual(self.C.receive(fwd, self.A.pub, now=NOW + 20), ("deliver", "later"))


if __name__ == "__main__":
    unittest.main()
