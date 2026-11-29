import unittest

from shapely.geometry import Polygon, mapping, shape
from shapely.ops import unary_union

from emergency.routing import intervention_routes
from emergency.vulnerability import classify, combine, hex_grid, vulnerability
from traffic.model import Network


def way(number, points, speed=50, oneway=False):
    return {"id": number, "name": str(number), "coords": points,
            "highway": "primary", "maxspeed": speed, "oneway": oneway}


def facility(number, kind, lat, lon, emergency=True):
    return {"id": number, "type": kind, "lat": lat, "lon": lon, "emergencyDepartment": emergency}


class EmergencyTests(unittest.TestCase):
    def test_routes_use_driving_time_and_keep_origins_and_destinations(self):
        a = [44.43, 26.10]
        slower = [44.43, 26.101]
        faster = [44.432, 26.10]
        network = Network([way(1, [a, slower], 5), way(2, [a, faster], 60)])
        facilities = [
            facility("near", "hospital", *slower),
            facility("fast", "hospital", *faster),
            facility("unconfirmed", "hospital", *a, emergency=False),
            facility("fire", "fireStation", *faster),
        ]
        destination = dict(lat=a[0], lon=a[1])
        routes = intervention_routes(network, facilities, destination, 8, None, None)
        self.assertEqual(routes["hospital"]["facilityId"], "fast")
        self.assertEqual(routes["hospital"]["coordinates"], [a[::-1], faster[::-1]])
        self.assertEqual(routes["fireStation"]["coordinates"], [faster[::-1], a[::-1]])
        selected = intervention_routes(network, facilities, destination, 8, "near", None)
        self.assertEqual(selected["hospital"]["facilityId"], "near")
        self.assertGreater(selected["hospital"]["seconds"], routes["hospital"]["seconds"])

    def test_one_way_partial_edges_and_unavailable_routes(self):
        network = Network([way(1, [[44.43, 26.10], [44.43, 26.11]], oneway=True)])
        facilities = [
            facility("hospital", "hospital", 44.43, 26.102),
            facility("fire", "fireStation", 44.43, 26.102),
        ]
        routes = intervention_routes(network, facilities, {"lat": 44.43, "lon": 26.106}, 8, None, None)
        self.assertEqual(routes["hospital"]["status"], "inaccessible")
        self.assertEqual(routes["fireStation"]["coordinates"], [[26.102, 44.43], [26.106, 44.43]])
        missing = intervention_routes(network, facilities, {"lat": 44.45, "lon": 26.106}, 8, None, None)
        self.assertEqual(missing["status"], "missing")
        off_network = [facility("fire", "fireStation", 44.45, 26.106)]
        routes = intervention_routes(network, off_network, {"lat": 44.43, "lon": 26.106}, 8, None, None)
        self.assertEqual(routes["fireStation"]["status"], "missing")

    def test_classification_boundaries_and_missing_combined_data(self):
        thresholds = (5, 10, 15)
        for seconds, category in [(0, "good"), (300, "good"), (301, "moderate"),
                                  (600, "moderate"), (601, "high"), (900, "high"), (901, "veryHigh")]:
            self.assertEqual(classify({"status": "available", "seconds": seconds}, thresholds), category)
        good = {"status": "available", "seconds": 100}
        high = {"status": "available", "seconds": 800}
        self.assertEqual(combine(good, high, thresholds), "high")
        self.assertEqual(combine(good, {"status": "inaccessible"}, thresholds), "inaccessible")
        self.assertEqual(combine({"status": "missing"}, {"status": "inaccessible"}, thresholds), "missing")

    def test_grid_covers_boundary_and_excludes_holes(self):
        border = Polygon([(0, 0), (1200, 0), (1200, 1200), (0, 1200)],
                         holes=[[(100, 100), (200, 100), (200, 200), (100, 200)]])
        cells = list(hex_grid(border, 500))
        self.assertGreater(len(cells), 2)
        area = unary_union([cell for _, cell in cells])
        self.assertLess(area.symmetric_difference(border).area, 1e-5)
        self.assertEqual(len({key for key, _ in cells}), len(cells))

    def test_vulnerability_routes_only_where_a_road_crosses_the_cell(self):
        network = Network([way(1, [[44.43, 26.10], [44.43, 26.11]])])
        boundary = Polygon([(26.099, 44.428), (26.112, 44.428), (26.112, 44.444), (26.099, 44.444)])
        facilities = [
            facility("hospital", "hospital", 44.43, 26.11),
            facility("fire", "fireStation", 44.43, 26.10),
        ]
        result = vulnerability(network, facilities, mapping(boundary), 8, 500, (5, 10, 15))
        self.assertGreater(result["counts"]["combined"]["good"], 0)
        self.assertGreater(result["counts"]["combined"]["missing"], 0)
        corridor = result["corridors"]["combined"]["features"][0]
        self.assertEqual(corridor["geometry"]["type"], "LineString")
        self.assertEqual(corridor["properties"]["cells"], result["counts"]["combined"]["good"])
        self.assertEqual(corridor["properties"]["routedCells"], corridor["properties"]["cells"])
        self.assertTrue(all(boundary.buffer(1e-10).covers(shape(feature["geometry"]))
                            for feature in result["grid"]["features"]))


if __name__ == "__main__":
    unittest.main()
