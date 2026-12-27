import unittest
import geo, orbit

MUMBAI, PUNE = (19.0760, 72.8777), (18.5204, 73.8567)


class Geo(unittest.TestCase):
    def test_distance(self):
        self.assertAlmostEqual(geo.haversine_km(MUMBAI, PUNE), 120, delta=5); self.assertEqual(geo.haversine_km(MUMBAI, MUMBAI), 0)

    def test_coarsen_limits_what_is_revealed(self):
        lat, lon = 19.07612, 72.87771
        self.assertEqual(geo.coarsen(lat, lon, "exact"), (lat, lon))
        for p, m in (("100m", 100), ("1km", 1000), ("10km", 10000)):
            c = geo.coarsen(lat, lon, p); self.assertLessEqual(geo.haversine_km((lat, lon), c) * 1000, m * 0.8)   # within half a cell diagonal
            self.assertEqual(c, geo.coarsen(lat + 0.00001, lon + 0.00001, p))                                   # nearby points collapse to same cell
        self.assertNotEqual(geo.coarsen(lat, lon, "1km"), (lat, lon))

    def test_rssi_is_monotonic_and_bucketed_not_exact(self):
        d = [geo.rssi_to_distance_m(r) for r in (-45, -60, -75, -90)]; self.assertEqual(d, sorted(d))
        self.assertEqual(geo.bucket(2), "very close (under 5 m)"); self.assertEqual(geo.bucket(100), "far (60 m or more)")

    def test_radar_respects_consent_and_does_not_invent_direction(self):
        peers = [dict(id="A", route="direct", rssi=-50, shared_until=100, pos=(19.07612, 72.87771), precision="1km"),
                 dict(id="B", route="relay", rssi=None), dict(id="C", route="direct", rssi=-70, shared_until=50, pos=(1.0, 1.0))]
        v = {x["id"]: x for x in geo.nearby_view(None, peers, now=60)}
        self.assertIn("pos", v["A"]); self.assertNotEqual(v["A"]["pos"], (19.07612, 72.87771))      # coarsened
        self.assertNotIn("pos", v["C"])                                                           # grant expired
        self.assertEqual(v["B"]["proximity"], "distance unknown (via relay)"); self.assertNotIn("angle", v["A"])


class Orbit(unittest.TestCase):
    def test_physics(self):
        self.assertAlmostEqual(orbit.bent_pipe_one_way_ms(550), 3.67, delta=0.05)               # 2 x 550 km / c
        self.assertAlmostEqual(orbit.bent_pipe_one_way_ms(35786), 238.7, delta=0.5)             # GEO bent pipe
        self.assertAlmostEqual(orbit.footprint_radius_km(35786, 0), 9040, delta=60)            # GEO at horizon
        self.assertLess(orbit.footprint_radius_km(550, 25), orbit.footprint_radius_km(550, 10))  # higher min elevation, smaller footprint
        self.assertLess(orbit.footprint_radius_km(550, 25), orbit.footprint_radius_km(8000, 25))
        self.assertGreater(orbit.slant_range_km(550, 25), orbit.slant_range_km(550, 90))

    def test_backhaul_verdicts(self):
        rows = {r["orbit"]: r for r in orbit.backhaul_table()}
        self.assertEqual(rows["LEO (~550 km)"]["voice_via_1_mesh_hop"], "good")
        self.assertIn(rows["GEO (35786 km)"]["voice_via_1_mesh_hop"], ("poor", "unusable"))     # GEO is bad for live voice, fine for messages


if __name__ == "__main__":
    unittest.main()
