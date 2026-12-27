# Store-carry-forward findings (simulation, `sim/dtn.py`)
Setup: 30 phones random-walking in a unit square, contact radius 0.12, 40 messages, 4 copies per message (binary spray-and-wait), expiry 250 ticks, 3 seeds averaged.
Packet-level model only: no crypto, perfect-contact assumption within radius, no battery or radio-setup time, random-walk (not real human movement).

| Scenario | Delivered | Avg latency (ticks) | Transmissions per delivery |
|---|---|---|---|
| static (no movement) | 6% | 0 | 174.4 |
| walking-speed movement | 89% | 63 | 21.7 |
| fast movement | 100% | 20 | 23.3 |
| 50% link loss | 89% | 72 | 23.8 |
| 90% link loss | 66% | 86 | 75.2 |
| nobody relays | 67% | 70 | 1.0 |
| short expiry (30 ticks) | 31% | 10 | 13.2 |
| tiny buffers (2) | 76% | 61 | 15.3 |

What this tells us
- Movement is what makes the network work when phones are spread out: static 6% vs walking-speed 89%. Offline mesh is only as good as the people carrying phones.
- Bounded copies (4) still delivers most messages without flooding; the copy budget was never exceeded and nothing was delivered after expiry (tested).
- If nobody agrees to relay, only 67% get through, and only by the sender meeting the recipient directly. Relays raise delivery and speed, so relay opt-in UX matters.
- Short expiry hurts a lot (31%): choose expiry per message type (SOS long and high priority; chat hours to days).
- Heavy loss costs time and battery (90% loss: 66% delivered, 3x transmissions): need acknowledgements and sensible retry limits.
- Weakness found: after delivery, leftover copies keep trying to reach the destination (no "already delivered" purge). Add a signed delivery-ACK that spreads back and tells carriers to drop copies (todo; saves battery and bandwidth).
- The "static" overhead number is meaningless because almost nothing was delivered.
