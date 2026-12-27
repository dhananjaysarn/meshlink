"""Location helpers: distance, consent-based precision, and radio-proximity estimates. No tracking: only data a user chose to share is ever used."""
import math

R_EARTH_KM = 6371.0
PRECISIONS_M = {"exact": 0, "100m": 100, "1km": 1000, "10km": 10000}


def haversine_km(a, b):
    (la1, lo1), (la2, lo2) = [(math.radians(x), math.radians(y)) for x, y in (a, b)]
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R_EARTH_KM * math.asin(math.sqrt(h))


def coarsen(lat, lon, precision):
    """Snap to the centre of a grid cell so the receiver learns only the chosen precision (never more than the user allowed)."""
    m = PRECISIONS_M[precision]
    if m == 0: return lat, lon
    dlat = m / 111_320.0
    clat = (math.floor(lat / dlat) + 0.5) * dlat
    dlon = m / (111_320.0 * max(0.01, math.cos(math.radians(clat))))
    return clat, (math.floor(lon / dlon) + 0.5) * dlon


def rssi_to_distance_m(rssi_dbm, tx_power_dbm=-59, n=2.5):
    """Log-distance path-loss model. VERY rough: walls, bodies and phone models change RSSI by 10+ dB (distance off by 2-3x). Never show as exact."""
    return 10 ** ((tx_power_dbm - rssi_dbm) / (10 * n))


def bucket(distance_m):
    return "very close (under 5 m)" if distance_m < 5 else "near (5-20 m)" if distance_m < 20 else "in range (20-60 m)" if distance_m < 60 else "far (60 m or more)"


def nearby_view(me, peers, now):
    """What the radar may show: only peers that are connected AND (if a position is shown) have an unexpired grant. No direction is ever invented from RSSI."""
    out = []
    for p in peers:
        item = dict(id=p["id"], route=p["route"], proximity=bucket(rssi_to_distance_m(p["rssi"])) if p.get("rssi") is not None and p["route"] == "direct" else "distance unknown (via relay)")
        if p.get("shared_until", 0) > now and p.get("pos"): item["pos"] = coarsen(*p["pos"], p.get("precision", "1km"))
        out.append(item)
    return out
