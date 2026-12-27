# Security review plan (to run before any public release)
1. Scope: protocol MLP/1, handshake/session (Noise), identity/QR add-contact, storage (SQLCipher + Keystore), routing/DoS, relay/gateway trust, permissions.
2. Before hiring a reviewer: Rust core compiles, `cargo test` + sim tests green, Noise via audited lib (no custom crypto), threat model in docs/security.md up to date, dependency list pinned.
3. Self-checks: `cargo audit`, `cargo deny`, Android lint, dependency scan; fuzz packet decoder and QR decoder; check logs never contain plaintext/keys.
4. Independent review: external cryptography/protocol review + mobile app pentest (Keystore use, exported components, backups disabled, intent handling).
5. Real-device tests: HW-1, HW-2, malicious-relay test (B modifies/drops/replays), battery and data quota enforcement.
6. Output: written report, fixes, retest, public SECURITY.md with contact and disclosure policy.
