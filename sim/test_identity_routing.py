import unittest
from identity import Identity, verify_card, fingerprint, discovery_id, accepts, PERIOD
from routing import discover, RouteTable

T = 1_000_000.0


class I(unittest.TestCase):
    def test_card_verifies_and_forgery_rejected(self):
        a = Identity(); c = a.card()
        self.assertEqual(verify_card(c), (a.sign_pub, a.dh_pub))
        bad = bytearray(c); bad[40] ^= 1
        self.assertIsNone(verify_card(bytes(bad)))
        self.assertIsNone(verify_card(c[:100]))
        # attacker swaps in own DH key but keeps victim's signature
        m = Identity(); forged = a.sign_pub + m.dh_pub + c[64:]
        self.assertIsNone(verify_card(forged))

    def test_fingerprint_stable_and_distinct(self):
        a, b = Identity(), Identity()
        self.assertEqual(fingerprint(a.card()), fingerprint(a.card()))
        self.assertNotEqual(fingerprint(a.card()), fingerprint(b.card()))

    def test_discovery_id_rotates_and_is_window_accepted(self):
        a = Identity()
        i1, i2 = discovery_id(a.dh_pub, T), discovery_id(a.dh_pub, T + PERIOD)
        self.assertNotEqual(i1, i2)
        self.assertTrue(accepts(a.dh_pub, i1, T + PERIOD))           # previous epoch ok
        self.assertFalse(accepts(a.dh_pub, i1, T + 3 * PERIOD))      # stale rejected
        self.assertNotEqual(discovery_id(Identity().dh_pub, T), i1)  # different people differ


class R(unittest.TestCase):
    G = {"A": {"B"}, "B": {"A", "C", "X"}, "C": {"B", "D"}, "D": {"C"}, "X": {"B", "D"}}

    def test_multi_hop_path(self):
        self.assertEqual(discover(self.G, {"B", "C"}, "A", "D"), ["A", "B", "C", "D"])

    def test_non_relay_cannot_be_intermediate(self):
        self.assertIsNone(discover(self.G, {"C"}, "A", "D"))         # B won't relay
        self.assertEqual(discover(self.G, {"B", "X"}, "A", "D"), ["A", "B", "X", "D"])

    def test_hop_bound(self):
        self.assertIsNone(discover(self.G, {"B", "C"}, "A", "D", max_hops=2))
        self.assertEqual(discover(self.G, {"B", "C"}, "A", "D", max_hops=3), ["A", "B", "C", "D"])

    def test_route_cache_expiry_and_preference(self):
        t = RouteTable(ttl=100)
        t.add("D", "B", 3, T); t.add("D", "X", 3, T)
        t.report("X", True); t.report("B", False)
        self.assertEqual(t.best("D", T + 1), "X")                    # same hops: more reliable wins
        t.add("D", "C", 2, T)
        self.assertEqual(t.best("D", T + 1), "C")                    # fewer hops wins
        self.assertIsNone(t.best("D", T + 101))                      # expired


if __name__ == "__main__":
    unittest.main()
