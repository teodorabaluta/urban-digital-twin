"""Fetch recent measured station data from the public EEA download service.

The EEA service returns provisional E2a observations as Parquet. Station
metadata are from the EEA's public station catalogue. RNMCA's own API requires
issued credentials, so EEA's published country submissions are used instead.
"""

from __future__ import annotations

import csv
import io
import json
import os
import time
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone

API_URL = "https://eeadmz1-downloads-api-appservice.azurewebsites.net/ParquetFile"
METADATA_URL = "https://ereporting.blob.core.windows.net/downloadservice/metadata.csv"
BUCHAREST = (44.31, 44.58, 25.88, 26.34)
POLLUTANTS = ("PM10", "PM2.5", "NO2", "O3", "CO", "SO2")
CACHE_SECONDS = int(os.getenv("EEA_STATIONS_CACHE_SECONDS", "1800"))
_cache: tuple[float, dict] | None = None


def _get(url: str, body: dict | None = None, timeout: int = 30) -> bytes:
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data=data, headers={
        "User-Agent": "UrbanFlow-Digital-Twin/1.0",
        "Content-Type": "application/json",
    })
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def _column(row: dict, *names: str):
    normalized = {key.lower().replace("_", ""): value for key, value in row.items()}
    for name in names:
        value = normalized.get(name.lower().replace("_", ""))
        if value not in (None, ""):
            return value
    return None


def _station_metadata() -> dict[str, dict]:
    content = _get(METADATA_URL, timeout=30).decode("utf-8-sig", errors="replace")
    result = {}
    for row in csv.DictReader(io.StringIO(content)):
        code = _column(row, "AirQualityStationEoICode", "SamplingPoint", "AirQualityStation")
        lat = _column(row, "Longitude", "LongitudeWGS84")
        lon = _column(row, "Latitude", "LatitudeWGS84")
        # EEA metadata uses Longitude,Latitude; API output is lat/lon.
        try:
            latitude, longitude = float(lon), float(lat)
        except (TypeError, ValueError):
            continue
        if code and BUCHAREST[0] <= latitude <= BUCHAREST[1] and BUCHAREST[2] <= longitude <= BUCHAREST[3]:
            result[str(code)] = {"id": str(code), "lat": latitude, "lon": longitude,
                "name": _column(row, "AirQualityStationName", "StationName") or str(code),
                "type": _column(row, "AirQualityStationType", "StationType")}
    return result


def _parse_parquet(payload: bytes, metadata: dict[str, dict]) -> dict:
    try:
        import pyarrow.parquet as pq
    except ImportError as error:
        raise RuntimeError("Install pyarrow to read EEA station observations") from error
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        parquet_name = next(name for name in archive.namelist() if name.endswith(".parquet"))
        table = pq.read_table(io.BytesIO(archive.read(parquet_name)))
    rows = table.to_pylist()
    stations = {}
    for row in rows:
        sampling = _column(row, "Samplingpoint", "SamplingPoint", "AirQualityStationEoICode")
        station = metadata.get(str(sampling))
        if not station:
            # EEA sampling-point IDs often have a suffix; match station prefix.
            station = next((value for code, value in metadata.items() if str(sampling or "").startswith(code)), None)
        if not station:
            continue
        pollutant = str(_column(row, "Pollutant", "AirPollutant") or "").upper().replace(".", "")
        pollutant = {"PM25": "PM2.5", "NO2": "NO2", "PM10": "PM10", "O3": "O3", "CO": "CO", "SO2": "SO2"}.get(pollutant)
        if not pollutant:
            continue
        value = _column(row, "Value", "ObservationValue")
        try:
            value = float(value)
        except (TypeError, ValueError):
            continue
        timestamp = _column(row, "Start", "DatetimeBegin", "StartTime")
        if hasattr(timestamp, "isoformat"):
            timestamp = timestamp.isoformat()
        item = stations.setdefault(station["id"], {**station, "measurements": {}})
        old = item["measurements"].get(pollutant)
        if old is None or str(timestamp or "") > str(old["timestamp"] or ""):
            item["measurements"][pollutant] = {"value": value, "unit": _column(row, "Unit", "Uom") or "µg/m³",
                                               "timestamp": str(timestamp) if timestamp else None,
                                               "verification": "up-to-date, not yet verified (EEA E2a)"}
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "id": station["id"], "geometry": {"type": "Point", "coordinates": [station["lon"], station["lat"]]},
         "properties": {key: value for key, value in station.items() if key not in ("lat", "lon")}}
        for station in stations.values()], "source": "EEA Air Quality Download Service (Romanian E2a submissions)",
        "sourceUrl": "https://www.eea.europa.eu/en/datahub/datahubitem-view/778ef9f5-6293-4846-badd-56a29c70880d",
        "mode": "measured, up-to-date and not yet verified", "fetchedAt": datetime.now(timezone.utc).isoformat()}


def get_station_data(force: bool = False) -> dict:
    global _cache
    now = time.monotonic()
    if not force and _cache and _cache[0] > now:
        return _cache[1]
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=2)
    body = {"countries": ["RO"], "cities": [], "pollutants": list(POLLUTANTS),
            "dataset": 1, "dateTimeStart": start.isoformat(), "dateTimeEnd": end.isoformat(),
            "aggregationType": "hour", "compress": True}
    try:
        metadata = _station_metadata()
        result = _parse_parquet(_get(API_URL, body), metadata)
        _cache = (now + CACHE_SECONDS, result)
        return result
    except Exception as error:
        if _cache:
            return {**_cache[1], "stale": True, "warning": str(error)}
        return {"type": "FeatureCollection", "features": [],
                "source": "EEA Air Quality Download Service", "mode": "measured data unavailable",
                "error": "The EEA station service is temporarily unavailable.", "fetchedAt": datetime.now(timezone.utc).isoformat()}
