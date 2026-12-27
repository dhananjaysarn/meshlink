# Radius map, towers, satellites: what is possible
## What you asked for vs what is physically/legally possible
| Idea | Reality |
|---|---|
| See other users' phones through cell towers | Not possible for an app. Your phone can read its OWN serving/neighbour towers (needs location permission). Knowing where OTHER people are needs the carrier's network data, which is restricted by law and privacy rules. MeshLink will not do this. |
| Connect all phones through satellites | A normal phone cannot open a link to an arbitrary satellite. Phone-to-satellite messaging exists only through carrier/phone-maker features (mostly SOS/text) that apps like MeshLink mostly cannot use. |
| Use satellites as backhaul | Yes, through a GATEWAY node: a person or community that owns a satellite terminal (dish/modem) plugs it into a phone/router running MeshLink. Nearby phones reach it over the mesh. Needs the owner's satellite service plan and their provider's terms. |
| "Spaceships" / ISS | Amateur-radio digipeaters exist but need licensed operators and radios; not a consumer-app feature. Never transmit on licensed spectrum without approval (see docs/compliance-india.md). |
| Know where each user is | Only if the user chooses to share: per person, time-limited, revocable, coarsened to a precision they pick (Off / 10 km / 1 km / 100 m / exact). No central tracking, no public location. |
| Unique ID for each user | Done: ML-... ID from the user's key (docs/ids-friends-groups.md). The ID is not a location and not broadcast in discovery. |
## Radius map (built in the UI prototype, helpers tested in sim/geo.py)
- Rings = how close, from radio signal strength, shown in buckets (very close / near / in range). Signal strength gives no direction and is noisy (walls and bodies move distance estimates by 2-3x), so dots never claim a position or compass bearing.
- Phones reached through a relay show "distance unknown".
- A real map with positions needs consenting users, GPS, and OFFLINE map tiles (e.g. OpenStreetMap packs bundled/downloaded earlier); the web prototype cannot load map tiles.
## Satellite backhaul numbers (sim/orbit.py, physics tested)
Space-delay only (ground > satellite > ground, excludes processing): low orbit ~550 km about 3.7 to 7.5 ms, footprint radius about 940 km at 25 degrees minimum elevation; medium orbit 8000 km about 53 to 70 ms;
geostationary about 239 to 261 ms. Voice through 1 mesh hop: good (low orbit), acceptable (medium), poor (geostationary). Messages work on all of them.
## Gateway design (not built)
Gateway node role announces itself (signed), exposes limits (data cap, allowed message types), forwards sealed packets to a rendezvous/relay across the internet or satellite link, and can be disabled instantly. Needs: gateway discovery, abuse limits, legal review before public service, security review of what a gateway can observe (timing, sizes, destination IDs).
## Next steps
Offline map tiles + consenting-friend positions on a real map (Android), Android cell/Wi-Fi info for the user's OWN coarse position, gateway protocol messages, optional satellite-terminal integration guide, legal review for gateways.
