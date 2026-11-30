"""Optional, gated inference. A missing or unusable model leaves CAMS intact."""

from collections import defaultdict
from datetime import datetime
from functools import lru_cache
import json
import os
from pathlib import Path
from statistics import mean, median

from .features import (
    CAMS_KEYS, FIELDS, HORIZONS, HOUR, POLLUTANTS, UTC, bucharest,
    clean_observations, feature_row, grid_index, nearest_cell, number,
    origin_hour, origin_observation, station_lags, utc_time,
)

QUANTILES = ("p10", "p50", "p90")
LIMITATIONS = ["city_level_correction", "provisional_eea_observations", "as_issued_forecast_coverage"]


@lru_cache(maxsize=4)
def _load(directory, modified):
    metadata = json.loads((directory / "metadata.json").read_text(encoding="utf-8"))
    passed = metadata["passed_gate"] is True
    if ((not passed and metadata.get("experimental") is not True) or tuple(metadata["features"]) != FIELDS
            or not isinstance(metadata.get("version"), str) or not utc_time(metadata.get("trained_through"))):
        return None
    margin = number(metadata["gate_margin"])
    if margin is None or not 0 <= margin < 1:
        return None
    for pollutant in POLLUTANTS:
        scores = metadata["holdout_mae"][pollutant]
        baseline, model = (number(scores[key]["mae"]) for key in ("cams", "model"))
        weight = number(metadata.get("correction_weight", {}).get(pollutant, 1))
        if (baseline is None or model is None or min(baseline, model) < 0
                or (passed and (model >= baseline or model > baseline * (1 - margin)))
                or weight is None or not 0 < weight <= 1
                or metadata["residual_or_direct"][pollutant] not in ("direct", "residual")):
            return None
    import joblib

    models = {}
    for pollutant in POLLUTANTS:
        filename = metadata["artifacts"][pollutant]
        if filename != Path(filename).name or not filename.endswith(".joblib"):
            return None
        estimators = joblib.load(directory / filename)
        if not all(callable(getattr(estimators[key], "predict", None))
                   and getattr(estimators[key], "n_features_in_", None) == len(FIELDS) for key in QUANTILES):
            return None
        models[pollutant] = estimators
    return metadata, models


def load_model(directory=None):
    path = Path(directory or os.getenv("FORECAST_MODEL_DIR", "/models")).resolve()
    try:
        return _load(path, (path / "metadata.json").stat().st_mtime_ns)
    except Exception:
        # Broken, incompatible or incomplete artifacts must never affect CAMS.
        return None


def provider_stamp(value, offset):
    if isinstance(value, str) and offset is None:
        try:
            stamp = datetime.fromisoformat(value)
            return utc_time(stamp if stamp.tzinfo else stamp.replace(tzinfo=bucharest()))
        except ValueError:
            return None
    return utc_time(value, offset)


def feed_rows(cells, variables):
    for cell in cells:
        lat, lon = number(cell.get("lat")), number(cell.get("lon"))
        if lat is None or lon is None:
            continue
        hourly = cell.get("hourly", {})
        for index, label in enumerate(hourly.get("time", [])):
            stamp = provider_stamp(label, cell.get("utcOffsetSeconds"))
            if stamp is None:
                continue
            yield {
                "lat": lat, "lon": lon, "time": stamp, "label": label if isinstance(label, str) else stamp.isoformat(),
                **{key: (hourly[key][index] if index < len(hourly.get(key) or []) else None) for key in variables},
            }


def _station_corrections(artifact, cams_grid, weather_grid, observations, origin, issued, targets):
    import numpy as np
    from threadpoolctl import threadpool_limits

    metadata, models = artifact
    stations, samples, published, _ = clean_observations(observations)
    corrections = defaultdict(dict)
    for pollutant in POLLUTANTS:
        records = []
        for station_id, station in stations.items():
            history = samples[station_id, pollutant]
            availability = published[station_id, pollutant]
            lags = station_lags(origin, history, availability, issued)
            observed_origin = origin_observation(origin, history, availability, issued)
            if lags is None:
                continue
            cams, weather = nearest_cell(cams_grid, station), nearest_cell(weather_grid, station)
            for target in targets:
                features = feature_row(station, pollutant, origin, target, cams, weather, observed_origin, lags)
                if features is not None:
                    records.append((target, features[CAMS_KEYS[pollutant]], [features[key] for key in FIELDS]))
        if not records:
            continue
        inputs = np.array([record[2] for record in records], dtype=float)
        with threadpool_limits(limits=1, user_api="openmp"):
            predictions = [models[pollutant][key].predict(inputs) for key in QUANTILES]
        by_hour = defaultdict(list)
        residual = metadata["residual_or_direct"][pollutant] == "residual"
        weight = metadata.get("correction_weight", {}).get(pollutant, 1)
        for record, predicted in zip(records, zip(*predictions, strict=True), strict=True):
            target, base, _ = record
            if all(number(float(value)) is not None for value in predicted):
                by_hour[target].append([weight * (float(value) if residual else float(value) - base) for value in predicted])
        for target, offsets in by_hour.items():
            lower, center, upper = map(median, zip(*offsets))
            corrections[target][pollutant] = dict(zip(QUANTILES, (min(lower, center), center, max(upper, center)), strict=True))
    return {time: offsets for time, offsets in corrections.items() if len(offsets) == len(POLLUTANTS)}


def predict(cams, weather, observations, hours, *, issued_at=None, artifact=None):
    from .features import WEATHER

    issued = utc_time(issued_at) or datetime.now(UTC)
    origin = origin_hour(issued)
    cams_rows = list(feed_rows(cams, CAMS_KEYS.values()))
    by_hour = defaultdict(list)
    for row in cams_rows:
        by_hour[row["time"]].append(row)
    targets = sorted(time for time in by_hour if (time - origin) / HOUR in HORIZONS)[:hours]
    corrections = {}
    fallback_reason = "insufficient_inputs" if artifact is not None else "no_validated_model"
    if artifact is not None and observations:
        try:
            corrections = _station_corrections(
                artifact, grid_index(cams_rows), grid_index(feed_rows(weather, WEATHER)),
                observations, origin, issued, targets,
            )
        except Exception:
            fallback_reason = "service_error"
    metadata = artifact[0] if artifact is not None else {}
    series, labeled, cells = [], {}, defaultdict(list)
    for target in targets:
        rows = by_hour[target]
        label = rows[0]["label"]
        item = {"time": label}
        offsets = corrections.get(target)
        if offsets:
            labeled[label] = offsets

        def concentrations(base, pollutant):
            return {
                key: max(0, base + offsets[pollutant][key]) if offsets and base is not None else base
                for key in QUANTILES
            }

        for pollutant, field in CAMS_KEYS.items():
            values = [value for row in rows if (value := number(row[field])) is not None]
            base = mean(values) if values else None
            item[pollutant] = concentrations(base, pollutant)
        series.append(item)
        for row in rows:
            cells[row["lat"], row["lon"]].append({
                "time": label, **{p: concentrations(number(row[field]), p) for p, field in CAMS_KEYS.items()},
            })
    return {
        "source": "ml" if labeled else "cams",
        "fallbackReason": None if labeled else fallback_reason,
        "model": {"version": metadata.get("version"), "trainedThrough": metadata.get("trained_through"),
                  "holdoutMae": metadata.get("holdout_mae"), "passedGate": metadata.get("passed_gate") is True,
                  "experimental": metadata.get("experimental") is True},
        "series": series, "grid": [{"lat": lat, "lon": lon, "series": values} for (lat, lon), values in cells.items()],
        "correction": labeled, "limitations": LIMITATIONS if labeled else [],
    }
