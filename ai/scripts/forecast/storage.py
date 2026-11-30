"""Disk conventions for offline forecast commands."""

import os
from pathlib import Path
from tempfile import NamedTemporaryFile

import pyarrow as pa
import pyarrow.parquet as pq


def data_dir() -> Path:
    return Path(os.getenv("FORECAST_DATA_DIR", "forecast-data"))


def model_dir() -> Path:
    return Path(os.getenv("FORECAST_MODEL_DIR", "../models"))


def write_rows(path: Path, rows: list[dict], schema=None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, suffix=".tmp", delete=False) as temp:
        staged = Path(temp.name)
    try:
        pq.write_table(pa.Table.from_pylist(rows, schema=schema), staged)
        staged.replace(path)
    finally:
        staged.unlink(missing_ok=True)


def read_rows(path: Path):
    for file in sorted(path.glob("*.parquet")):
        yield from pq.read_table(file).to_pylist()
