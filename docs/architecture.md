# Architecture
Layers (top to bottom): UI, Messaging, Router, Packet/Crypto, Transport.
- **Transport** (trait): Nearby Connections first; BLE, Wi-Fi Direct, LAN, Internet later. Capability-detect, fall back gracefully.
- **Router**: dedupe, hop limit, expiry, per-peer quotas, route cache, store-carry-forward queue.
- **Crypto**: end-to-end between source and destination only. Relays see routing metadata, never plaintext.
- **Storage**: encrypted local DB (SQLCipher), outbound queue, seen-packet cache.
Node roles: End, Relay, Storage, Gateway, Compute, Infrastructure - each with its own user permission.
Backend: optional (sync/backup/gateway discovery). Offline messaging never depends on it.
Honest limits: no route = no delivery; background relay is not guaranteed on Android/iOS; no cellular amplification.
