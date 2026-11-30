"""Train quantile MOS models and publish the chronological validation gate."""

import argparse
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import json
import math
import os
from pathlib import Path
from shutil import copy2
from tempfile import TemporaryDirectory
from uuid import uuid4

import joblib
import numpy as np
import pyarrow.parquet as pq
from sklearn.ensemble import HistGradientBoostingRegressor
from threadpoolctl import threadpool_limits

from forecast.features import CAMS_KEYS, FIELDS, POLLUTANTS
from scripts.forecast.evaluate import baseline_predictions, metrics, rolling_splits
from scripts.forecast.storage import data_dir, model_dir, write_rows


def passed_gate(holdout, margin):
    for pollutant in POLLUTANTS:
        baseline = holdout[pollutant]["cams"]["mae"]
        model = holdout[pollutant]["model"]["mae"]
        if (baseline is None or model is None or not math.isfinite(baseline) or not math.isfinite(model)
                or not 0 <= model < baseline or model > baseline * (1 - margin)):
            return False
    return True


def matrix(rows):
    return np.asarray([[row[key] for key in FIELDS] for row in rows], dtype=float)


def fit(rows, pollutant, strategy, quantile):
    offset = np.asarray([row[CAMS_KEYS[pollutant]] if strategy == "residual" else 0 for row in rows])
    estimator = HistGradientBoostingRegressor(loss="quantile", quantile=quantile,
                                               early_stopping=False, random_state=0)
    return estimator.fit(matrix(rows), np.asarray([row["observed"] for row in rows]) - offset)


def predict(estimator, rows, pollutant, strategy, weight=1):
    cams = np.asarray([row[CAMS_KEYS[pollutant]] for row in rows])
    estimate = estimator.predict(matrix(rows))
    correction = estimate if strategy == "residual" else estimate - cams
    return np.maximum(0, cams + weight * correction).tolist()


def train(rows, destination, margin):
    folds = list(rolling_splits(rows))
    if len(folds) < 2:
        raise ValueError("Need two chronological folds: strategy selection and untouched gate holdout.")
    selection_train, selection_test = folds[-2]
    train_rows, test_rows = folds[-1]
    version = f"{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}-{uuid4().hex[:8]}"
    estimators, artifacts, strategies, weights, holdout, by_horizon = {}, {}, {}, {}, {}, {}
    with threadpool_limits(limits=1, user_api="openmp"):
        for pollutant in POLLUTANTS:
            select_train = [row for row in selection_train if row["pollutant"] == pollutant]
            select_test = [row for row in selection_test if row["pollutant"] == pollutant and row["horizon"] == 24]
            development = [row for row in train_rows if row["pollutant"] == pollutant]
            testing = [row for row in test_rows if row["pollutant"] == pollutant]
            if not (select_train and select_test and development and testing):
                raise ValueError(f"Insufficient time-ordered rows for {pollutant}, including h=24 selection.")
            scores = {}
            for strategy in ("direct", "residual"):
                candidate = fit(select_train, pollutant, strategy, 0.5)
                for weight in (.1, .25, .5, .75, 1):
                    prediction = predict(candidate, select_test, pollutant, strategy, weight)
                    scores[strategy, weight] = metrics([row["observed"] for row in select_test], prediction, pollutant)["mae"]
            strategy, weight = min(scores, key=scores.get)
            strategies[pollutant] = strategy
            weights[pollutant] = weight
            quantiles = {key: fit(development, pollutant, strategy, q)
                         for key, q in (("p10", .1), ("p50", .5), ("p90", .9))}
            estimators[pollutant] = quantiles
            pairs = baseline_predictions(train_rows, testing, pollutant)
            for row, value in zip(testing, predict(quantiles["p50"], testing, pollutant, strategy, weight), strict=True):
                pairs[row["horizon"], "model"].append((row["observed"], value))
            grouped = defaultdict(dict)
            for (horizon, name), values in pairs.items():
                actual, predicted = map(list, zip(*values))
                grouped[str(int(horizon))][name] = metrics(actual, predicted, pollutant)
            by_horizon[pollutant] = dict(grouped)
            holdout[pollutant] = {key: grouped["24"].get(key, {"n": 0, "mae": None})
                                  for key in ("cams", "model")}

    destination.mkdir(parents=True, exist_ok=True)
    for pollutant, models in estimators.items():
        filename = f"{version}-{CAMS_KEYS[pollutant]}.joblib"
        joblib.dump(models, destination / filename)
        artifacts[pollutant] = filename
    metadata = {
        "version": version, "trained_through": max(row["valid_time"] for row in train_rows).isoformat(),
        "training_window": [min(row["issue_time"] for row in train_rows).isoformat(),
                            max(row["issue_time"] for row in train_rows).isoformat()],
        "holdout_start": min(row["issue_time"] for row in test_rows).isoformat(),
        "holdout_end": max(row["issue_time"] for row in test_rows).isoformat(),
        "features": list(FIELDS), "holdout_mae": holdout, "holdout_metrics": by_horizon,
        "gate_margin": margin, "passed_gate": passed_gate(holdout, margin),
        "residual_or_direct": strategies, "correction_weight": weights, "artifacts": artifacts,
    }
    staged = destination / f"{version}-metadata.tmp"
    staged.write_text(json.dumps(metadata, indent=2, allow_nan=False), encoding="utf-8")
    staged.replace(destination / "metadata.json")
    return metadata


def historical_rows(start, end, dataset, refresh_observations=False):
    from scripts.forecast.build_dataset import build_dataset
    from scripts.forecast.collect_archive import archive_snapshots
    from scripts.forecast.collect_eea_history import collect_observations

    paths = archive_snapshots(start, end)
    observations = collect_observations(
        start - timedelta(days=7), end + timedelta(days=2), dataset, refresh=refresh_observations,
    )
    snapshots = (row for path in paths for row in pq.read_table(path).to_pylist())
    rows, rejected = build_dataset(observations, snapshots)
    for reason, count in sorted(rejected.items()):
        print(f"{reason}: {count}")
    print(f"Eligible historical rows: {len(rows)}")
    if not rows:
        raise SystemExit("Archived runs and EEA observations have no eligible overlap.")
    write_rows(data_dir() / "archive-dataset.parquet", rows)
    return rows


def train_and_publish(rows, destination, margin, experimental=False):
    with TemporaryDirectory() as directory:
        candidate = Path(directory)
        metadata = train(rows, candidate, margin)
        metadata["experimental"] = experimental and not metadata["passed_gate"]
        if metadata["passed_gate"] or metadata["experimental"]:
            destination.mkdir(parents=True, exist_ok=True)
            for filename in metadata["artifacts"].values():
                copy2(candidate / filename, destination / filename)
            staged = destination / f"{metadata['version']}-metadata.tmp"
            staged.write_text(json.dumps(metadata, indent=2, allow_nan=False), encoding="utf-8")
            staged.replace(destination / "metadata.json")
        root = data_dir()
        root.mkdir(parents=True, exist_ok=True)
        (root / "training-report.json").write_text(
            json.dumps(metadata, indent=2, allow_nan=False), encoding="utf-8",
        )
        return metadata


def print_holdout(metadata):
    print(f"Model {metadata['version']} | 24-hour forecasts vs EEA observations")
    print(f"Chronological holdout: {metadata['holdout_start']} to {metadata['holdout_end']}")
    print(f"{'Pollutant':<10} {'Samples':>8} {'MAE':>9} {'RMSE':>9} {'R2':>9} {'MBE':>9}")
    for pollutant in POLLUTANTS:
        scores = metadata["holdout_mae"][pollutant]["model"]
        values = ("n/a" if scores.get(key) is None else f"{scores[key]:.3f}"
                  for key in ("mae", "rmse", "r2", "mbe"))
        print(f"{pollutant:<10} {scores['n']:>8} " + " ".join(f"{value:>9}" for value in values))
    print("MAE, RMSE and MBE in ug/m3. Positive MBE indicates overprediction.")
    print(f"CAMS validation gate passed: {metadata['passed_gate']} | Experimental: {metadata.get('experimental', False)}")
    print(f"Full report: {data_dir() / 'training-report.json'}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--margin", type=float, default=float(os.getenv("FORECAST_GATE_MARGIN", "0.10")))
    parser.add_argument("--archive-start", type=date.fromisoformat, help="First archived UTC run date")
    parser.add_argument("--archive-end", type=date.fromisoformat, help="Exclusive archived UTC run date")
    parser.add_argument("--dataset", type=int, choices=(1, 2), default=1, help="EEA dataset for archive mode")
    parser.add_argument("--experimental", action="store_true", help="Publish with experimental status if the model fails the CAMS gate")
    parser.add_argument("--refresh-observations", action="store_true",
                        help="Download EEA again to include delayed or revised observations")
    args = parser.parse_args()
    if not math.isfinite(args.margin) or not 0 <= args.margin < 1:
        parser.error("--margin must be at least zero and below one")
    if args.archive_start or args.archive_end:
        if not args.archive_start or not args.archive_end or args.archive_start >= args.archive_end:
            parser.error("supply both archive dates with --archive-end after --archive-start")
        rows = historical_rows(args.archive_start, args.archive_end, args.dataset, args.refresh_observations)
    else:
        rows = pq.read_table(data_dir() / "dataset.parquet").to_pylist()
    metadata = train_and_publish(rows, model_dir(), args.margin, args.experimental)
    print_holdout(metadata)


if __name__ == "__main__":
    main()
