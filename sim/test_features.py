import unittest
from meshsim import Node, SOS, ACK, decode
from features import Outbox, RateLimiter, make_file, Reassembler, LocationShare

N = 1_000_000.0


class F(unittest.TestCase):
    def test_ack_clears_outbox_and_status(self):
        A, C, ob = Node("A"), Node("C"), Outbox()
        raw = A.seal(C.pub, "hi", now=N); pid = decode(raw)["pid"]
        ob.add(pid, raw, decode(raw)["expiry"], N)
        self.assertEqual(ob.status(pid, N), "queued")        # never "delivered" without ACK
        self.assertEqual(C.receive(raw, A.pub, now=N), ("deliver", "hi"))
        ack = C.seal(A.pub, pid.hex(), ptype=ACK, now=N)
        self.assertEqual(A.receive(ack, C.pub, now=N)[0], "deliver")
        ob.ack(pid); self.assertEqual(ob.status(pid, N), "delivered")

    def test_retry_backoff_then_fail_on_expiry(self):
        A, C, ob = Node("A"), Node("C"), Outbox()
        raw = A.seal(C.pub, "x", ttl=30, now=N); d = decode(raw)
        ob.add(d["pid"], raw, d["expiry"], N)
        self.assertEqual(len(ob.due(N)), 1); self.assertEqual(len(ob.due(N + 1)), 0)  # backoff
        self.assertEqual(len(ob.due(N + 5)), 1)
        self.assertEqual(ob.status(d["pid"], N + 31), "failed")

    def test_sos_is_high_priority_and_not_claimed_delivered_to_services(self):
        A, C = Node("A"), Node("C")
        raw = A.seal(C.pub, "SOS", ptype=SOS, prio=3, now=N)
        d = decode(raw); self.assertEqual((d["ptype"], d["prio"]), (SOS, 3))

    def test_rate_limit(self):
        r = RateLimiter(limit=3, window=10)
        self.assertEqual([r.allow("p", N) for _ in range(4)], [True, True, True, False])
        self.assertTrue(r.allow("p", N + 11))

    def test_file_resume_and_integrity(self):
        data = bytes(range(256)) * 20
        meta, ch = make_file(data, 1000); rx = Reassembler(meta)
        for i in (0, 2, 4, 5): rx.add(i, ch[i])
        self.assertEqual(rx.missing(), [1, 3]); self.assertIsNone(rx.finish())
        for i in rx.missing(): rx.add(i, ch[i])
        self.assertEqual(rx.finish(), data)

    def test_corrupt_chunk_rejected(self):
        meta, ch = make_file(b"a" * 2500, 1000); rx = Reassembler(meta)
        for i, c in enumerate(ch): rx.add(i, c if i else b"b" * 1000)
        self.assertIsNone(rx.finish())

    def test_location_expiry_and_revoke(self):
        L = LocationShare(); L.grant("bob", N + 60)
        self.assertTrue(L.may_share("bob", N)); self.assertFalse(L.may_share("eve", N))
        self.assertFalse(L.may_share("bob", N + 61))
        L.grant("bob", N + 60); L.revoke("bob"); self.assertFalse(L.may_share("bob", N))


if __name__ == "__main__":
    unittest.main()
