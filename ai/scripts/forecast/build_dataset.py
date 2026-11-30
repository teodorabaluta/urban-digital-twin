"""Align as-issued forecast snapshots with hourly observations."""

import argparse
from collections import Counter, defaultdict

from forecast.features import (
    HOUR, HORIZONS, OBSERVATION_DELAY, POLLUTANTS, clean_observations, feature_row,
    grid_index, nearest_cell, origin_hour, origin_observation, station_lags,
)
from scripts.forecast.storage import data_dir, read_rows, write_rows


def build_dataset(observations, snapshots):
    stations, series, published, rejected = clean_observations(observations)
    by_issue = defaultdict(lambda: {"cams": [], "weather": []})
    for row in snapshots:
        by_issue[row["issue_time"]][row["source"]].append(row)
    rows = []
    for issue, feeds in sorted(by_issue.items()):
        origin = origin_hour(issue)
        cams_grid, weather_grid = grid_index(feeds["cams"]), grid_index(feeds["weather"])
        for station, details in stations.items():
            cams, weather = nearest_cell(cams_grid, details), nearest_cell(weather_grid, details)
            for pollutant in POLLUTANTS:
                samples = series[station, pollutant]
                availability = published[station, pollutant]
                lags = station_lags(origin, samples, availability, issue)
                observed_origin = origin_observation(origin, samples, availability, issue)
                for horizon in HORIZONS:
                    target = origin + horizon * HOUR
                    if target not in samples:
                        rejected["missing_target"] += 1
                        continue
                    features = feature_row(details, pollutant, origin, target, cams, weather, observed_origin, lags)
                    if features is None:
                        rejected["missing_key_features"] += 1
                        continue
                    rows.append({"station": station, "pollutant": pollutant,
                                 "issue_time": issue, "valid_time": target,
                                 "label_available_at": max(target, availability.get(target) or target + OBSERVATION_DELAY),
                                 "observed": samples[target], **features})
    return rows, Counter(rejected)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=int, choices=(1, 2), default=1)
    args = parser.parse_args()
    root = data_dir()
    rows, rejected = build_dataset(read_rows(root / "eea" / f"dataset-{args.dataset}"),
                                   read_rows(root / "snapshots"))
    for rule, count in sorted(rejected.items()):
        print(f"{rule}: {count}")
    print(f"eligible rows: {len(rows)}")
    if not rows:
        raise SystemExit("No matched rows. Collect dated observations and as-issued snapshots first.")
    write_rows(root / "dataset.parquet", rows)


if __name__ == "__main__":
    main()
