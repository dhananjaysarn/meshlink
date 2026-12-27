"""Passphrase-encrypted backup: MLBK1 | salt16 | nonce12 | ChaCha20-Poly1305(scrypt(pass)). Header is authenticated."""
import os
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.exceptions import InvalidTag

MAGIC, N = b"MLBK1", 2 ** 15


class BackupError(Exception): pass


def _key(pw, salt): return Scrypt(salt=salt, length=32, n=N, r=8, p=1).derive(pw.encode())


def export(data, passphrase):
    if len(passphrase) < 8: raise BackupError("passphrase too short")
    salt, nonce = os.urandom(16), os.urandom(12)
    hdr = MAGIC + salt + nonce
    return hdr + ChaCha20Poly1305(_key(passphrase, salt)).encrypt(nonce, data, hdr)


def restore(blob, passphrase):
    if len(blob) < 45 or blob[:5] != MAGIC: raise BackupError("not a MeshLink backup")
    hdr = blob[:33]
    try: return ChaCha20Poly1305(_key(passphrase, blob[5:21])).decrypt(blob[21:33], blob[33:], hdr)
    except InvalidTag: raise BackupError("wrong passphrase or corrupted file")
