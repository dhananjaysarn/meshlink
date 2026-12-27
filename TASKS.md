# TASKS
- [x] M0 Structure, protocol draft, threat model, reference simulator
- [x] M1 Rust core compiles; `cargo test` green (22 tests, incl. Noise + sealed-sender + Python interop)
- [x] M1.5 (sim) signed identities, rotating IDs, bounded routing, reliability
- [x] M1.6 (sim) forward-secret session, encrypted crash-safe queue
- [x] M1.7 (sim) QR payload, encrypted backup; docs for security review, legal brief, a11y audit
- [~] M2 Crypto in core: identity, Noise XX, sealed-sender DONE+tested; voice frames, backup, QR, queue still Python only: X25519 + HKDF + ChaCha20-Poly1305 (match sim/), Ed25519 signing
- [~] M3 Android skeleton (CI builds APK; never built yet, see BUILD.md): identity (Keystore), Nearby Connections transport, Room+SQLCipher
- [ ] M4 ACCEPTANCE (HW): 2 phones exchange encrypted msg, airplane mode + Bluetooth/Wi-Fi only
- [ ] M5 Relay mode; ACCEPTANCE (HW): A→B→C, B cannot read
- [ ] M6 Files (chunks+SHA-256), location sharing, SOS
- [ ] M7+ MLRX, gateways, other platforms (see docs/roadmap.md)

- [x] M2.5 (sim) unique IDs, friend requests, groups/communities; Rust ID format
