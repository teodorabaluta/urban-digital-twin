"""Append current, as-issued CAMS and weather snapshots with UTC timestamps."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from forecast.features import CAMS_KEYS, WEATHER, utc_time
from scripts.forecast.storage import data_dir, write_rows

GRID_PATH = Path(__file__).resolve().parents[3] / "backend" / "services" / "environmentGrid.json"
AIR_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
WEATHER_URL = "https://api.open-meteo.com/v1/forecast"


def fetch_grid(url, points, variables, **options):
    query = urlencode({
        "latitude": ",".join(str(lat) for lat, _ in points),
        "longitude": ",".join(str(lon) for _, lon in points),
        "hourly": ",".join(variables),
        "timezone": "GMT", "timeformat": "unixtime", "forecast_days": 3,
        **options,
    })
    with urlopen(f"{url}?{query}", timeout=40) as response:
        return json.load(response)


def snapshot_rows(locations, source, variables, issued):
    seen = set()
    for location in locations if isinstance(locations, list) else [locations]:
        lat, lon = location["latitude"], location["longitude"]
        if (lat, lon) in seen:
            continue
        seen.add((lat, lon))
        hourly = location["hourly"]
        for index, time in enumerate(hourly["time"]):
            yield {"issue_time": issued, "time": utc_time(time), "source": source, "lat": lat, "lon": lon,
                   **{key: hourly[key][index] for key in variables}}


def main():
    argparse.ArgumentParser(description=__doc__).parse_args()
    points = json.loads(GRID_PATH.read_text(encoding="utf-8"))["points"]
    issued = datetime.now(timezone.utc)
    with ThreadPoolExecutor(max_workers=2) as pool:
        air = pool.submit(fetch_grid, AIR_URL, points, tuple(CAMS_KEYS.values()), domains="cams_europe")
        weather = pool.submit(fetch_grid, WEATHER_URL, points, WEATHER)
        cams_rows = list(snapshot_rows(air.result(), "cams", CAMS_KEYS.values(), issued))
        weather_rows = list(snapshot_rows(weather.result(), "weather", WEATHER, issued))
    if not cams_rows or not weather_rows:
        raise SystemExit("Both Open-Meteo feeds must contain hourly rows")
    name = issued.strftime("%Y%m%dT%H%M%S%fZ") + ".parquet"
    # A single file is the atomic unit: training cannot see a half-written pair.
    rows = [{"issue_time": row["issue_time"], "time": row["time"], "source": row["source"],
             "lat": row["lat"], "lon": row["lon"], **{key: row.get(key) for key in (*CAMS_KEYS.values(), *WEATHER)}}
            for row in cams_rows + weather_rows]
    write_rows(data_dir() / "snapshots" / name, rows)
    print(f"{name}: {len(cams_rows)} CAMS rows; {len(weather_rows)} weather rows")


if __name__ == "__main__":
    main()
