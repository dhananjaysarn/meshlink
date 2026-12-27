import random, unittest
import netsim
from meshsim import Node, decode, PacketError
from policy import Policy
import contact_qr, backup

N = 1_000_000.0


class Net(unittest.TestCase):
    def test_all_routable_messages_delivered_and_relays_blind(self):
        s = netsim.run(n=50, radius=0.25, relay_frac=1.0, msgs=80, seed=7)
        self.assertGreater(s["routable"], 20)
        self.assertEqual(s["delivered"], s["routable"])
        self.assertEqual(s["plaintext_at_relay"], 0)
        self.assertTrue(all(h <= 8 for h in s["hops"]))

    def test_fewer_relays_means_fewer_routes(self):
        hi = netsim.run(relay_frac=1.0, seed=3, msgs=100)["routable"]
        lo = netsim.run(relay_frac=0.2, seed=3, msgs=100)["routable"]
        self.assertGreaterEqual(hi, lo)

    def test_no_relays_only_direct_neighbours(self):
        s = netsim.run(relay_frac=0.0, seed=5, msgs=100)
        self.assertTrue(all(h == 1 for h in s["hops"]))

    def test_hop_limit_enforced_on_wire(self):
        s = netsim.run(n=60, radius=0.18, relay_frac=1.0, msgs=80, seed=11, max_hops=3)
        self.assertTrue(all(h <= 3 for h in s["hops"]))


class Pol(unittest.TestCase):
    def mk(self, **k): return Policy(enabled=True, **k)

    def test_off_by_default_even_for_sos(self):
        p = Policy(emergency_ok=True); self.assertEqual(p.allow(100, N, True, True, 90, emergency=True), (False, "relay-off"))

    def test_wifi_charging_battery(self):
        self.assertEqual(self.mk().allow(1, N, False, True, 90)[1], "wifi-only")
        self.assertEqual(self.mk(charging_only=True).allow(1, N, True, False, 90)[1], "charging-only")
        self.assertEqual(self.mk().allow(1, N, True, True, 10)[1], "battery-low")
        self.assertTrue(self.mk(emergency_ok=True).allow(1, N, True, True, 10, emergency=True)[0])
        self.assertFalse(self.mk(emergency_ok=False).allow(1, N, True, True, 10, emergency=True)[0])

    def test_daily_quota_and_reset(self):
        p = self.mk(daily_bytes=1000)
        self.assertTrue(p.allow(600, N, True, True, 90)[0]); self.assertEqual(p.allow(600, N, True, True, 90)[1], "quota")
        self.assertTrue(p.allow(600, N + 86400, True, True, 90)[0])


class Fuzz(unittest.TestCase):
    def test_decoders_never_crash_on_garbage(self):
        r = random.Random(1); a, c = Node("a"), Node("c", relay=True)
        for _ in range(3000):
            b = bytes(r.getrandbits(8) for _ in range(r.randint(0, 120)))
            try: decode(b)
            except PacketError: pass
            k, _ = c.receive(b, a.pub, now=N); self.assertIn(k, ("drop", "forward", "deliver"))
            self.assertIsNone(contact_qr.decode("MESHLINK1:" + b.hex()[:60]))
        for _ in range(20):
            b = bytes(r.getrandbits(8) for _ in range(r.randint(0, 100)))
            with self.assertRaises(backup.BackupError): backup.restore(b, "whatever-pass")

    def test_mutated_valid_packets_are_dropped_or_authenticated(self):
        r = random.Random(2); a, c = Node("a"), Node("c")
        good = a.seal(c.pub, "hello", now=N)
        for _ in range(500):
            m = bytearray(good); m[r.randrange(len(m))] ^= 1 << r.randrange(8)
            k, v = Node.receive(c2 := Node("c2"), bytes(m), a.pub, now=N)   # wrong recipient: must never deliver
            self.assertNotEqual(k, "deliver")
            c.seen.clear(); c.order.clear(); c.inbox.clear()
            k, v = c.receive(bytes(m), a.pub, now=N)
            if k == "deliver": self.assertEqual(v, "hello")             # only changes to unauthenticated hop_limit may still deliver


if __name__ == "__main__":
    unittest.main()
