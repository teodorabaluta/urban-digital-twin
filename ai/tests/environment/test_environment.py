import unittest
from unittest.mock import patch

from environment.model import dispersion_delta, emission_factors, simulate_environment
from environment.eea_stations import _column, get_station_data
from traffic.model import Network


class EnvironmentModelTests(unittest.TestCase):
    def test_emission_factors_are_positive_and_include_required_species(self):
        factors = emission_factors(35)
        self.assertTrue({"NOx", "PM2.5", "PM10", "CO", "CO2"}.issubset(factors))
        self.assertTrue(all(value > 0 for value in factors.values()))

    def test_wear_factor_responds_to_speed(self):
        self.assertNotEqual(emission_factors(20)["PM10"], emission_factors(80)["PM10"])
        self.assertGreater(emission_factors(20)["CO2"], emission_factors(50)["CO2"])
        self.assertGreater(emission_factors(100)["CO2"], emission_factors(50)["CO2"])

    def test_dispersion_uses_only_emission_difference_and_wind_direction(self):
        before = [{"id": 1, "coords": [[44.43, 26.10], [44.431, 26.10]],
                   "emissionsGph": {"PM2.5": 3600, "PM10": 7200}}]
        after = [{"id": 1, "coords": [[44.43, 26.10], [44.431, 26.10]],
                  "emissionsGph": {"PM2.5": 1800, "PM10": 3600}}]
        receptors = [{"lat": 44.42, "lon": 26.10, "background": {"PM2.5": 10, "PM10": 20}}]
        result = dispersion_delta(before, after, receptors, {"speedKmh": 10, "directionDeg": 0})
        self.assertTrue(result["available"])
        cell = result["cells"][0]
        self.assertLess(cell["deltaUgM3"]["PM2.5"], 0)
        self.assertLess(cell["afterUgM3"]["PM2.5"], 10)

    def test_calm_wind_disables_dispersion_estimate(self):
        result = dispersion_delta([], [], [], {"speedKmh": 1, "directionDeg": 0})
        self.assertFalse(result["available"])

    def test_station_parser_normalizes_field_names_and_provider_failure_is_empty(self):
        self.assertEqual(_column({"AirQualityStationEoICode": "RO001"}, "AirQualityStationEoICode"), "RO001")
        with patch("environment.eea_stations._get", side_effect=OSError("provider down")):
            result = get_station_data(force=True)
        self.assertEqual(result["features"], [])
        self.assertIn("unavailable", result["mode"])

    def test_traffic_restriction_changes_emissions_and_returns_comparison(self):
        network = Network([{"id": 1, "name": "Test Street", "highway": "primary",
                            "coords": [[44.4268, 26.1025], [44.4268, 26.103]],
                            "oneway": False, "maxspeed": 50}])
        restriction = {"id": "zone", "type": "area", "lat": 44.4268, "lon": 26.1025,
                       "radius_m": 100, "direction": "both"}
        with patch("environment.model.get_network", return_value=network):
            result = simulate_environment(8, [restriction], None, [])
        self.assertNotEqual(result["emissions"]["baselineGph"]["NOx"],
                            result["emissions"]["simulatedGph"]["NOx"])
        self.assertEqual(result["dispersion"]["available"], False)
        self.assertEqual(len(result["roadEmissions"]), 1)

    def test_road_closure_changes_downwind_pm_concentrations(self):
        network = Network([{
            "id": 1, "name": "Test Street", "highway": "primary",
            "coords": [[44.4268, 26.1025], [44.4268, 26.103]],
            "oneway": False, "maxspeed": 50,
        }])
        restriction = {
            "id": "zone", "type": "area", "lat": 44.4268, "lon": 26.1025,
            "radius_m": 100, "direction": "both",
        }
        background = {"PM2.5": 10, "PM10": 20}
        receptors = [
            {"lat": lat, "lon": 26.103, "background": background}
            for lat in [44.42, 44.43]
        ]
        wind = {"speedKmh": 10, "directionDeg": 0}
        with patch("environment.model.get_network", return_value=network):
            result = simulate_environment(8, [restriction], wind, receptors)
            baseline = simulate_environment(8, [], wind, receptors)

        self.assertTrue(result["dispersion"]["available"])
        downwind, upwind = result["dispersion"]["cells"]
        for pollutant, initial in background.items():
            self.assertLess(result["emissions"]["differenceGph"][pollutant], 0)
            self.assertLess(downwind["deltaUgM3"][pollutant], 0)
            self.assertEqual(downwind["beforeUgM3"][pollutant], initial)
            self.assertAlmostEqual(
                downwind["afterUgM3"][pollutant],
                initial + downwind["deltaUgM3"][pollutant],
                places=5,
            )
            self.assertEqual(upwind["deltaUgM3"][pollutant], 0)
            self.assertEqual(baseline["dispersion"]["cells"][0]["deltaUgM3"][pollutant], 0)


if __name__ == "__main__":
    unittest.main()
