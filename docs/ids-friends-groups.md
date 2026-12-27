# Unique IDs, friends, groups, communities
## The ID (built, tested in Python, Rust and JS with identical results)
- Created automatically at account creation, on the phone. No server, no registry, no phone number or email.
- ID = SHA-256("mlp1-id" + public signing key), first 100 bits, base32, plus a 10-bit typo check. Looks like `ML-BLOZ-RB3K-NGP5-MLGF-A5OM-65`.
- Unique because it comes from your key (2000 random accounts: no collision; 100 bits makes accidental or brute-force collision unrealistic).
- Cannot be claimed by someone else: they would need a key that hashes to your ID. A card whose key does not match the ID is rejected.
- Typos are caught (over 99% of single-character mistakes). Accepts lower case, spaces or dashes.
- Group `MG-...` and community `MC-...` IDs are random 100-bit values with the same format and checksum.
- Display names are NOT unique; the UI should always show the short suffix (like "...A5OM") next to a name.
## Important limits (be honest in the product)
- An ID is not secret and not a password. It does not prove who someone is. To message someone you also need their contact card (public keys): scan their QR, or meet in range, or (later) an optional directory. The app checks card matches ID.
- Typing an ID alone cannot reach a person across the mesh; there is no global directory by design. Request waits until the card arrives.
- Keep the ID out of Bluetooth/Wi-Fi discovery broadcasts (those use rotating IDs). Sharing the permanent ID is the user's choice, otherwise people could be tracked.
- Losing the phone = losing the identity unless an encrypted backup exists. A new account gets a new ID.
## Friend flow (sim/ids.py, tested)
Add by ID (checksum validated, no self-add, blocked IDs refused) -> pending 7 days -> card must match the pending ID (or be scanned in person) -> friend request is a sealed-sender message (type 12 FRIEND_REQ) with a note up to 140 characters -> receiver sees sender ID and note, nothing is auto-accepted -> accept / decline / block.
Spam controls: max 5 requests per sender per hour, one pending request per sender, inbox cap 20, blocked senders dropped, setting "Who can send me friend requests" (Anyone with my ID / Friends of friends / Nobody, QR only). The setting is UI only so far.
## Groups and communities (sim/groups.py, tested)
- Roles admin / mod / member. Join only with a signed invite (single use or limited uses, expiry); forged, tampered, expired, used-up, banned, full are rejected. Mods can invite and remove members but not admins; last admin cannot leave without promoting someone.
- Communities add channels, including admin-only "announcements".
- Messages are encrypted once per member (sealed sender), so only members can read, and each copy is readable only by its recipient. Cap: 50 members.
## Data sharing in groups
Files use the file-chunk format (resumable, SHA-256 verified) sent per member; big groups need sender keys (not built).
## Not built yet
Multi-device group state sync (signed operations or CRDT so admins on different phones agree), sender keys for large communities, optional directory/lookup service for ID -> card, group key rotation on removal, group chat screens in the app, Rust ports of friend/group logic (Rust has the ID format only), QR scanning, enforcing the "who can add me" setting.
