"""Voice-call building blocks (sim): compact encrypted frames, replay window, jitter buffer, latency budget, call state machine.
Codec is a stand-in (Opus ~16 kbps => 40-byte frame per 20 ms); real audio capture/codec/echo-cancel live in the Android app."""
import hashlib, hmac, random
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.exceptions import InvalidTag

FRAME_MS, CODEC_BPS = 20, 16000
FRAME_BYTES = CODEC_BPS * FRAME_MS // 8000          # 40
HDR = 9                                             # type(1) call_id(4) seq(4); sent in the clear, authenticated as AAD
TAG = 16
T_VOICE = 10


class VoiceError(Exception): pass


def call_key(session_secret, call_id): return hmac.new(session_secret, b"mlp1-voice" + call_id, hashlib.sha256).digest()


def wire_kbps(link_header=0):
    return (HDR + FRAME_BYTES + TAG + link_header) * 8 * (1000 // FRAME_MS) / 1000


class Sender:
    def __init__(self, key, call_id): self.k, self.cid, self.seq = ChaCha20Poly1305(key), call_id, 0
    def frame(self, audio):
        if len(audio) > 400: raise VoiceError("frame too large")
        h = bytes([T_VOICE]) + self.cid + self.seq.to_bytes(4, "big")
        out = h + self.k.encrypt(self.seq.to_bytes(12, "big"), audio, h); self.seq += 1; return out


class Receiver:
    WIN = 64
    def __init__(self, key, call_id): self.k, self.cid, self.top, self.mask = ChaCha20Poly1305(key), call_id, -1, 0
    def open(self, w):
        if len(w) < HDR + TAG or w[0] != T_VOICE or w[1:5] != self.cid: raise VoiceError("not for this call")
        seq = int.from_bytes(w[5:9], "big")
        if self.top - seq >= self.WIN: raise VoiceError("too old")
        if seq <= self.top and (self.mask >> (self.top - seq)) & 1: raise VoiceError("replay")
        try: pt = self.k.decrypt(seq.to_bytes(12, "big"), w[HDR:], w[:HDR])
        except InvalidTag: raise VoiceError("auth failed")
        if seq > self.top: self.mask = ((self.mask << (seq - self.top)) | 1) & ((1 << self.WIN) - 1); self.top = seq   # mark only after auth
        else: self.mask |= 1 << (self.top - seq)
        return seq, pt


class JitterBuffer:
    """Fixed playout delay: frame seq plays at first_arrival + target + seq*20ms. Late/missing frames are concealed (PLC in the app)."""
    def __init__(self, target_ms): self.target, self.t0, self.frames = target_ms, None, {}
    def push(self, seq, arrival_ms, audio):
        if self.t0 is None: self.t0 = arrival_ms - seq * FRAME_MS
        if seq in self.frames: return "dup"
        if arrival_ms > self.t0 + self.target + seq * FRAME_MS + FRAME_MS: return "late"      # missed its playout slot
        self.frames[seq] = audio; return "ok"
    def play(self, last_seq):
        got = sum(1 for s in range(last_seq + 1) if s in self.frames)
        return dict(played=got, concealed=last_seq + 1 - got)


def verdict(one_way_ms):  # ITU-T G.114 guidance: <=150 ms good, up to ~400 ms limit
    return "good" if one_way_ms <= 150 else "acceptable" if one_way_ms <= 300 else "poor" if one_way_ms <= 400 else "unusable"


def one_way_ms(hops, per_hop_ms, jitter_target_ms, codec_ms=40): return hops * per_hop_ms + jitter_target_ms + codec_ms


class Call:
    """Never auto-answers; mic permission and user consent required; ends cleanly on any side."""
    def __init__(self, mic_ok=True): self.s, self.mic_ok, self.t = "idle", mic_ok, 0
    def _need(self, *st):
        if self.s not in st: raise VoiceError(f"invalid in state {self.s}")
    def dial(self, now, peer_reachable_live):
        self._need("idle")
        if not peer_reachable_live: raise VoiceError("no live connection: calls cannot be stored for later")
        if not self.mic_ok: raise VoiceError("microphone permission denied")
        self.s, self.t = "ringing_out", now
    def incoming(self, now, busy=False):
        self._need("idle")
        if busy: self.s = "ended:busy"; return
        self.s, self.t = "ringing_in", now
    def accept(self, now, user_tapped_accept):
        self._need("ringing_in")
        if not user_tapped_accept or not self.mic_ok: raise VoiceError("needs user consent and microphone permission")
        self.s = "active"
    def remote_accepted(self): self._need("ringing_out"); self.s = "active"
    def reject(self): self._need("ringing_in", "ringing_out"); self.s = "ended:rejected"
    def tick(self, now, ring_s=30):
        if self.s in ("ringing_in", "ringing_out") and now - self.t >= ring_s: self.s = "ended:missed"
    def hangup(self): self._need("active", "ringing_in", "ringing_out"); self.s = "ended:hangup"


def simulate_link(hops, frames=500, per_hop_ms=15, jitter_ms=8, loss_per_hop=0.02, target_ms=60, seed=1):
    rnd = random.Random(seed); jb = JitterBuffer(target_ms); lat = []
    for seq in range(frames):
        t, lost = seq * FRAME_MS, False
        for _ in range(hops):
            if rnd.random() < loss_per_hop: lost = True; break
            t += max(1.0, rnd.gauss(per_hop_ms, jitter_ms))
        if lost: continue
        jb.push(seq, t, b"a"); lat.append(t - seq * FRAME_MS)
    r = jb.play(frames - 1); r["avg_net_ms"] = sum(lat) / max(1, len(lat)); r["concealed_pct"] = 100 * r["concealed"] / frames
    return r
