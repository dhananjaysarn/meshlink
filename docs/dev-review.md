# Developer's gap review (as the engineer who has to ship this)
## Incomplete today (honest)
1. Nothing has run on a phone. Rust core never compiled; sealed-sender, session, voice not ported to Rust; Android skeleton never built. The UI is an HTML prototype, not the native app.
2. No real transport: Nearby Connections is untested; no BLE or Wi-Fi Direct fallback; no capability detection beyond a stub.
3. No persistence wiring: SQLCipher/Room, Keystore-wrapped DB key, crash-safe queue exist only in Python sim.
4. Protocol gaps: version negotiation tests, ROUTE_DISCOVERY/REPLY wire messages, delivery-ACK that purges leftover copies, congestion control, priority queues (SOS first).
5. Crypto gaps: Noise port, key rotation, lost-phone recovery, revoking a device, multi-device, group keys (sender keys), safety-number enforcement, spam control for sealed-sender (accept only from contacts or rate-limit).
## Risks that can sink the project (check early)
- Google Play Services dependency: Nearby Connections is missing on some devices (e.g. no-GMS phones). Need a fallback transport.
- OEM battery killers (Xiaomi, Oppo, Vivo, Samsung, etc.) stop background services: relay will be unreliable unless users whitelist the app. Test per brand; design UX that is honest about it.
- iOS: no Nearby Connections; MultipeerConnectivity is Apple-only, background limits are strict. Android-iOS interop needs a common BLE/Wi-Fi layer: schedule a research spike before promising it.
- Radio reality: BLE throughput/latency vary a lot; Wi-Fi Direct group limits; connection setup can take seconds. Measure, do not assume.
- Cold start: a mesh with few relays delivers little (sim: 89% with movement, 67% without relays). Product needs a story for the first 1000 users (gateways, community deployments).
- Abuse: spam, harassment, illegal content in an E2E network with no server. Needs block/report/mute, per-peer rate limits, trust scores.
- Store policies: foreground service types, nearby/location declarations, background restrictions.
## Product gaps
Images/media and thumbnails, voice notes, push-to-talk, message ordering/threads, read receipts (privacy choice), notifications, search, backup/restore UI, QR scanner (camera), multi-language review, onboarding for non-technical users, accessibility audit on device, battery dashboard, relay privacy explanations.
## Engineering hygiene
CI for Rust + Android + sim, cargo audit/deny, dependency pinning, fuzzing in CI, reproducible builds, crash reporting that cannot leak content, protocol compatibility tests, test-device matrix (3+ brands, Android 10-15), hardware test log in TEST_REPORT.md.
## Suggested order
1) cargo test green + Android builds + HW-1 (two phones). 2) HW-2 relay. 3) persistence + Keystore + SQLCipher. 4) delivery ACK purge + priorities. 5) voice notes. 6) live voice (HW-3, HW-4). 7) groups. 8) iOS spike. 9) review (security, legal).
