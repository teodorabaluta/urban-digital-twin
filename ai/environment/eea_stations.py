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
import re
import time
import urllib.request
from urllib.parse import urlencode
import zipfile
from datetime import datetime, timedelta, timezone

API_URL = "https://eeadmz1-downloads-api-appservice.azurewebsites.net/ParquetFile"
METADATA_URL = "https://ereporting.blob.core.windows.net/downloadservice/metadata.csv"
STATIONS_URL = "https://air.discomap.eea.europa.eu/arcgis/rest/services/AirQuality/AirQualityDownloadServiceEUMonitoringStations/MapServer/0/query"
ARCHIVED_STATIONS_URL = (
    "https://zenodo.org/records/14513586/files/"
    "airquality.no2.o3.so2.pm10.pm2p5_4.annual_pnt_20150101_20231231_eu_epsg.3035_v20240718.parquet"
)
BUCHAREST = (44.31, 44.58, 25.88, 26.34)
POLLUTANTS = ("PM10", "PM2.5", "NO2", "O3", "CO", "SO2")
CACHE_SECONDS = int(os.getenv("EEA_STATIONS_CACHE_SECONDS", "1800"))
_cache: dict[int, tuple[float, dict, list[dict]]] = {}


def _get(url: str, body: dict | None = None, timeout: int = 30) -> bytes:
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data=data, headers={
        "User-Agent": "UrbanFlow-Digital-Twin/1.0",
        "Content-Type": "application/json",
    })
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def _column(row: dict, *names: str):
    normalized = {key.lower().replace("_", ""): value for key, value in row.items() if key is not None}
    for name in names:
        value = normalized.get(name.lower().replace("_", ""))
        if value not in (None, ""):
            return value
    return None


def _station_metadata() -> dict[str, dict]:
    content = _get(METADATA_URL, timeout=30).decode("utf-8-sig", errors="replace")
    stations = parse_station_metadata(content)
    if stations:
        return stations
    # The download catalogue can omit Romanian coordinates. Join official GIS points by EoI code.
    south, north, west, east = BUCHAREST
    params = urlencode({
        "where": "CountryCode='RO'", "geometry": f"{west},{south},{east},{north}",
        "geometryType": "esriGeometryEnvelope", "inSR": 4326, "outSR": 4326,
        "outFields": "AirQualityStationEoICode,AQStationName", "f": "json",
    })
    try:
        features = json.loads(_get(f"{STATIONS_URL}?{params}", timeout=12)).get("features", [])
    except (OSError, ValueError):
        features = []
    locations = {
        feature["attributes"]["AirQualityStationEoICode"]: (
            feature["geometry"]["y"], feature["geometry"]["x"], feature["attributes"].get("AQStationName"),
        )
        for feature in features if feature.get("geometry") and feature.get("attributes", {}).get("AirQualityStationEoICode")
    }
    return parse_station_metadata(content, locations or archived_station_locations())


def archived_station_locations():
    """Use published EEA-derived station coordinates when the GIS service is unavailable."""
    import pyarrow.parquet as pq

    code = "Air.Quality.Station.EoI.Code"
    south, north, west, east = BUCHAREST
    table = pq.read_table(io.BytesIO(_get(ARCHIVED_STATIONS_URL)), columns=[code, "Latitude", "Longitude", "year"],
                          filters=[("Countrycode", "=", "RO"), ("Latitude", ">=", south), ("Latitude", "<=", north),
                                   ("Longitude", ">=", west), ("Longitude", "<=", east)])
    return {row[code]: (row["Latitude"], row["Longitude"], None)
            for row in sorted(table.to_pylist(), key=lambda row: row["year"])}


def parse_station_metadata(content: str, locations: dict | None = None) -> dict[str, dict]:
    header = content.partition("\n")[0]
    delimiter = "\t" if "\t" in header else ","
    result = {}
    for row in csv.DictReader(io.StringIO(content), delimiter=delimiter):
        code = _column(row, "AirQualityStationEoICode", "SamplingPoint", "AirQualityStation")
        fallback = (locations or {}).get(code)
        try:
            latitude = float(_column(row, "Latitude", "LatitudeWGS84"))
            longitude = float(_column(row, "Longitude", "LongitudeWGS84"))
        except (TypeError, ValueError):
            latitude = longitude = float("nan")
        if fallback:
            latitude, longitude, station_name = fallback
        else:
            station_name = None
        if code and BUCHAREST[0] <= latitude <= BUCHAREST[1] and BUCHAREST[2] <= longitude <= BUCHAREST[3]:
            station = result.setdefault(str(code), {"id": str(code), "lat": latitude, "lon": longitude,
                "name": _column(row, "AirQualityStationName", "StationName") or station_name or str(code),
                "type": _column(row, "AirQualityStationType", "StationType"), "sampling_points": set()})
            sampling = _column(row, "SamplingPoint")
            if sampling:
                station["sampling_points"].add(str(sampling).rsplit("/", 1)[-1])
    return result


def observation_rows(payload: bytes, metadata: dict[str, dict]):
    """Normalize all Bucharest observations from each Parquet member."""
    import pyarrow.parquet as pq
    by_sampling = {point: station for station in metadata.values()
                   for point in station.get("sampling_points", ())}

    def read(content):
        for batch in pq.ParquetFile(io.BytesIO(content)).iter_batches():
            yield from batch.to_pylist()

    def raw_rows():
        if payload[:4] == b"PAR1":
            yield from read(payload)
        else:
            with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                for name in archive.namelist():
                    if name.endswith(".parquet"):
                        yield from read(archive.read(name))

    for row in raw_rows():
        sampling = str(_column(row, "Samplingpoint", "AirQualityStationEoICode") or "")
        station = metadata.get(sampling) or by_sampling.get(sampling.rsplit("/", 1)[-1])
        if not station:
            codes = sorted(re.findall(r"RO\d{4}A", sampling), key=len, reverse=True)
            station = next((metadata[code] for code in codes if code in metadata), None)
        if not station:
            station = next((value for code, value in metadata.items() if sampling.startswith(code)), None)
        if not station:
            continue
        pollutant = str(_column(row, "PollutantName", "Pollutant", "AirPollutant") or "")
        pollutant = re.sub(r"[^A-Z0-9]", "", pollutant.upper())
        pollutant = {"PM25": "PM2.5", "6001": "PM2.5", "5": "PM10", **{p: p for p in POLLUTANTS if p != "PM2.5"}}.get(pollutant)
        if not pollutant:
            continue
        try:
            value = float(_column(row, "Value", "ObservationValue"))
        except (TypeError, ValueError):
            continue
        timestamp = _column(row, "Start", "DatetimeBegin", "StartTime", "DateTimeStart")
        validity = _column(row, "Validity")
        if validity is not None and str(validity) != "1":
            continue
        published = _column(row, "PublishedAt", "PublicationDate", "ResultTime")
        yield {**{key: value for key, value in station.items() if key != "sampling_points"},
               "pollutant": pollutant, "value": value,
               "timestamp": timestamp.isoformat() if hasattr(timestamp, "isoformat") else timestamp,
               "available_at": published.isoformat() if hasattr(published, "isoformat") else published,
               "unit": _column(row, "Unit", "Uom") or "\u00b5g/m\u00b3"}


def fetch_observations(start, end, metadata, *, dataset=1, pollutants=POLLUTANTS, timeout=30):
    body = {"countries": ["RO"], "cities": [], "pollutants": list(pollutants),
            "dataset": dataset, "dateTimeStart": start.isoformat(), "dateTimeEnd": end.isoformat(),
            "aggregationType": "hour", "compress": True}
    if not metadata:
        return []
    return list(observation_rows(_get(API_URL, body, timeout=timeout), metadata))


def _station_features(rows):
    stations = {}
    for row in rows:
        station = {key: row[key] for key in ("id", "lat", "lon", "name", "type")}
        item = stations.setdefault(station["id"], {**station, "measurements": {}})
        pollutant, timestamp = row["pollutant"], row["timestamp"]
        old = item["measurements"].get(pollutant)
        if old is None or str(timestamp or "") > str(old["timestamp"] or ""):
            item["measurements"][pollutant] = {"value": row["value"], "unit": row["unit"],
                                               "timestamp": str(timestamp) if timestamp else None,
                                               "verification": "up-to-date, not yet verified (EEA E2a)"}
    return {"type": "FeatureCollection", "features": [
        {"type": "Feature", "id": station["id"], "geometry": {"type": "Point", "coordinates": [station["lon"], station["lat"]]},
         "properties": {key: value for key, value in station.items() if key not in ("lat", "lon")}}
        for station in stations.values()], "source": "EEA Air Quality Download Service (Romanian E2a submissions)",
        "sourceUrl": "https://www.eea.europa.eu/en/datahub/datahubitem-view/778ef9f5-6293-4846-badd-56a29c70880d",
        "mode": "measured, up-to-date and not yet verified", "fetchedAt": datetime.now(timezone.utc).isoformat()}


def get_station_data(force: bool = False, *, include_history: bool = False) -> dict:
    days = 7 if include_history else 2
    cached = _cache.get(days)
    now = time.monotonic()
    if not force and cached and cached[0] > now:
        return {**cached[1], "history": cached[2]} if include_history else cached[1]
    end = datetime.now(timezone.utc)
    start = end - timedelta(days=days)
    try:
        history = fetch_observations(start, end, _station_metadata())
        result = _station_features(history)
        _cache[days] = (now + CACHE_SECONDS, result, history)
        return {**result, "history": history} if include_history else result
    except Exception as error:
        if cached:
            return {**cached[1], **({"history": cached[2]} if include_history else {}),
                    "stale": True, "warning": str(error)}
        return {"type": "FeatureCollection", "features": [],
                "source": "EEA Air Quality Download Service", "mode": "measured data unavailable",
                "error": "The EEA station service is temporarily unavailable.", "fetchedAt": datetime.now(timezone.utc).isoformat()}
