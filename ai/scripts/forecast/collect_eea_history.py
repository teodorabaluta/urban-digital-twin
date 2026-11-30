"""Collect month-sized batches of hourly EEA particulate observations."""

import argparse
import calendar
from collections import defaultdict
from datetime import date, datetime, time, timezone
from time import sleep
from urllib.error import HTTPError

import pyarrow as pa
import pyarrow.parquet as pq

from environment.eea_stations import _station_metadata, fetch_observations
from forecast.features import POLLUTANTS, utc_time
from scripts.forecast.storage import data_dir, write_rows

SCHEMA = pa.schema([
    ("id", pa.string()), ("lat", pa.float64()), ("lon", pa.float64()),
    ("name", pa.string()), ("type", pa.string()), ("pollutant", pa.string()),
    ("value", pa.float64()), ("timestamp", pa.timestamp("us", tz="UTC")),
    ("available_at", pa.timestamp("us", tz="UTC")),
    ("unit", pa.string()), ("dataset", pa.int64()),
])


def month_intervals(start, end):
    while start < end:
        next_month = start.replace(day=calendar.monthrange(start.year, start.month)[1]) + (date.resolution)
        next_start = min(next_month, end)
        yield datetime.combine(start, time.min, timezone.utc), datetime.combine(next_start, time.min, timezone.utc)
        start = next_start


def coverage(rows, stations, start, end):
    timelines = defaultdict(set)
    for row in rows:
        timelines[row["id"], row["pollutant"]].add(row["timestamp"])
    hours = (end - start).days * 24
    print(f"Bucharest stations in metadata: {len(stations)}; with observations: {len({i for i, _ in timelines})}")
    for station in sorted(stations):
        for pollutant in POLLUTANTS:
            values = sorted(timelines[station, pollutant])
            period = f"{values[0].isoformat()} to {values[-1].isoformat()}" if values else "no observations"
            print(f"{station} {pollutant}: {period}; missing {1 - len(values) / hours:.1%} of requested hours")


def download_observations(start, end, stations, dataset):
    days = (end - start).days
    attempts = 3 if days <= 2 else 1
    for attempt in range(attempts):
        try:
            return fetch_observations(start, end, stations, dataset=dataset, pollutants=POLLUTANTS, timeout=60)
        except OSError as error:
            if isinstance(error, HTTPError) and 400 <= error.code < 500 and error.code not in (408, 429):
                raise
            if attempt + 1 < attempts:
                sleep(2 ** attempt)
            elif days <= 2:
                raise
    middle = start + date.resolution * (days // 2)
    print(f"EEA request failed for {start.date()} to {end.date()}; trying smaller ranges.", flush=True)
    return (download_observations(start, middle, stations, dataset)
            + download_observations(middle, end, stations, dataset))


def collect_observations(first_day, last_day, dataset, refresh=False):
    stations = _station_metadata()
    if not stations:
        raise SystemExit("EEA station metadata returned no Bucharest stations")
    all_rows = []
    for start, end in month_intervals(first_day, last_day):
        path = data_dir() / "eea" / f"dataset-{dataset}" / f"{start.date()}_{end.date()}.parquet"
        if path.exists() and not refresh and pq.ParquetFile(path).metadata.num_rows:
            rows = pq.read_table(path).to_pylist()
        else:
            rows = []
            for row in download_observations(start, end, stations, dataset):
                stamp = utc_time(row["timestamp"])
                if stamp is not None and start <= stamp < end and stamp.minute == stamp.second == 0:
                    rows.append({**row, "timestamp": stamp, "available_at": utc_time(row.get("available_at")),
                                 "dataset": dataset})
            write_rows(path, rows, SCHEMA)
        all_rows.extend(rows)
        print(f"{start.date()} to {end.date()} (exclusive): {len(rows)} rows")
    coverage(all_rows, stations, first_day, last_day)
    return all_rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", type=date.fromisoformat, required=True)
    parser.add_argument("--end", type=date.fromisoformat, required=True, help="Exclusive UTC date")
    parser.add_argument("--dataset", type=int, choices=(1, 2), default=1, help="1: provisional E2a; 2: verified E1a")
    parser.add_argument("--refresh", action="store_true")
    args = parser.parse_args()
    if args.start >= args.end:
        parser.error("--end must follow --start")
    collect_observations(args.start, args.end, args.dataset, args.refresh)


if __name__ == "__main__":
    main()
