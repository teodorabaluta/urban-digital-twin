import unittest

from fastapi.testclient import TestClient
from shapely.geometry import Point, shape

from main import app
from seismic.clusters import compute_zones


def records():
    points = (
        (44.4300, 26.1000, "RsIII", "1977", "Sector 1"),
        (44.4300, 26.1002, "RsIII", "1979", "Sector 1"),
        (44.4300, 26.1004, "RsIV", None, "Sector 1"),
        (44.4300, 26.1040, "1. Clasă RsI", "1910", "Sector 2"),
        (44.4302, 26.1041, "RsII", "1930", "Sector 2"),
        (44.4301, 26.1042, "RsI", "1970–1980", "Sector 3"),
        (44.4700, 26.1500, "RsI", "1910", "Sector 1"),
        (44.4100, 26.0800, "RsII", "1980", "Sector 2"),
    )
    return [
        dict(id=index, latitude=lat, longitude=lon, risk_class=risk, year_built=year, sector=sector)
        for index, (lat, lon, risk, year, sector) in enumerate(points, 1)
    ]


class ClusterTests(unittest.TestCase):
    def test_spatial_groups_noise_and_heuristic_ranking(self):
        result = compute_zones(records(), 100, 3)
        self.assertEqual((result["totalBuildings"], result["clusteredBuildings"], result["noiseCount"]), (8, 6, 2))
        first, second = result["zones"]
        self.assertEqual([zone["rank"] for zone in result["zones"]], [1, 2])
        self.assertEqual(set(first["buildingIds"]), {4, 5, 6})
        self.assertEqual(first["score"], 14.5)
        self.assertEqual(second["score"], 6)
        self.assertEqual(first["stats"]["riskCounts"], {"HIGH": 2, "MEDIUM": 1, "LOW": 0, "UNKNOWN": 0, "SAFE": 0})
        self.assertEqual(first["stats"]["averageYearBuilt"], 1920)
        self.assertEqual(first["stats"]["medianYearBuilt"], 1920)
        self.assertEqual(first["stats"]["builtBefore1940"], 2)
        self.assertEqual(first["stats"]["topSectors"], [{"sector": "Sector 2", "count": 2}, {"sector": "Sector 3", "count": 1}])
        self.assertNotIn("apartmentCount", first["stats"])

    def test_radius_change_merges_groups(self):
        result = compute_zones(records(), 400, 3)
        self.assertEqual(len(result["zones"]), 1)
        self.assertEqual(result["zones"][0]["buildingCount"], 6)
        self.assertEqual(result["noiseCount"], 2)

    def test_empty_and_all_noise(self):
        for buildings, noise in (([], 0), (records(), 8)):
            with self.subTest(noise=noise):
                result = compute_zones(buildings, 50, 4)
                self.assertEqual(result["zones"], [])
                self.assertEqual(result["noiseCount"], noise)

    def test_invalid_parameters(self):
        for radius, minimum in ((49, 5), (1001, 5), (100, 1), (100, 51), (100, 2.5), (float("nan"), 5)):
            with self.subTest(radius=radius, minimum=minimum), self.assertRaises(ValueError):
                compute_zones([], radius, minimum)
        with self.assertRaises(ValueError):
            compute_zones([{}] * 20_001, 100, 5)

    def test_invalid_coordinates_are_excluded(self):
        buildings = records()
        invalid = [
            {"latitude": None, "longitude": 26.1},
            {"latitude": 91, "longitude": 26.1},
            {"latitude": 44.4, "longitude": "invalid"},
            {"latitude": 44.4, "longitude": float("inf")},
            {},
        ]
        self.assertEqual(compute_zones(buildings + invalid, 100, 3), compute_zones(buildings, 100, 3))

    def test_valid_geojson_contains_every_member_even_for_collinear_or_identical_points(self):
        buildings = records()
        identical = [dict(buildings[0], id=1), dict(buildings[0], id=2)]
        for source in (buildings, identical):
            for zone in compute_zones(source, 100, 2)["zones"]:
                self.assertEqual(zone["polygon"]["type"], "Polygon")
                polygon = shape(zone["polygon"])
                self.assertTrue(polygon.is_valid)
                self.assertGreater(polygon.area, 0)
                for building in source:
                    if building["id"] in zone["buildingIds"]:
                        self.assertTrue(polygon.contains(Point(building["longitude"], building["latitude"])))

    def test_deterministic_results_and_ties(self):
        buildings = [dict(building, risk_class="RsII", year_built=1980) for building in records()]
        result = compute_zones(buildings, 100, 3)
        self.assertEqual(result, compute_zones(buildings[::-1], 100, 3))
        self.assertEqual([zone["id"] for zone in result["zones"]], [1, 2])
        self.assertEqual([zone["score"] for zone in result["zones"]], [9, 9])

    def test_optional_apartments_only_sum_known_values(self):
        buildings = records()
        buildings[0]["apartments"] = "12"
        buildings[1]["apartments"] = None
        result = compute_zones(buildings, 100, 3)
        self.assertEqual(result["zones"][1]["stats"]["apartmentCount"], 12)
        self.assertNotIn("apartmentCount", result["zones"][0]["stats"])

    def test_stateless_endpoint_and_parameter_validation(self):
        with TestClient(app) as client:
            response = client.post("/seismic/clusters", json={"buildings": records()[:3] + [{"latitude": None}]})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["params"], {"radiusM": 200, "minBuildings": 5})
            self.assertEqual(response.json()["noiseCount"], 3)
            response = client.post("/seismic/clusters", json={"buildings": records(), "radiusM": 100, "minBuildings": 3})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(len(response.json()["zones"]), 2)
            self.assertEqual(client.post("/seismic/clusters", json={"buildings": [], "radiusM": 20}).status_code, 422)
            self.assertEqual(client.post("/simulate/earthquake", json={"buildings": [{"latitude": None}]}).status_code, 422)
