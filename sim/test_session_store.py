import os, tempfile, unittest
from identity import Identity
from session import hs_start, hs_respond, hs_finish, SessionError
from queue_store import Store

N = 1_000_000.0


def pair():
    a, b = Identity(), Identity()
    e, m1 = hs_start(a)
    sb, m2 = hs_respond(b, m1, a.sign_pub)
    sa = hs_finish(e, m1[:32], m2, b.sign_pub)
    return a, b, sa, sb


class S(unittest.TestCase):
    def test_roundtrip_both_directions(self):
        _, _, sa, sb = pair()
        self.assertEqual(sb.decrypt(sa.encrypt(b"hi")), b"hi")
        self.assertEqual(sa.decrypt(sb.encrypt(b"yo")), b"yo")

    def test_mitm_and_wrong_identity_rejected(self):
        a, b, _, _ = pair(); m = Identity()
        e, m1 = hs_start(a)
        with self.assertRaises(SessionError): hs_respond(b, m1, m.sign_pub)         # not who we expect
        bad = bytearray(m1); bad[10] ^= 1
        with self.assertRaises(SessionError): hs_respond(b, bytes(bad), a.sign_pub)  # swapped ephemeral
        sb, m2 = hs_respond(b, m1, a.sign_pub)
        with self.assertRaises(SessionError): hs_finish(e, m1[:32], m2, m.sign_pub)

    def test_replay_and_out_of_order(self):
        _, _, sa, sb = pair()
        c = [sa.encrypt(bytes([i])) for i in range(4)]
        self.assertEqual(sb.decrypt(c[2]), b"\2")                                   # skipped 0,1 kept
        self.assertEqual(sb.decrypt(c[0]), b"\0"); self.assertEqual(sb.decrypt(c[3]), b"\3")
        for x in (c[0], c[2]):
            with self.assertRaises(SessionError): sb.decrypt(x)                      # replay rejected

    def test_forward_secrecy_after_state_theft(self):
        _, _, sa, sb = pair()
        old = sa.encrypt(b"old secret"); sb.decrypt(old)
        stolen = sb.recv_ck                                                          # attacker steals state later
        from session import _h
        from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305 as C
        from cryptography.exceptions import InvalidTag
        for _ in range(3):                                                           # try any future/derived key on old msg
            mk = _h(stolen, b"\1"); stolen = _h(stolen, b"\2")
            with self.assertRaises(InvalidTag): C(mk).decrypt((0).to_bytes(12, "big"), old[4:], b"")

    def test_tamper_does_not_desync(self):
        _, _, sa, sb = pair()
        m = sa.encrypt(b"ok"); bad = bytearray(m); bad[-1] ^= 1
        with self.assertRaises(SessionError): sb.decrypt(bytes(bad))
        self.assertEqual(sb.decrypt(m), b"ok")                                       # good packet still works

    def test_too_far_ahead(self):
        _, _, sa, sb = pair()
        for _ in range(60): last = sa.encrypt(b"x")
        with self.assertRaises(SessionError): sb.decrypt(last)


class Q(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp(); self.p = os.path.join(self.d, "q.db"); self.k = os.urandom(32)

    def test_persists_and_plaintext_not_on_disk(self):
        s = Store(self.p, self.k); s.add(b"p1" * 8, b"TOP-SECRET-MSG", N + 100, N); s.close()
        raw = b"".join(open(os.path.join(self.d, f), "rb").read() for f in os.listdir(self.d))
        self.assertNotIn(b"TOP-SECRET-MSG", raw)
        s2 = Store(self.p, self.k); self.assertEqual(s2.due(N), [b"TOP-SECRET-MSG"])

    def test_crash_mid_write_leaves_no_partial_row(self):
        s = Store(self.p, self.k)
        s.db.execute("BEGIN IMMEDIATE")
        s.add(b"p2" * 8, b"half", N + 100, N, atomic=False)                          # never committed
        s.db.close()                                                                  # simulated crash
        self.assertEqual(Store(self.p, self.k).count(), 0)

    def test_ack_backoff_expiry_and_wrong_key(self):
        s = Store(self.p, self.k); pid = b"p3" * 8; s.add(pid, b"m", N + 30, N)
        self.assertEqual(len(s.due(N)), 1); self.assertEqual(len(s.due(N + 1)), 0); self.assertEqual(len(s.due(N + 5)), 1)
        self.assertEqual(s.due(N + 31), [])                                          # expired
        s.add(b"p4" * 8, b"m", N + 100, N); s.ack(b"p4" * 8); self.assertEqual(s.count(), 1)
        s.purge_expired(N + 31); self.assertEqual(s.count(), 0)
        s.add(b"p5" * 8, b"z", N + 100, N)
        self.assertEqual(Store(self.p, os.urandom(32)).due(N), [])                  # wrong key: nothing sent


if __name__ == "__main__":
    unittest.main()
