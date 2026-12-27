"""Add-contact payload for QR codes: MESHLINK1:<base32(card||checksum)>. Camera/QR scan is done by the app (ML Kit/ZXing)."""
import base64, hashlib
from identity import verify_card, fingerprint

PREFIX = "MESHLINK1:"


def encode(card):
    body = card + hashlib.sha256(card).digest()[:4]
    return PREFIX + base64.b32encode(body).decode().rstrip("=")


def decode(text):
    """Returns (card, fingerprint) or None. Never trusts input: prefix, charset, checksum, signature all checked."""
    t = text.strip()
    if not t.startswith(PREFIX): return None
    b = t[len(PREFIX):].upper(); b += "=" * (-len(b) % 8)
    try: raw = base64.b32decode(b)
    except Exception: return None
    if len(raw) != 132: return None
    card, chk = raw[:128], raw[128:]
    if hashlib.sha256(card).digest()[:4] != chk or verify_card(card) is None: return None
    return card, fingerprint(card)
