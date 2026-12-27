# MeshLink App (v1)
Offline + online chat with a **unique ID** for every user. Runs on **Windows, macOS, Linux and Android (Termux)**. Free, no accounts, no servers required, no dependencies (only Node.js 18+).

## Run it (one command)
- **GUI (easiest, runs in your browser, on your device only):** `sh gui.sh` (Windows: `gui.bat`) or `node src/gui.js`
- **CLI:** `sh start.sh` (Windows: `start.bat`)

- Mac / Linux / Android Termux: `sh start.sh`
- Windows: double-click `start.bat` (or run it in a terminal)
- Anywhere with Node: `node src/cli.js`

First run creates your **unique ID** (like `ML-HYFZ-GAZM-IBR7-4FXN-4KI5-OU`). Share it with friends. Type `/help`.

## Three network modes (`/mode`)
| Mode | Visible to others | Private chats | Public rooms | Relays for others |
|---|---|---|---|---|
| **private** | No (invisible) | Contacts only | No | No |
| **public** | Yes | Anyone who can see you | Yes | Yes |
| **hybrid** (default) | Yes | Contacts + anyone visible | Yes | Yes |

## Offline (no internet)
Put devices on the same Wi-Fi, router, or a phone hotspot. No internet needed. They find each other automatically (UDP broadcast on port 47810) and chat directly (TCP). Allow the app through the firewall if asked.

## Online (internet)
Connect through a relay: `node src/cli.js --relay ws://RELAY_HOST:8787` (or `/relay URL` while running).
Host your own free relay: `sh relay.sh` (or Docker: see `Dockerfile`). Anyone can host one. A relay forwards sealed frames by ID and **cannot read private messages**.
Both can be on at once: LAN when nearby, relay when far away.

## How to chat
1. `/peers` shows who is reachable. 2. `/add ID your note` sends a contact request (queued until they appear, even if they are offline). 3. They `/accept ID`. 4. `/chat ID` then type, or `/msg ID text`. 5. Public: `/join games`, `/room games`, type.
Messages show "delivered" only after the other device confirms.

## Security (honest)
- ID = hash of your public Ed25519 key. Nobody can take your ID. Contact cards are signed.
- Private messages: sealed to the recipient with X25519 + ChaCha20-Poly1305, signed by the sender. Relays and eavesdroppers see ciphertext only (tested).
- Public room posts are signed (forgery rejected) but readable by everyone in the room.
- Identity key is stored in `~/.meshlink/identity.json` (file mode 0600). Protect your device. Back this file up to keep your ID.
- NOT yet independently reviewed. Do not use for life-critical secrecy. No anonymity: relays see timing and IDs.
- IP addresses are only used to find a route. Your ID never changes when your IP does.

## Test
`npm test` (11 tests: crypto, LAN offline chat, requests, modes, relay, store-and-forward).

## Attack resistance (tested: `npm test`, test/attack.test.js)
Relay defences: per-IP connection caps and connection-rate limits, temporary bans, 8-second login deadline (slowloris), idle timeout, frame-size cap, per-client rate limit with strikes (the abusive **ID** is banned, so shared networks are not punished), bounded buffers (stalled readers are cut off), capped room fan-out. Simulated and passed: connection flood, slowloris, 150 fake devices hammering at once, authenticated spam, impersonation, stalled reader, garbage and oversized frames.
Honest limit: a very large distributed attack (thousands of real machines) needs network-level protection too. Put the relay behind a free CDN/proxy (for example Cloudflare, with `TRUST_PROXY=1`) and run more than one relay. No software alone can promise "never down".

## Authentication and authorization (src/auth.js)
- Login = signing a fresh challenge with your private key. No passwords exist to steal.
- Moving to a new device: see "Move your ID to another device" below.
- Room roles: owner, moderator, member, banned. Role changes are signed by an owner, so anyone can verify them without trusting a server.
- Not wired into the GUI/CLI yet: role commands in the screens are the next step.

## Move your ID to another device
Close MeshLink, then run `node src/backup.js save my-id.bak`. Copy the file over and run `node src/backup.js restore my-id.bak`.
Only your ID moves (not contacts or messages). Use one device at a time: two devices online with the same ID disconnect each other on a relay. Do not commit the backup file to Git.
