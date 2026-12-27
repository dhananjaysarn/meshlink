# MeshLink
Decentralized, offline-capable, end-to-end encrypted messaging with multi-hop relay. Smallest real network first; every claim backed by a test.

```
meshlink/
├── PROJECT_STATE.md  TASKS.md  DECISIONS.md  TEST_REPORT.md   <- read these first
├── docs/    architecture · protocol · security · roadmap · missing · dev-review · ids-friends-groups · map-towers-satellites · voice-calls · dtn-findings · credit-saver
├── proto/   message bodies (protobuf)
├── core/    Rust: packet, router, identity, Noise session, sealed-sender (26 tests pass)
├── sim/     Python reference: crypto, relay, retry/ACK, files, location 
├── ui/      clickable UI prototype (simulation, no real radios)
├── tools/   context.py (credit saver)
└── android/ Phase 1 app (not started)
```
Commands: `make test` · `make context`
