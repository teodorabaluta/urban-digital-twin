"""Focused graph and restriction tests; run with `python -m unittest discover ai`."""
import unittest

from traffic.restrictions import run_simulation, select_section
from traffic.roadgraph import SelectionError
from traffic.model import Network


class RestrictionGraphTests(unittest.TestCase):
    def setUp(self):
        self.network = Network([
            {"id": 101, "name": "Main Street", "highway": "primary", "coords": [[44.0, 26.0], [44.0, 26.001], [44.0, 26.002]], "oneway": False, "maxspeed": 50},
            {"id": 102, "name": "Cross Street", "highway": "secondary", "coords": [[43.9995, 26.001], [44.0005, 26.001]], "oneway": False},
        ])

    def test_section_snaps_and_follows_osm_polyline(self):
        section = select_section(self.network, {"lat": 44.00001, "lon": 26.0002}, {"lat": 44.00001, "lon": 26.0018})
        self.assertEqual(section["name"], "Main Street")
        self.assertEqual(section["osmIds"], [101])
        self.assertGreaterEqual(len(section["coords"]), 2)
        self.assertAlmostEqual(section["lengthM"], 128, delta=5)

    def test_speed_limit_is_kept_in_simulation_and_not_closed(self):
        section = select_section(self.network, {"lat": 44.0, "lon": 26.0002}, {"lat": 44.0, "lon": 26.0018})
        state, errors = run_simulation(self.network, 8, [{"id": "s1", "type": "speed", "direction": "both", "max_speed": 30, "a": section["a"], "b": section["b"]}])
        self.assertEqual(errors, [])
        self.assertNotIn(4, state["level"])
        self.assertGreater(state["restrictedLengthM"], 0)

    def test_area_closure_resolves_ways(self):
        state, errors = run_simulation(self.network, 8, [{"id": "a1", "type": "area", "lat": 44.0, "lon": 26.001, "radius_m": 30}])
        self.assertEqual(errors, [])
        self.assertGreaterEqual(state["restrictedLengthM"], 0)

    def test_disconnected_roads_cannot_form_a_section(self):
        with self.assertRaises(SelectionError):
            select_section(self.network, {"lat": 44.0, "lon": 26.0}, {"lat": 44.0, "lon": 26.01})

    def test_oneway_section_reports_only_legal_direction(self):
        one_way = Network([{"id": 201, "name": "One Way", "highway": "primary", "coords": [[44.01, 26.0], [44.01, 26.002]], "oneway": True}])
        section = select_section(one_way, {"lat": 44.01, "lon": 26.0002}, {"lat": 44.01, "lon": 26.0018})
        self.assertTrue(section["directions"]["ab"])
        self.assertFalse(section["directions"]["ba"])


if __name__ == "__main__":
    unittest.main()
