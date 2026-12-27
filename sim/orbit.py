"""Satellite/backhaul physics for deciding what MeshLink can promise. A phone cannot talk to arbitrary satellites: a *gateway node* needs a terminal
(e.g. a satellite dish/modem the owner has), then relays mesh traffic. Phones can only use satellites through carrier/OEM-supported features."""
import math

R, C = 6371.0, 299_792.458          # Earth radius km, speed of light km/s


def central_angle(alt_km, min_elev_deg):
    e = math.radians(min_elev_deg)
    return math.acos(R * math.cos(e) / (R + alt_km)) - e


def footprint_radius_km(alt_km, min_elev_deg): return R * central_angle(alt_km, min_elev_deg)


def slant_range_km(alt_km, elev_deg):
    e = math.radians(elev_deg); return math.sqrt((R + alt_km) ** 2 - (R * math.cos(e)) ** 2) - R * math.sin(e)


def bent_pipe_one_way_ms(alt_km, elev_deg=90): return 2 * slant_range_km(alt_km, elev_deg) / C * 1000     # ground -> satellite -> ground, propagation only


ORBITS = {"LEO (~550 km)": 550, "MEO (~8000 km)": 8000, "GEO (35786 km)": 35786}


def backhaul_table(min_elev_deg=25):
    from voice import verdict, one_way_ms
    rows = []
    for name, h in ORBITS.items():
        worst = bent_pipe_one_way_ms(h, min_elev_deg); best = bent_pipe_one_way_ms(h, 90)
        rows.append(dict(orbit=name, footprint_km=round(footprint_radius_km(h, min_elev_deg)), prop_ms_best=round(best, 1), prop_ms_worst=round(worst, 1),
                         voice_via_1_mesh_hop=verdict(one_way_ms(1, 15, 60) + worst)))
    return rows
