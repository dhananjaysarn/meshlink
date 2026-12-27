# MLP/1 (MeshLink-specific draft - not an established standard)
Header (40 bytes, big-endian):
| off | size | field |
| 0 | 2 | magic "ML" |
| 2 | 1 | version (=1) |
| 3 | 1 | type: 1 CHAT 2 FILE_OFFER 3 FILE_CHUNK 4 LOCATION 5 SOS 6 ACK 7 ROUTE_DISCOVERY 8 ROUTE_REPLY 9 HEARTBEAT 10 VOICE 11 CALL_SIGNAL 12 FRIEND_REQ |
| 4 | 1 | priority 0 low .. 3 SOS |
| 5 | 1 | hop_limit (decremented per hop; mutable, NOT authenticated) |
| 6 | 16 | packet_id (random) |
| 22 | 8 | dest (opaque rotating id) |
| 30 | 8 | expiry (unix secs) |
| 38 | 2 | payload_len |
Then payload (max 1200 bytes) = nonce(12) || ChaCha20-Poly1305 ciphertext+tag.
Payload formats (MeshLink-specific):
- SEALED (first contact, store-and-forward): eph_pub(32) | nonce(12) | AEAD( sender_card(128) | sig(64) | body ), key = HKDF(X25519(eph, dest_dh_pub)).
  AAD = type|packet_id|dest|expiry (hop_limit excluded because relays change it). Sender identity is inside the ciphertext, so relays never see it.
  Overhead 252 bytes -> 948 bytes body per packet; larger data uses FILE_CHUNK. No forward secrecy against later theft of the recipient static key.
  Reference: sim/sealed.py (tested). Receiver must check the sender against known contacts (anyone can send a sealed packet).
- SESSION (after handshake): Noise XX session, per-message keys, replay protection. Reference: sim/session.py (placeholder), core/src/session.rs (Noise, uncompiled).
dest = rotating discovery id, HMAC(dest_dh_pub, epoch)[:8], 15-minute epochs, current + previous accepted (sim/identity.py).
Relay rules: drop if malformed, expired, already seen, or hop_limit==0; else decrement and forward.
Retry: sender retries with backoff until ACK or expiry. Unknown version: drop.
Planned: ephemeral keys / Noise for forward secrecy; protobuf bodies; RFC 9171 interop review.
