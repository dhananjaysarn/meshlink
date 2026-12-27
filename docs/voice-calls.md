# Voice calls over MeshLink: what is realistic
Verdict: possible on a DIRECT link or a short path (about 3 hops or fewer) with live connectivity. Not possible through store-carry-forward. Offer voice NOTES for everything else.

## Numbers (sim/voice.py, tested)
- Codec stand-in: Opus about 16 kbps = 40 bytes per 20 ms frame. Compact encrypted frame adds 25 bytes (type, call id, seq, 16-byte tag) = 26 kbps on the wire. Reusing the full 40-byte MLP/1 header would be 42 kbps.
- Latency budget (ITU-T G.114 guidance: 150 ms one-way good, 400 ms limit): one-way = hops x per-hop delay + jitter buffer + codec. With 15 ms per hop and a 60 ms jitter buffer: 1 hop about 115 ms (good), 4 hops about 160 ms (acceptable).
- Simulated link (2% loss per hop, 15 ms +/- 8 ms per hop): frames concealed 2.6% at 1 hop, 8.6% at 3 hops, 15% at 6 hops. Real radios will be worse (retransmits, scheduling, power saving). MEASURE ON PHONES (HW-3).
- Voice NOTE alternative: 10 s at 16 kbps = 20 KB = about 22 sealed packets of 948 bytes; works through store-carry-forward like a file.

## Design
- New types: VOICE (10, compact frame, direct or short path only) and CALL_SIGNAL (11, ring/accept/reject/busy/end, sent as sealed or session message).
- Keys: per-call key = HMAC(session secret, "mlp1-voice" || call_id); sequence number is the nonce; 64-frame replay window; tampered frames rejected without desyncing.
- Call rules (tested state machine): never auto-answer; user consent and microphone permission required; no dialing when no live connection (no "stored" calls); 30 s ring timeout; busy/reject/hang-up.
- UI: show quality BEFORE calling (direct = good, relayed = may be choppy, none = unavailable). Never say a call reached emergency services.

## Android work still to do (untested)
Opus via libopus (JNI), AudioRecord/AudioTrack or Oboe, echo cancellation and noise suppression (platform effects or WebRTC audio processing module alone),
audio focus + Bluetooth headset routing, foreground service type "microphone" (Android 14 needs FOREGROUND_SERVICE_MICROPHONE), wake lock, jitter buffer + packet-loss concealment,
transport for audio: Nearby Connections STREAM payloads vs direct Wi-Fi sockets (measure latency of each), adaptive bitrate (8-24 kbps), call quality indicator, battery measurements.
Hardware tests: HW-3 call over one direct link; HW-4 call over one relay phone; record loss/latency/battery per minute.
