# What is built vs what is missing
## Tested in simulation (68 tests, Python)
E2E AEAD, relay without plaintext access, dedupe, expiry, hop limit, retry/backoff, ACK status, rate limit, file resume + SHA-256, location grant/revoke,
SOS priority, signed identity cards, rotating IDs, bounded routing, reliability, forward-secret session, encrypted crash-safe queue, QR add-contact payload, encrypted backup, 50-node topology sim, relay quota policy, decoder fuzzing, sealed-sender payload, DTN mobility/loss/buffer/expiry sim, voice frames/jitter/call state machine. See docs/dev-review.md for the full engineer's gap list.
## Compiled and tested in Rust (22 tests)
Identity, Noise XX session, sealed-sender (interoperates with Python), packet, router.
## Written but never built
Android: Nearby transport, Keystore wrapping, foreground service, permissions (CI builds it; see BUILD.md). Not yet in Rust: queue, backup, QR, voice frames.
## Identity and social (new)
Built: unique IDs, friend requests, groups, communities (sim). Missing: group state sync across devices, sender keys, directory lookup, Rust ports, app screens, enforce who-can-add setting. See docs/ids-friends-groups.md.
## Map / towers / satellites (new)
Built: radius-map UI demo, consent-based coarse location helpers, orbit physics. Missing: real map with offline tiles, GPS/consent sharing in Android, gateway discovery + protocol, satellite-terminal integration guide, legal review. Towers cannot find other users (by design and law). See docs/map-towers-satellites.md.
## Needs your machine/devices
cargo test + fix; Android Studio sync/build; camera QR scanning (ML Kit); UniFFI bridge; SQLCipher wiring; HW-1 and HW-2 on real phones;
real Bluetooth/Wi-Fi behaviour, battery and background limits across brands.
## Needs people
External security review (docs/security-review-plan.md), lawyer (docs/legal-review-brief.md), native Hindi/Marathi reviewers + TalkBack audit (docs/accessibility-audit.md), license decision.
## Still to build later
Port sealed.py to Rust, delivery-ACK that purges leftover copies, realistic mobility traces, group sender keys, quota enforcement in Android service, gateways, MLRX storage/compute (WASM), desktop/iOS.
