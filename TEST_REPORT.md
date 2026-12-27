# TEST_REPORT
## Verified (software simulation only, Python 3.12, `cd sim && python3 -m unittest -v`) - 10/10 pass
direct E2E message; A>B>C relay forwards and plaintext never appears in relay bytes; relay key cannot decrypt;
duplicate rejected; expired rejected; hop limit enforced; relay-disabled drops; malformed + tampered packets rejected;
header tamper rejected; store-carry-forward after route returns.
## NOT verified
Rust core (no Rust toolchain in authoring environment, never compiled), real Bluetooth/Wi-Fi, Android, battery/data quotas,
location sharing, files, SOS, forward secrecy (sim uses static keys).
## Hardware tests required
HW-1: two phones, airplane mode + Bluetooth/Wi-Fi on, message delivered.
HW-2: three phones A>B>C, B shows only ciphertext.

## Update: features (sim/test_features.py) - 17/17 total pass
ACK-driven status (never "delivered" without ACK), retry with backoff, failure on expiry, SOS priority 3, per-peer rate limit,
file resume + SHA-256 integrity, corrupt chunk rejected, location expiry/revoke.
UI (ui/index.html): clickable simulation, syntax-checked only; not tested on devices.

UI v2 (ui/index.html): all tabs + chat/group/verify/file paths smoke-tested in Node with a fake DOM (no errors). Not tested on real phones or browsers.

## Update: identity + routing (sim) - 24/24 total pass
Ed25519-signed contact cards (forgery/tamper rejected), stable fingerprints, rotating 15-min discovery IDs (window accepted, stale rejected, unlinkable across people), bounded route discovery (only relays as intermediates, hop bound), route cache expiry, reliability + hop-count preference.
Bug found by tests and fixed: discovery exceeded max_hops by one.
NOT done: Noise handshake / forward secrecy (current sim is static-key AEAD).

## Update: sessions + queue (sim) - 33/33 total pass
Forward-secret session: authenticated ephemeral key exchange (MITM/wrong identity/swapped ephemeral rejected), symmetric ratchet,
replay rejected, out-of-order within 50, tampered packet does not desync, used keys deleted (state theft cannot open past messages).
Encrypted crash-safe queue (sqlite WAL): survives restart, plaintext absent from disk files, uncommitted write leaves no partial row,
backoff/expiry/ack/purge, wrong key sends nothing.
CAVEAT: handshake is STS-style placeholder, not Noise; Python sqlite is not SQLCipher; key is not in a Keystore.
UI v3: languages (en/hi/mr for tabs, statuses, message box), text size, chat search, emergency contacts for SOS, permission-denied screen,
switch roles for screen readers: smoke-tested in Node only. Onboarding/other screens are English-only; Hindi/Marathi wording needs native review.

## Update: QR payload + backup (sim) - 38/38 total pass
QR payload MESHLINK1: roundtrip, rejects junk/truncated/bad checksum/forged card (even with recomputed checksum).
Passphrase backup (scrypt + ChaCha20-Poly1305): roundtrip, wrong passphrase, tampered body/header rejected, short passphrase refused, fresh salt each export.
## Written but NEVER compiled or run
core/src/identity.rs, core/src/session.rs (Noise XX via snow) with unit tests; android/ skeleton (Nearby transport, Keystore wrapping, foreground service, permissions).
Snow tamper/replay test expectations are unverified assumptions about library behavior.

## Update: network sim, quotas, fuzz (sim) - 47/47 total pass
50-node random geometric network (real Node crypto + bounded route discovery): every routable message delivered, hop bound respected, no relay ever held plaintext.
Measured (seed 7, 80 msgs, radius 0.25): relay share 100% -> 80/80 routable, avg 3.7 hops; 50% -> 24; 20% -> 11; 0% -> 8 (direct neighbours only). Shows delivery depends on voluntary relays.
Relay policy: off by default (even for SOS), Wi-Fi-only, charging-only, battery floor, emergency exception only if user opted in, daily quota with reset.
Fuzz: 3000 random packets/QR strings never crash decoders; 500 single-bit mutations never deliver to a wrong recipient.
Harness findings: destination needs the ORIGINAL sender key -> real protocol must carry sender identity inside the encrypted payload (todo in Rust core / session layer).
Limits: simulator assumes perfect links and instant forwarding; no loss, mobility, congestion or timing.

## Update: sealed-sender payload (sim) - 54/54 total pass
Sender identity hidden from relays (not present in wire bytes), only recipient can open, payload bound to packet header (pid/dest/expiry/type swaps fail),
tamper/short rejected, impersonation with a stolen card fails (signature check), multi-hop through a blind relay works, 948-byte body limit confirmed.
Closes the 'sender identity inside payload' gap found by the network sim. Not yet ported to Rust.

## Update: DTN simulator (sim/dtn.py) - 59/59 total pass
Mobility, link loss, buffers, expiry, bounded copies. Verified: deterministic, copy budget never exceeded, nothing delivered after expiry,
movement turns a disconnected network from ~6% to ~89% delivery, loss/short expiry/no relays/tiny buffers reduce delivery. Results table: docs/dtn-findings.md.
Limits: random-walk mobility, packet-level (no crypto), idealised contacts. Real-world numbers must come from hardware tests.
Finding: no delivery-ACK purge, so redundant copies waste transmissions (todo).

## Update: voice primitives (sim/voice.py) - 68/68 total pass
Encrypted compact frames (replay window, tamper rejection without desync, wrong call/key rejected), jitter buffer (reorder, dup, late), latency verdicts,
multi-hop link sim (concealed 2.6% / 8.6% / 15% at 1 / 3 / 6 hops under assumed loss), call state machine (no auto-answer, consent+mic, no dial without live link, timeout, busy, reject).
NOT built/tested: audio capture, Opus, echo cancellation, real transport latency. UI prototype has a demo Call button (no audio). Hardware tests HW-3, HW-4 required.

## Update: REAL Rust build (rustc 1.100.1, cargo test) - 22/22 Rust tests pass
Rust core compiled and tested for the first time: packet (4), router (6), identity (4), Noise XX session via snow (2: roundtrip + static-key pinning, tamper + replay rejected), sealed-sender (5), plus
a Rust integration test opening a payload sealed by the Python reference. Python test_interop opens a payload sealed by Rust. Both directions compatible (69/69 Python tests incl. interop).
Android: manifest/Kotlin fixed for known compile issue (Transport.Listener) and unused deps removed, still NEVER BUILT (no Android SDK reachable here). CI workflow added to build the debug APK on GitHub.

## Update: unique IDs, friends, groups, communities
Python 82 tests pass (13 new). Rust 26 tests pass (24 unit + 2 interop). IDs generated by Python, Rust and the UI's JavaScript are identical for the same key.
Verified: ID format/normalisation, 2000 unique IDs, typo detection >99%, ID-card binding, add-by-ID + matching card, pending expiry, QR-in-person path, block, self-add refused,
friend request via sealed sender (note capped, no auto-accept, wrong recipient cannot open), spam limits; groups: signed invites (single-use, expiry, tamper/forgery rejected), roles, ban, last-admin rule,
per-member encrypted fan-out (outsiders and other members cannot read), admin-only channel, 50-member fan-out cap.
UI: ID card, add-friend validation (valid/typo/self/duplicate), create group/community with invite code: smoke-tested in Node. Group chat screens not built.
Not tested: multi-device state agreement, large communities, directory lookup, real delivery over radios.

## Update: radius map, proximity, satellites (sim/geo.py, sim/orbit.py) - 88/88 Python tests (6 new; interop test skipped unless cargo on PATH)
Haversine distance, location coarsening (exact/100m/1km/10km stays within cell), RSSI->distance monotonic and bucketed only, radar view honours consent expiry and never invents direction,
satellite physics (LEO ~3.7 ms, GEO ~238.7 ms bent pipe, GEO horizon footprint ~9040 km, footprint shrinks with higher min elevation), backhaul voice verdicts (LEO good, GEO poor).
UI: radius map, precision selector, gateway/satellite/tower options card smoke-tested in Node. All demo data; no real radios, GPS, towers or satellites involved.
