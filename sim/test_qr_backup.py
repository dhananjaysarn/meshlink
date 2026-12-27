import unittest
from identity import Identity
import contact_qr as Q
import backup as B


class QR(unittest.TestCase):
    def test_roundtrip_and_fingerprint(self):
        c = Identity().card(); t = Q.encode(c); self.assertTrue(t.startswith("MESHLINK1:"))
        self.assertEqual(Q.decode(t)[0], c); self.assertEqual(Q.decode(" " + t.lower().replace("meshlink1", "MESHLINK1") + "\n")[0], c)

    def test_rejects_bad_input(self):
        c = Identity().card(); t = Q.encode(c)
        bad = t[:-3] + ("AAA" if t[-3:] != "AAA" else "BBB")
        for x in ("", "hello", t[:40], bad, "MESHLINK1:!!!!", t.replace("MESHLINK1", "OTHER")): self.assertIsNone(Q.decode(x))

    def test_forged_card_with_valid_checksum_rejected(self):
        a, m = Identity(), Identity(); c = a.card()
        forged = c[:32] + m.dh_pub + c[64:]          # attacker swaps DH key, recomputes checksum
        self.assertIsNone(Q.decode(Q.encode(forged)))


class BK(unittest.TestCase):
    def test_roundtrip_wrong_pass_tamper(self):
        d = b'{"contacts":["bob"]}'; blob = B.export(d, "correct horse")
        self.assertEqual(B.restore(blob, "correct horse"), d)
        self.assertNotIn(b"contacts", blob)
        with self.assertRaises(B.BackupError): B.restore(blob, "wrong passphrase")
        t = bytearray(blob); t[-1] ^= 1
        with self.assertRaises(B.BackupError): B.restore(bytes(t), "correct horse")
        h = bytearray(blob); h[6] ^= 1                # header/salt tamper
        with self.assertRaises(B.BackupError): B.restore(bytes(h), "correct horse")

    def test_short_pass_and_non_backup(self):
        with self.assertRaises(B.BackupError): B.export(b"x", "short")
        with self.assertRaises(B.BackupError): B.restore(b"junk" * 20, "whatever1")
        self.assertNotEqual(B.export(b"x", "longenough1"), B.export(b"x", "longenough1"))  # fresh salt/nonce


if __name__ == "__main__":
    unittest.main()
