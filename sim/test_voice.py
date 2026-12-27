import os, unittest
import voice as V

K, CID = os.urandom(32), os.urandom(4)


class Crypto(unittest.TestCase):
    def test_roundtrip_and_key_separation(self):
        s, r = V.Sender(K, CID), V.Receiver(K, CID); f = s.frame(b"a" * 40)
        self.assertEqual(r.open(f), (0, b"a" * 40)); self.assertNotIn(b"a" * 40, f)
        self.assertNotEqual(V.call_key(b"s" * 32, b"1111"), V.call_key(b"s" * 32, b"2222"))

    def test_replay_tamper_wrong_call_old(self):
        s, r = V.Sender(K, CID), V.Receiver(K, CID); fs = [s.frame(bytes([i]) * 40) for i in range(3)]
        r.open(fs[2]); r.open(fs[0])                                     # out of order ok
        for f in (fs[2], fs[0]):
            with self.assertRaises(V.VoiceError): r.open(f)             # replay
        bad = bytearray(fs[1]); bad[-1] ^= 1
        with self.assertRaises(V.VoiceError): r.open(bytes(bad))
        self.assertEqual(r.open(fs[1])[0], 1)                            # tamper did not poison the window
        with self.assertRaises(V.VoiceError): V.Receiver(K, os.urandom(4)).open(fs[1])
        with self.assertRaises(V.VoiceError): V.Receiver(os.urandom(32), CID).open(V.Sender(K, CID).frame(b"x" * 40))
        for _ in range(100): last = s.frame(b"z" * 40)
        r.open(last)
        with self.assertRaises(V.VoiceError): r.open(fs[0])              # outside 64-frame window

    def test_bandwidth(self):
        self.assertEqual(V.FRAME_BYTES, 40); self.assertAlmostEqual(V.wire_kbps(), 26.0, 1)       # 65 B / 20 ms
        self.assertAlmostEqual(V.wire_kbps(link_header=40), 42.0, 1)                               # if full MLP/1 header were added


class Jitter(unittest.TestCase):
    def test_inorder_reordered_late_dup(self):
        j = V.JitterBuffer(60)
        self.assertEqual(j.push(0, 100, b"a"), "ok"); self.assertEqual(j.push(2, 150, b"c"), "ok")
        self.assertEqual(j.push(1, 155, b"b"), "ok")                      # reordered within delay
        self.assertEqual(j.push(1, 156, b"b"), "dup")
        self.assertEqual(j.push(3, 400, b"d"), "late")                    # missed slot
        self.assertEqual(j.play(3), dict(played=3, concealed=1))


class Budget(unittest.TestCase):
    def test_verdicts(self):
        self.assertEqual(V.verdict(150), "good"); self.assertEqual(V.verdict(250), "acceptable")
        self.assertEqual(V.verdict(350), "poor"); self.assertEqual(V.verdict(450), "unusable")
        self.assertEqual(V.verdict(V.one_way_ms(1, 20, 60)), "good")
        self.assertEqual(V.verdict(V.one_way_ms(8, 50, 100)), "unusable")

    def test_more_hops_more_loss_and_delay(self):
        r = [V.simulate_link(h) for h in (1, 3, 6)]
        self.assertLessEqual(r[0]["concealed_pct"], r[1]["concealed_pct"]); self.assertLess(r[1]["concealed_pct"], r[2]["concealed_pct"])
        self.assertLess(r[0]["avg_net_ms"], r[2]["avg_net_ms"]); self.assertLess(r[0]["concealed_pct"], 5)


class CallFlow(unittest.TestCase):
    def test_happy_path(self):
        a, b = V.Call(), V.Call(); a.dial(0, True); b.incoming(0); b.accept(1, True); a.remote_accepted()
        self.assertEqual((a.s, b.s), ("active", "active")); a.hangup(); self.assertEqual(a.s, "ended:hangup")

    def test_guards(self):
        with self.assertRaises(V.VoiceError): V.Call().dial(0, False)                # no live link: not stored-for-later
        with self.assertRaises(V.VoiceError): V.Call(mic_ok=False).dial(0, True)
        b = V.Call(); b.incoming(0)
        with self.assertRaises(V.VoiceError): b.accept(1, False)                     # no auto-answer
        with self.assertRaises(V.VoiceError): V.Call().hangup()

    def test_busy_reject_timeout(self):
        b = V.Call(); b.incoming(0, busy=True); self.assertEqual(b.s, "ended:busy")
        c = V.Call(); c.incoming(0); c.reject(); self.assertEqual(c.s, "ended:rejected")
        d = V.Call(); d.dial(0, True); d.tick(29); self.assertEqual(d.s, "ringing_out"); d.tick(30); self.assertEqual(d.s, "ended:missed")


if __name__ == "__main__":
    unittest.main()
