import unittest
import dtn

SEEDS = (1, 2, 3)


def mean(**kw): return sum(dtn.run(seed=s, **kw)["ratio"] for s in SEEDS) / len(SEEDS)


class D(unittest.TestCase):
    def test_deterministic(self): self.assertEqual(dtn.run(seed=4), dtn.run(seed=4))

    def test_mobility_enables_store_carry_forward(self):
        self.assertLess(mean(speed=0), 0.3)            # disconnected static network: little gets through
        self.assertGreater(mean(speed=0.04), 0.7)      # same network with moving carriers: most is delivered
        self.assertGreaterEqual(mean(speed=0.1), mean(speed=0.04) - 0.05)

    def test_copy_budget_and_expiry_respected(self):
        for s in SEEDS:
            for kw in (dict(), dict(loss=0.5), dict(ttl=30), dict(copies=2)):
                r = dtn.run(seed=s, **kw)
                self.assertLessEqual(r["max_copies"], kw.get("copies", 4)); self.assertEqual(r["late"], 0)

    def test_loss_hurts_but_retries_still_deliver(self):
        self.assertLess(mean(loss=0.9), mean(loss=0.0)); self.assertGreater(mean(loss=0.9), 0.4)

    def test_relays_and_buffers_and_ttl_matter(self):
        self.assertLess(mean(relay_frac=0.0), mean(relay_frac=1.0))
        self.assertLessEqual(mean(buf_cap=2), mean(buf_cap=20))
        self.assertLess(mean(ttl=30), mean(ttl=250))


if __name__ == "__main__":
    unittest.main()
