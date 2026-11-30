"""UTC alignment and identical station features for training and serving."""

from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from functools import lru_cache
import math
from zoneinfo import ZoneInfo

UTC = timezone.utc
HOUR = timedelta(hours=1)
HORIZONS = range(1, 49)
# EEA hourly observations are generally published a few hours after measurement.
OBSERVATION_DELAY = 5 * HOUR
OBSERVATION_LOOKBACK = 7 * 24 * HOUR
STUCK_HOURS = 6
POLLUTANTS = ("PM2.5", "PM10")
CAMS_KEYS = dict(zip(POLLUTANTS, ("pm2_5", "pm10"), strict=True))
WEATHER = ("wind_speed_10m", "wind_direction_10m", "temperature_2m",
           "relative_humidity_2m", "precipitation", "boundary_layer_height", "surface_pressure")
FIELDS = ("horizon", "pm2_5", "pm10", "origin_error", "wind_speed", "wind_sin", "wind_cos",
          "temperature", "humidity", "precipitation", "boundary_layer_height", "surface_pressure",
          "hour", "weekday", "month", "holiday", "heating_season", "obs_last", "obs_mean_24h",
          "obs_24h_ago", "station_background", "station_traffic", "station_industrial")


@lru_cache(maxsize=1)
def bucharest():
    return ZoneInfo("Europe/Bucharest")


def utc_time(value, offset=None):
    try:
        if isinstance(value, (float, int)):
            return datetime.fromtimestamp(value, UTC)
        stamp = value if isinstance(value, datetime) else datetime.fromisoformat(value) if isinstance(value, str) else None
        if stamp is None:
            return None
        if stamp.tzinfo is None:
            zone = timezone(timedelta(seconds=offset)) if offset is not None else UTC
            stamp = stamp.replace(tzinfo=zone)
        return stamp.astimezone(UTC)
    except (ValueError, TypeError, OverflowError, OSError):
        return None


def number(value):
    return float(value) if isinstance(value, (int, float)) and math.isfinite(value) else None


def origin_hour(issued):
    return issued.replace(minute=0, second=0, microsecond=0)


def grid_index(rows):
    cells = defaultdict(dict)
    for row in rows:
        cells[row["lat"], row["lon"]][row["time"]] = row
    return cells


def nearest_cell(cells, station):
    if not cells:
        return {}
    lat, lon = station["lat"], station["lon"]
    longitude_scale = math.cos(math.radians(lat))
    key = min(cells, key=lambda point: (point[0] - lat) ** 2 + ((point[1] - lon) * longitude_scale) ** 2)
    return cells[key]


def clean_observations(rows):
    stations, series, published, rejected = {}, defaultdict(dict), defaultdict(dict), Counter()
    for row in rows:
        pollutant = row.get("pollutant")
        stamp = utc_time(row.get("timestamp"))
        value = number(row.get("value"))
        unit = str(row.get("unit", "ug/m3")).replace("\u03bc", "u").replace("\u00b5", "u").replace("\u00b3", "3").replace(" ", "")
        unit = {"ug.m-3": "ug/m3", "mg.m-3": "mg/m3"}.get(unit, unit)
        if pollutant not in POLLUTANTS or not row.get("id"):
            rejected["unknown_station_or_pollutant"] += 1
            continue
        if stamp is None or stamp != origin_hour(stamp) or unit not in {"ug/m3", "mg/m3"}:
            rejected["timestamp_or_unit"] += 1
            continue
        if value is not None and unit == "mg/m3":
            value *= 1000
        if value is None or not 0 <= value <= (1000 if pollutant == "PM2.5" else 2000):
            rejected["negative_or_implausible"] += 1
            continue
        station = row["id"]
        stations[station] = row
        samples = series[station, pollutant]
        if stamp in samples:
            rejected["duplicates"] += 1
        samples[stamp] = value
        published[station, pollutant][stamp] = utc_time(row.get("available_at"))
    for samples in series.values():
        previous_time = previous_value = None
        run = 0
        for stamp, value in sorted(samples.items()):
            run = run + 1 if previous_time == stamp - HOUR and value == previous_value else 1
            previous_time, previous_value = stamp, value
            # Causal QC: later samples never invalidate earlier training features.
            if run >= STUCK_HOURS:
                del samples[stamp]
                rejected["flat_run"] += 1
    return stations, series, published, rejected


@lru_cache(maxsize=16)
def public_holidays(year):
    from holidays import country_holidays
    return country_holidays("RO", years=year)


def station_lags(origin, samples, published, issued):
    cutoff = origin - OBSERVATION_DELAY
    def available(stamp):
        published_at = published.get(stamp)
        return samples.get(stamp) if published_at is None or published_at <= issued else None

    values = [value for i in range(24) if (value := available(cutoff - i * HOUR)) is not None]
    earlier = available(origin - 24 * HOUR)
    if values:
        return values[0], sum(values) / len(values), earlier
    recent = (stamp for stamp in samples if origin - OBSERVATION_LOOKBACK <= stamp <= cutoff
              and available(stamp) is not None)
    latest = max(recent, default=None)
    return (samples[latest], None, earlier) if latest is not None else None


def origin_observation(origin, samples, published, issued):
    stamp = published.get(origin)
    return samples.get(origin) if stamp is not None and origin < stamp <= issued else None


def feature_row(station, pollutant, origin, target, cams, weather, observed_origin, lags):
    horizon = (target - origin) / HOUR
    if horizon not in HORIZONS or lags is None:
        return None
    future = cams.get(target, {})
    pm25, pm10 = (number(future.get(key)) for key in CAMS_KEYS.values())
    wx = weather.get(target, {})
    values = [number(wx.get(key)) for key in WEATHER]
    if pm25 is None or pm10 is None or min(pm25, pm10) < 0 or any(value is None for value in values):
        return None
    speed, direction, temp, humidity, rain, height, pressure = values
    origin_cams = number(cams.get(origin, {}).get(CAMS_KEYS[pollutant]))
    error = observed_origin - origin_cams if observed_origin is not None and origin_cams is not None else None
    local = target.astimezone(bucharest())
    station_type = str(station.get("type") or "").lower()
    return dict(zip(FIELDS, (
        horizon, pm25, pm10, error, speed, math.sin(math.radians(direction)), math.cos(math.radians(direction)),
        temp, humidity, rain, height, pressure, target.hour, target.weekday(), target.month,
        int(local.date() in public_holidays(local.year)), int(local.month in {10, 11, 12, 1, 2, 3, 4}),
        *lags, *(int(station_type == kind) for kind in ("background", "traffic", "industrial")),
    ), strict=True))
