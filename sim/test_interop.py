"""Rust <-> Python compatibility. Skipped automatically when cargo is not installed."""
import os, shutil, subprocess, sys, unittest, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "tools"))
from gen_vectors import ident
from sealed import open_

CORE = pathlib.Path(__file__).resolve().parent.parent / "core"


@unittest.skipUnless(shutil.which("cargo"), "cargo not installed")
class Interop(unittest.TestCase):
    def test_python_opens_rust_sealed_payload(self):
        out = subprocess.run(["cargo", "run", "-q", "--example", "sealed_vector"], cwd=CORE, capture_output=True, text=True, timeout=250)
        self.assertEqual(out.returncode, 0, out.stderr[-500:])
        payload = bytes.fromhex(out.stdout.strip())
        a, c = ident(bytes([1]) * 32, bytes([2]) * 32), ident(bytes([3]) * 32, bytes([4]) * 32)
        sp, dp, body = open_(c, payload, 1, bytes(range(16)), bytes(range(8)), 2_000_000_000)
        self.assertEqual((body, sp), (b"hello from rust", a.sign_pub))


if __name__ == "__main__":
    unittest.main()
