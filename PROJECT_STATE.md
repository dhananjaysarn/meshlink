# PROJECT_STATE
Phase 0 done. Phase 1 in progress.
VERIFIED: Python sim 88 tests (crypto, relay, DTN, voice primitives, sealed sender, session, queue, QR, backup, policy, fuzz). RUST core 26 tests pass (rustc 1.100.1): packet, router, identity, IDs, Noise XX, sealed-sender; Rust<->Python interop both directions.
NOT VERIFIED: Android build (never built; CI will), any real radio, voice audio, UI is an HTML prototype.
Next exact task: push repo to GitHub (BUILD.md), get CI green for the android job (fix errors), install APK; then Nearby Connections test HW-1; then port queue/backup/voice frames to Rust; UniFFI bridge.
Docs: docs/dev-review.md (risks + order), docs/voice-calls.md, docs/dtn-findings.md, docs/missing.md.
IDs/friends/groups: docs/ids-friends-groups.md (Python complete; Rust has ID format; UI demo).
Map/towers/satellites: docs/map-towers-satellites.md (what is and is not possible; geo + orbit helpers tested; UI radius map demo).
