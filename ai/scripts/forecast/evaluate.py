"""Evaluate baselines with purged rolling-origin splits."""

from collections import defaultdict
import math
from statistics import mean

import pyarrow.parquet as pq

from forecast.features import CAMS_KEYS, POLLUTANTS
from scripts.forecast.storage import data_dir

AQI_BANDS = {"PM2.5": (5, 15, 50, 90, 140), "PM10": (15, 45, 120, 195, 270)}


def rolling_splits(rows, folds=3):
    issues = sorted({row["issue_time"] for row in rows})
    width = max(1, len(issues) // (folds + 2))
    for index in range(max(1, len(issues) - folds * width), len(issues), width):
        window = set(issues[index:index + width])
        cutoff = issues[index]
        train = [
            row for row in rows
            if row["issue_time"] < cutoff and row["valid_time"] < cutoff
            and (row.get("label_available_at") or row["valid_time"]) < cutoff
        ]
        test = [row for row in rows if row["issue_time"] in window]
        if train and test:
            yield train, test


def metrics(actual, predicted, pollutant):
    if not actual:
        return {"n": 0, "mae": None, "rmse": None, "bias": None, "mbe": None, "r2": None,
                "exceedance_accuracy": None, "aqi_hit_rate": None}
    errors = [p - a for a, p in zip(actual, predicted, strict=True)]
    squared = sum(error ** 2 for error in errors)
    center = mean(actual)
    variance = sum((value - center) ** 2 for value in actual)
    mbe = mean(errors)
    pairs = list(zip(actual, predicted, strict=True))
    bands = AQI_BANDS[pollutant]
    return {
        "n": len(actual), "mae": mean(map(abs, errors)), "rmse": math.sqrt(squared / len(actual)),
        "bias": mbe, "mbe": mbe, "r2": 1 - squared / variance if variance else None,
        "exceedance_accuracy": mean((a > 50) == (p > 50) for a, p in pairs) if pollutant == "PM10" else None,
        "aqi_hit_rate": mean(sum(a > limit for limit in bands) == sum(p > limit for limit in bands) for a, p in pairs),
    }


def baseline_predictions(train, test, pollutant):
    groups = defaultdict(list)
    training = [row for row in train if row["pollutant"] == pollutant]
    for row in training:
        groups[row["month"], row["hour"]].append(row["observed"])
    climatology = {key: mean(values) for key, values in groups.items()}
    fallback = mean(row["observed"] for row in training) if training else None
    predictions = defaultdict(list)
    for row in test:
        if row["pollutant"] != pollutant:
            continue
        for name, value in {
            "cams": row[CAMS_KEYS[pollutant]], "persistence": row["obs_last"],
            "yesterday": row["obs_24h_ago"], "climatology": climatology.get((row["month"], row["hour"]), fallback),
        }.items():
            if value is not None:
                predictions[row["horizon"], name].append((row["observed"], value))
    return predictions


def main():
    rows = pq.read_table(data_dir() / "dataset.parquet").to_pylist()
    aggregated = defaultdict(list)
    for train, test in rolling_splits(rows):
        for pollutant in POLLUTANTS:
            for (horizon, baseline), pairs in baseline_predictions(train, test, pollutant).items():
                aggregated[pollutant, horizon, baseline].extend(pairs)
    if not aggregated:
        raise SystemExit("No leakage-safe rolling folds available.")
    print("pollutant horizon baseline n MAE RMSE bias R2 exceedance_accuracy AQI_hit_rate")
    for (pollutant, horizon, baseline), pairs in sorted(aggregated.items()):
        actual, predicted = map(list, zip(*pairs))
        result = metrics(actual, predicted, pollutant)
        print(pollutant, int(horizon), baseline, *(
            f"{value:.4g}" if value is not None else "-" for value in result.values()))


if __name__ == "__main__":
    main()
