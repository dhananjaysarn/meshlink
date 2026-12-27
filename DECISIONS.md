# DECISIONS
1. Simple layout: one folder per concern, no empty placeholder trees. Add folders only when code lands.
2. Rust core (std-only first) shared by Android (JNI/UniFFI later) and desktop.
3. Android first transport: Google Nearby Connections (P2P_CLUSTER); BLE/Wi-Fi Direct behind a Transport trait later.
4. Routing: bounded route discovery + cached next-hop; never default flooding.
5. Crypto: X25519 + HKDF-SHA256 + ChaCha20-Poly1305 now; Noise (e.g. XX/IK) + Ed25519 once core crypto lands. No custom algorithms.
6. Serialization: fixed binary header (MLP/1) + protobuf for payload bodies. Bundle Protocol v7 (RFC 9171) evaluated later for interop; not adopted yet.
7. No blockchain/crypto-currency. Backend optional.
