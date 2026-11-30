from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from zipfile import ZipFile

from environment.eea_stations import _column, parse_station_metadata
from forecast.features import CAMS_KEYS, FIELDS, HOUR, POLLUTANTS, WEATHER, clean_observations, station_lags
from forecast.model import load_model, predict
from scripts.forecast.build_dataset import build_dataset
from scripts.forecast.collect_archive import cams_request, cams_rows
from scripts.forecast.collect_eea_history import month_intervals
from scripts.forecast.collect_forecast_snapshots import snapshot_rows
from scripts.forecast.evaluate import rolling_splits
from scripts.forecast.train import passed_gate, train

ORIGIN = datetime(2025, 1, 1, 12, tzinfo=timezone.utc)
COORDS = {"lat": 44.43, "lon": 26.1}
WEATHER_VALUES = dict(zip(WEATHER, (10, 90, 5, 60, 0, 800, 1000), strict=True))


class ArchiveTests(unittest.TestCase):
    def test_late_eea_results_use_only_published_lags(self):
        older = ORIGIN - 80 * HOUR
        yesterday = ORIGIN - 24 * HOUR
        _, samples, reported, rejected = clean_observations([
            {**observation("PM10", older, 16), "unit": "ug.m-3", "available_at": ORIGIN - HOUR},
            {**observation("PM10", yesterday, 200), "unit": "ug.m-3", "available_at": ORIGIN + HOUR},
        ])
        self.assertFalse(rejected)
        key = ("RO0001A", "PM10")
        self.assertEqual(station_lags(ORIGIN, samples[key], reported[key], ORIGIN), (16, None, None))

    def test_reads_archived_leads_with_units_and_issue_time(self):
        from netCDF4 import Dataset

        run = ORIGIN.replace(hour=0)
        issue = run + 9 * HOUR
        points = [(44.43, 26.1)]
        self.assertEqual(cams_request(run.date(), points)["leadtime_hour"][-1], "57")
        with TemporaryDirectory() as directory:
            source = Path(directory) / "run.nc"
            archive = Path(directory) / "run.zip"
            with Dataset(source, "w") as data:
                for name, values in {"latitude": [44.4], "longitude": [26.1], "time": [8, 9, 10]}.items():
                    data.createDimension(name, len(values))
                    data.createVariable(name, "f8", (name,))[:] = values
                data.variables["time"].units = "hours since 2025-01-01 00:00:00"
                for name, unit, scale in (("pm2p5_conc", "�g/m3", 1), ("pm10_conc", "kg m-3", 1e-9)):
                    field = data.createVariable(name, "f8", ("time", "latitude", "longitude"))
                    field.units = unit
                    field[:, 0, 0] = [10 * scale, 11 * scale, 12 * scale]
            with ZipFile(archive, "w") as zipped:
                zipped.write(source, "ENS_FORECAST_2025-01-01.nc")
                zipped.writestr("ENS_FORECAST_2025-01-02.nc", b"another run")
            rows = cams_rows(archive, run, issue, points)
        self.assertEqual([row["time"] for row in rows], [issue, issue + HOUR])
        self.assertTrue(all(row["issue_time"] == issue for row in rows))
        self.assertEqual(rows[0]["pm2_5"], 11)
        self.assertAlmostEqual(rows[1]["pm10"], 12)


def observation(pollutant, stamp, value):
    return {"id": "RO0001A", "type": "traffic", **COORDS, "pollutant": pollutant,
            "timestamp": stamp, "value": value, "unit": "ug/m3"}


def observations():
    return [observation(pollutant, ORIGIN + lag * HOUR, value)
            for pollutant in POLLUTANTS for lag, value in ((-24, 14), (-6, 16), (-1, 999), (1, 15))]


def grid():
    valid_time = "2025-01-01T15:00"
    cams = [{**COORDS, "utcOffsetSeconds": 7200,
             "hourly": {"time": [valid_time], "pm2_5": [20], "pm10": [30]}}]
    weather = [{**COORDS, "utcOffsetSeconds": 0,
                "hourly": {"time": ["2025-01-01T13:00"], **{key: [value] for key, value in WEATHER_VALUES.items()}}}]
    return cams, weather


class ForecastTests(unittest.TestCase):
    def test_month_intervals_and_snapshot_capture(self):
        self.assertEqual(_column({None: ["extra CSV field"], "Station_Code": "RO0001A"}, "StationCode"), "RO0001A")
        metadata = parse_station_metadata(
            "AirQualityStationEoICode\tLongitude\tLatitude\tSamplingPoint\tAirQualityStationType\n"
            "RO0001A\t26.10\t44.43\tnetwork/sample-1\ttraffic\n"
            "RO0002A\t25.00\t44.43\tnetwork/sample-2\tbackground\n"
        )
        self.assertEqual(set(metadata), {"RO0001A"})
        self.assertEqual(metadata["RO0001A"]["sampling_points"], {"sample-1"})
        missing_locations = "AirQualityStationEoICode\tLongitude\tLatitude\nRO0001A\tnan\tnan\n"
        self.assertEqual(parse_station_metadata(missing_locations), {})
        recovered = parse_station_metadata(missing_locations, {"RO0001A": (44.43, 26.10, "Sample")})
        self.assertEqual(recovered["RO0001A"]["name"], "Sample")
        start = datetime(2024, 1, 27).date()
        end = datetime(2024, 3, 2).date()
        periods = list(month_intervals(start, end))
        self.assertEqual([right.day for _, right in periods], [1, 1, 2])
        source = {"latitude": 44.43, "longitude": 26.1,
                  "hourly": {"time": [ORIGIN.timestamp()], "pm10": [12]}}
        result = list(snapshot_rows([source, source], "cams", ["pm10"], ORIGIN - HOUR))
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["time"], ORIGIN)
        self.assertEqual(result[0]["issue_time"], ORIGIN - HOUR)

    def test_features_align_by_utc_and_do_not_use_unpublished_lags(self):
        snapshots = [
            {"issue_time": ORIGIN, "time": ORIGIN + HOUR, "source": "cams", **COORDS, "pm2_5": 20, "pm10": 30},
            {"issue_time": ORIGIN, "time": ORIGIN + HOUR, "source": "weather", **COORDS, **WEATHER_VALUES},
        ]
        rows, rejected = build_dataset(observations(), snapshots)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["horizon"], 1)
        self.assertEqual(rows[0]["obs_last"], 16)
        self.assertEqual(rows[0]["obs_24h_ago"], 14)
        self.assertAlmostEqual(rows[0]["wind_sin"], 1)
        self.assertEqual(rows[0]["holiday"], 1)
        self.assertIsNone(rows[0]["origin_error"])
        self.assertGreater(rejected["missing_target"], 0)
        _, gaps = build_dataset(observations(), snapshots[:1])
        self.assertEqual(gaps["missing_key_features"], 2)

        issued = ORIGIN + timedelta(minutes=30)
        observed = {**observation("PM2.5", ORIGIN, 13), "available_at": ORIGIN + timedelta(minutes=15)}
        with_origin = [{**row, "issue_time": issued} for row in snapshots]
        with_origin.append({**with_origin[0], "time": ORIGIN})
        rows, _ = build_dataset([*observations(), observed], with_origin)
        self.assertEqual(rows[0]["origin_error"], -7)

    def test_qc_removes_bad_ranges_and_causally_detects_stuck_runs(self):
        rows = [observation("PM10", ORIGIN + i * HOUR, 10) for i in range(7)]
        rows.extend([observation("PM10", ORIGIN - HOUR, -1), observation("PM10", ORIGIN - 2 * HOUR, 2001)])
        _, samples, _, rejected = clean_observations(rows)
        self.assertEqual(rejected["negative_or_implausible"], 2)
        self.assertEqual(rejected["flat_run"], 2)
        self.assertIn(ORIGIN + 4 * HOUR, samples["RO0001A", "PM10"])

    def test_purged_splits_and_gate_both_pollutants(self):
        rows = [{"issue_time": ORIGIN + i * HOUR, "valid_time": ORIGIN + (i + 3) * HOUR,
                 "label_available_at": ORIGIN + (i + 5) * HOUR} for i in range(15)]
        folds = list(rolling_splits(rows))
        self.assertGreaterEqual(len(folds), 2)
        for train_rows, test_rows in folds:
            self.assertLess(max(row["label_available_at"] for row in train_rows),
                            min(row["issue_time"] for row in test_rows))
        holdout = {p: {"model": {"mae": 9}, "cams": {"mae": 10}} for p in POLLUTANTS}
        self.assertTrue(passed_gate(holdout, 0.1))
        holdout["PM10"]["model"]["mae"] = 9.01
        self.assertFalse(passed_gate(holdout, 0.1))

    def test_tiny_training_artifact_loads_and_corrects_both_pollutants(self):
        rows = []
        for day in range(12):
            for pollutant in POLLUTANTS:
                issue = ORIGIN + timedelta(days=day)
                feature_values = dict.fromkeys(FIELDS, 1)
                feature_values.update(horizon=24, pm2_5=20, pm10=30, obs_last=14, obs_24h_ago=13)
                rows.append({**feature_values, "issue_time": issue, "valid_time": issue + 24 * HOUR,
                             "pollutant": pollutant, "observed": feature_values[CAMS_KEYS[pollutant]] - 5})
        with TemporaryDirectory() as directory:
            path = Path(directory)
            self.assertIsNone(load_model(path))
            metadata = train(rows, path, .1)
            self.assertTrue(metadata["passed_gate"])
            artifact = load_model(path)
            self.assertIsNotNone(artifact)
            cams, weather = grid()
            result = predict(cams, weather, observations(), 48, issued_at=ORIGIN, artifact=artifact)
            self.assertEqual(result["source"], "ml")
            self.assertEqual(result["series"][0]["PM2.5"]["p50"], 15)
            self.assertEqual(result["series"][0]["PM10"]["p50"], 25)
            self.assertEqual(result["correction"]["2025-01-01T15:00"]["PM10"]["p50"], -5)

    def test_endpoint_keeps_raw_cams_without_loading_station_history(self):
        from main import ForecastRequest, environment_forecast

        cams, weather = grid()
        cams.append({**cams[0], "lat": 44.49, "hourly": {**cams[0]["hourly"], "pm2_5": [40]}})
        with patch("main.load_model", return_value=None), patch("main.get_station_data") as stations:
            result = environment_forecast(ForecastRequest(cams=cams, weather=weather, hours=48,
                                                          issuedAt=ORIGIN.isoformat()))
        stations.assert_not_called()
        self.assertEqual(result["source"], "cams")
        self.assertEqual(result["fallbackReason"], "no_validated_model")
        self.assertEqual(result["correction"], {})
        self.assertEqual(result["series"][0]["PM2.5"], {"p10": 30, "p50": 30, "p90": 30})
        self.assertEqual([cell["series"][0]["PM2.5"]["p50"] for cell in result["grid"]], [20, 40])
