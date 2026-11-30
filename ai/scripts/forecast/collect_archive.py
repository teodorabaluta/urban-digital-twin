"""Backfill paired, as-issued CAMS Europe and ECMWF weather forecasts."""

from datetime import datetime, time, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from threading import Lock
from zipfile import ZipFile

from forecast.features import CAMS_KEYS, WEATHER, number, utc_time
from scripts.forecast.collect_forecast_snapshots import GRID_PATH, fetch_grid, snapshot_rows
from scripts.forecast.storage import data_dir, write_rows

CAMS_PRODUCT = "cams-europe-air-quality-forecasts"
ADS_URL = "https://ads.atmosphere.copernicus.eu/api"
WEATHER_URL = "https://single-runs-api.open-meteo.com/v1/forecast"
WEATHER_MODEL = "ecmwf_ifs"
ISSUE_HOUR = 9
LAST_LEAD = ISSUE_HOUR + 48
PM_VARIABLES = {"pm2_5": "particulate_matter_2.5um", "pm10": "particulate_matter_10um"}
PM_ALIASES = {"pm2_5": ("pm2p5", "pm25", "pm2_5", "pm2p5_conc"), "pm10": ("pm10", "pm10_conc")}


def cams_request(day, points, last_day=None):
    lat, lon = zip(*points)
    return {
        "variable": list(PM_VARIABLES.values()), "model": ["ensemble"], "level": ["0"],
        "date": [f"{day}/{last_day or day}"], "type": ["forecast"], "time": ["00:00"],
        "leadtime_hour": [str(hour) for hour in range(ISSUE_HOUR, LAST_LEAD + 1)],
        "data_format": "netcdf_zip",
        "area": [max(lat) + .1, min(lon) - .1, min(lat) - .1, max(lon) + .1],
    }


def cams_rows(archive, run, issue, points):
    from netCDF4 import Dataset, num2date
    from numpy.ma import is_masked

    fields = {alias: key for key, aliases in PM_ALIASES.items() for alias in (*aliases, PM_VARIABLES[key])}
    values = {}
    with ZipFile(archive) as files:
        for member in files.namelist():
            if not member.lower().endswith(".nc"):
                continue
            member_day = re.search(r"(\d{4}-\d{2}-\d{2})\.nc$", member, re.IGNORECASE)
            if member_day and member_day[1] != run.date().isoformat():
                continue
            with Dataset("cams.nc", memory=files.read(member)) as dataset:
                variables = dataset.variables
                times = variables["time"]
                units = getattr(times, "units", "").lower()
                declared_day = re.search(r"\b\d{8}\b", getattr(times, "long_name", ""))
                if declared_day and declared_day[0] != run.strftime("%Y%m%d"):
                    continue
                if " since " in units:
                    valid_times = [utc_time(value.isoformat()) for value in num2date(times[:], times.units)]
                elif units in {"hour", "hours", "h"}:
                    valid_times = [run + timedelta(hours=float(value)) for value in times[:]]
                else:
                    raise ValueError(f"Unsupported CAMS time unit: {units}")
                latitudes = variables["latitude"][:]
                longitudes = ((variables["longitude"][:] + 180) % 360) - 180
                grid = {
                    (int(abs(latitudes - lat).argmin()), int(abs(longitudes - lon).argmin()))
                    for lat, lon in points
                }
                for name, variable in variables.items():
                    field = fields.get(name.lower())
                    if field is None:
                        continue
                    units = variable.units.lower().replace("µ", "u").replace("μ", "u").replace(" ", "")
                    scale = {"ug/m3": 1, "�g/m3": 1, "ugm-3": 1, "ugm**-3": 1, "kg/m3": 1e9,
                             "kgm-3": 1e9, "kgm**-3": 1e9}.get(units)
                    if scale is None:
                        raise ValueError(f"Unsupported CAMS concentration unit: {units}")
                    for lat_index, lon_index in grid:
                        index = {"time": slice(None), "latitude": lat_index, "longitude": lon_index}
                        samples = variable[tuple(index.get(dim, 0) for dim in variable.dimensions)]
                        for timestamp, sample in zip(valid_times, samples, strict=True):
                            if timestamp is None or not issue <= timestamp <= issue + timedelta(hours=48):
                                continue
                            key = (timestamp, float(latitudes[lat_index]), float(longitudes[lon_index]))
                            value = None if is_masked(sample) else number(float(sample))
                            if value is not None:
                                values.setdefault(key, {})[field] = value * scale
    return [
        {"issue_time": issue, "time": stamp, "source": "cams", "lat": lat, "lon": lon, **fields}
        for (stamp, lat, lon), fields in values.items() if all(key in fields for key in PM_VARIABLES)
    ]


def archive_snapshots(first_day, last_day):
    root = data_dir() / "archive-snapshots"
    days = [first_day + timedelta(days=offset) for offset in range((last_day - first_day).days)]
    paths = [(day, root / f"{day}.parquet") for day in days]
    if all(path.exists() for _, path in paths):
        return [path for _, path in paths]
    key = os.getenv("CAMS_ADS_KEY") or os.getenv("CDSAPI_KEY")
    if not key:
        from dotenv import dotenv_values

        key = dotenv_values(GRID_PATH.parents[2] / ".env").get("CAMS_ADS_KEY")
    if not key and not Path.home().joinpath(".cdsapirc").is_file():
        raise SystemExit("CAMS ADS credentials missing. Configure ~/.cdsapirc or CAMS_ADS_KEY and accept the dataset licence.")
    import cdsapi

    points = json.loads(GRID_PATH.read_text(encoding="utf-8"))["points"]
    netcdf_lock = Lock()

    def collect(entry, archive):
        day, path = entry
        if path.exists():
            return
        run = datetime.combine(day, time.min, timezone.utc)
        issue = run.replace(hour=ISSUE_HOUR)
        weather = fetch_grid(WEATHER_URL, points, WEATHER, models=WEATHER_MODEL, run=f"{day}T00:00")
        weather_rows = [
            row for row in snapshot_rows(weather, "weather", WEATHER, issue)
            if issue <= row["time"] <= issue + timedelta(hours=48)
        ]
        with netcdf_lock:
            air_rows = cams_rows(archive, run, issue, points)
        expected = {issue + timedelta(hours=hour) for hour in range(49)}
        if {row["time"] for row in air_rows} != expected or {row["time"] for row in weather_rows} != expected:
            raise ValueError(f"{day}: archived CAMS and weather do not cover the same 49 required hours")
        variables = (*CAMS_KEYS.values(), *WEATHER)
        write_rows(path, [
            {**row, **{key: row.get(key) for key in variables}}
            for row in air_rows + weather_rows
        ])
        print(f"{day}: {len(air_rows)} CAMS rows; {len(weather_rows)} weather rows", flush=True)

    batches = []
    for day, path in paths:
        if path.exists():
            continue
        if not batches or len(batches[-1]) >= 10 or day != batches[-1][-1][0] + timedelta(days=1):
            batches.append([])
        batches[-1].append((day, path))

    def collect_batch(entries):
        first, last = entries[0][0], entries[-1][0]
        with TemporaryDirectory() as tmp:
            archive = Path(tmp) / "cams.zip"
            client = cdsapi.Client(url=ADS_URL, key=key, timeout=60, retry_max=3, quiet=True, progress=False)
            client.retrieve(CAMS_PRODUCT, cams_request(first, points, last), str(archive))
            for entry in entries:
                collect(entry, archive)

    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(collect_batch, batches))
    return [path for _, path in paths]
