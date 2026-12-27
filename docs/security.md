# Security & threat model (draft)
Threats: malicious relay, fake identity, interception, replay, spam/DoS, malicious gateway, storage abuse, location tracking, compromised device.
Mitigations now (sim): E2E AEAD, tamper detection, dedupe, expiry, hop limit, relay opt-in.
Planned: Ed25519 signatures, rotating discovery ids, rate limits and per-peer quotas, Keystore-backed keys, Noise handshake, forward secrecy, WASM-sandboxed compute.
Not claimed: anonymity. Relays/gateways can observe timing, sizes and opaque ids. The static-key scheme in the sim has NO forward secrecy.
Compliance: India (DoT/WPC, DPDP, PM-WANI) review required before public gateways, Wi-Fi or radio. No licensed-spectrum transmission.
