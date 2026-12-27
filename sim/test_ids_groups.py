import os, unittest
from identity import Identity, discovery_id
import ids as I
from groups import Group, GroupError, FANOUT_MAX
from sealed import open_, SealError

N = 1_000_000.0


def keys(i): return i.sign_pub, i.dh_pub


class IDs(unittest.TestCase):
    def test_format_parse_and_normalisation(self):
        a = Identity(); t = I.user_id(a.sign_pub)
        self.assertRegex(t, r"^ML(-[A-Z2-7]{4}){5}-[A-Z2-7]{2}$"); self.assertEqual(len(I.parse_id(t)), 20)
        for v in (t.lower(), t.replace("-", " "), "  " + t + "\n", t.replace("-", "")): self.assertEqual(I.parse_id(v), I.parse_id(t))
        self.assertEqual(I.user_id(a.sign_pub), t)                                   # deterministic from the key

    def test_unique_across_many_accounts(self):
        s = {I.user_id(Identity().sign_pub) for _ in range(2000)}; self.assertEqual(len(s), 2000)

    def test_typo_detection(self):
        t = I.user_id(Identity().sign_pub); body = [c for c in t if c.isalnum()][2:]; caught = total = 0
        for pos in range(len(t)):
            if not t[pos].isalnum() or pos < 2: continue
            for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567":
                if c == t[pos]: continue
                total += 1; caught += I.parse_id(t[:pos] + c + t[pos + 1:]) is None
        self.assertGreater(caught / total, 0.99)
        self.assertIsNone(I.parse_id("ML-AAAA")); self.assertIsNone(I.parse_id(t.replace("ML", "MG", 1))); self.assertIsNone(I.parse_id("ML-" + "0189-" * 5 + "AB"))

    def test_id_bound_to_card(self):
        a, m = Identity(), Identity(); t = I.user_id(a.sign_pub)
        self.assertTrue(I.id_matches_card(t, a.card())); self.assertFalse(I.id_matches_card(t, m.card()))
        self.assertTrue(I.short(t).startswith("…"))


class Friends(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.c = Identity(), Identity(), Identity()
        self.fa = I.FriendBook(self.a.sign_pub); self.fb = I.FriendBook(self.b.sign_pub)

    def test_add_by_id_then_card_resolves_only_matching_identity(self):
        bid = I.user_id(self.b.sign_pub); self.assertEqual(self.fa.add_by_id(bid, N), "pending")
        with self.assertRaises(I.FriendError): self.fa.resolve_card(self.c.card(), N)           # stranger answers with another identity
        self.assertEqual(self.fa.resolve_card(self.b.card(), N), bid); self.assertIn(bid, self.fa.friends)
        self.assertEqual(self.fa.add_by_id(bid, N), "already-friends")

    def test_guards(self):
        with self.assertRaises(I.FriendError): self.fa.add_by_id("ML-AAAA-BBBB", N)
        with self.assertRaises(I.FriendError): self.fa.add_by_id(I.user_id(self.a.sign_pub), N)  # self
        bid = I.user_id(self.b.sign_pub); self.fa.add_by_id(bid, N)
        with self.assertRaises(I.FriendError): self.fa.resolve_card(self.b.card(), N + 8 * 86400)  # pending expired
        self.assertEqual(self.fa.resolve_card(self.b.card(), N + 8 * 86400, scanned_in_person=True), bid)  # QR in person is explicit consent
        self.fa.block(bid)
        with self.assertRaises(I.FriendError): self.fa.add_by_id(bid, N)

    def test_request_flow_no_auto_accept(self):
        pid, dest, exp = os.urandom(16), discovery_id(self.b.dh_pub, N), int(N + 86400)
        p = self.fa.request(self.a, self.b.dh_pub, "hi, it's Asha " + "x" * 300, N, pid, dest)
        sid = self.fb.receive_request(self.b, p, pid, dest, int(N + 7 * 86400), N)
        self.assertEqual(sid, I.user_id(self.a.sign_pub)); self.assertNotIn(sid, self.fb.friends)
        self.assertLessEqual(len(self.fb.inbox[sid]["note"]), I.NOTE_MAX); self.assertTrue(self.fb.inbox[sid]["note"].startswith("hi, it's Asha"))
        self.fb.accept(sid); self.assertIn(sid, self.fb.friends)

    def test_spam_controls_and_wrong_recipient(self):
        pid, dest = os.urandom(16), discovery_id(self.b.dh_pub, N)
        p = self.fa.request(self.a, self.b.dh_pub, "x", N, pid, dest)
        self.assertIsNone(self.fb.receive_request(self.c, p, pid, dest, int(N + 7 * 86400), N))   # not the recipient
        self.assertIsNotNone(self.fb.receive_request(self.b, p, pid, dest, int(N + 7 * 86400), N))
        self.assertIsNone(self.fb.receive_request(self.b, p, pid, dest, int(N + 7 * 86400), N))   # duplicate while pending
        sid = I.user_id(self.a.sign_pub); self.fb.block(sid)
        self.assertIsNone(self.fb.receive_request(self.b, p, pid, dest, int(N + 7 * 86400), N + 1))
        fb2 = I.FriendBook(self.b.sign_pub, per_hour=2)
        for k in range(5):
            pid = os.urandom(16); q = self.fa.request(self.a, self.b.dh_pub, "x", N, pid, dest)
            fb2.receive_request(self.b, q, pid, dest, int(N + 7 * 86400), N + k); fb2.decline(sid)
        self.assertEqual(len(fb2.seen[sid]), 2)                                                   # flood capped per hour


class Groups(unittest.TestCase):
    def setUp(self):
        self.a, self.b, self.c, self.d = Identity(), Identity(), Identity(), Identity()
        self.g = Group(self.a, "Family")

    def join(self, who, by=None, **kw):
        return self.g.join(self.g.invite(by or self.a, N, **kw), who.sign_pub, who.dh_pub, N)

    def test_ids_and_invites(self):
        self.assertIsNotNone(I.parse_id(self.g.id, "MG")); self.assertIsNotNone(I.parse_id(Group(self.a, "C", "community").id, "MC"))
        t = self.g.invite(self.a, N, max_uses=1); self.g.join(t, self.b.sign_pub, self.b.dh_pub, N)
        with self.assertRaises(GroupError): self.g.join(t, self.c.sign_pub, self.c.dh_pub, N)              # used up
        with self.assertRaises(GroupError): self.g.join(self.g.invite(self.a, N, ttl=10), self.c.sign_pub, self.c.dh_pub, N + 11)  # expired

    def test_forged_and_tampered_invites(self):
        with self.assertRaises(GroupError): self.g.invite(self.c, N)                                       # non-member cannot invite
        t = self.g.invite(self.a, N); t2 = dict(t, exp=t["exp"] + 999)
        with self.assertRaises(GroupError): self.g.join(t2, self.c.sign_pub, self.c.dh_pub, N)             # tampered
        forged = dict(t, sign_pub=self.c.sign_pub, inviter=I.user_id(self.c.sign_pub)); forged["sig"] = self.c.sign.sign(b"x")
        with self.assertRaises(GroupError): self.g.join(forged, self.d.sign_pub, self.d.dh_pub, N)

    def test_roles_remove_ban_leave_full(self):
        self.join(self.b); bid = I.user_id(self.b.sign_pub); self.g.set_role(self.a, bid, "mod")
        cid = self.join(self.c, by=self.b)                                                                # mods may invite
        with self.assertRaises(GroupError): self.g.remove(self.b, I.user_id(self.a.sign_pub))           # mod cannot remove admin
        self.g.remove(self.b, cid, ban=True)
        with self.assertRaises(GroupError): self.join(self.c)                                              # banned
        with self.assertRaises(GroupError): self.g.leave(I.user_id(self.a.sign_pub))                     # last admin
        small = Group(self.a, "S", max_members=1)
        with self.assertRaises(GroupError): small.join(small.invite(self.a, N), self.b.sign_pub, self.b.dh_pub, N)

    def test_fanout_private_per_member_and_channel_rules(self):
        self.join(self.b); self.join(self.c)
        out = self.g.fanout(self.b, b"photo-note", N)
        self.assertEqual(set(out), {I.user_id(self.a.sign_pub), I.user_id(self.c.sign_pub)})
        pa = out[I.user_id(self.a.sign_pub)]; h = (pa["ptype"], pa["pid"], pa["dest"], pa["expiry"])
        sp, dp, body = open_(self.a, pa["payload"], *h)
        self.assertTrue(body.startswith(self.g.id.encode()) and body.endswith(b"photo-note")); self.assertEqual(sp, self.b.sign_pub)
        with self.assertRaises(SealError): open_(self.d, pa["payload"], *h)                                # outsider cannot read
        with self.assertRaises(SealError): open_(self.c, pa["payload"], *h)                                # another member cannot read A's copy
        com = Group(self.a, "Town", "community"); com.join(com.invite(self.a, N), self.b.sign_pub, self.b.dh_pub, N)
        com.fanout(self.a, b"notice", N, channel="announcements")
        with self.assertRaises(GroupError): com.fanout(self.b, b"spam", N, channel="announcements")
        with self.assertRaises(GroupError): com.fanout(self.d, b"hi", N)                                  # non-member

    def test_fanout_cap(self):
        big = Group(self.a, "Big", "community", max_members=500)
        for _ in range(FANOUT_MAX):
            i = Identity(); big.join(big.invite(self.a, N), i.sign_pub, i.dh_pub, N)
        with self.assertRaises(GroupError): big.fanout(self.a, b"x", N)


if __name__ == "__main__":
    unittest.main()
