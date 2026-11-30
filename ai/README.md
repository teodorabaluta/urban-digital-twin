# AI service

Python / FastAPI service that owns earthquake, traffic and environmental calculation logic for Urban Digital Twin.

## Stack

- Python 3.12
- FastAPI, Pydantic, uvicorn, PyArrow (for EEA station Parquet)
- PyArrow for reading the EEA Parquet station download

## Structure

```
ai/
├── docker/Dockerfile
├── scripts/           # OSM road data preparation
├── tests/             # AI unit tests
├── main.py            # FastAPI app: request models and endpoints
├── seismic/           # impact, epicenters and risk distribution
├── traffic/           # OSM network, baseline, graph and restrictions
├── environment/       # emissions, dispersion and EEA observations
├── emergency/         # directed accessibility and clipped hex grids
├── assistant/         # Gemini-written reports (facts, guard, report, templates, routes)
└── requirements.txt
```

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | `{ "status": "ok" }` |
| GET | `/epicenters` | Available epicenters (single source of truth) |
| POST | `/stats/risk-classes` | Distribution of buildings by seismic risk class |
| POST | `/simulate/earthquake` | Run a simulation |
| POST | `/seismic/clusters` | Spatially group geocoded buildings and rank zones with a heuristic |
| POST | `/environment/simulate` | Compare traffic emissions and PM dispersion for a scenario |
| GET | `/environment/stations` | Recent provisional EEA station observations, when available |
| POST | `/environment/forecast` | Gated PM2.5/PM10 correction for cached CAMS and weather grids |
| POST | `/emergency/routes` | Directed routes from the existing road graph for a destination |
| POST | `/emergency/vulnerability` | Calculate hospital and fire station accessibility for the clipped hex grid |
| GET | `/assistant/status` | `{ "available": bool }`: true when `GEMINI_API_KEY` is set |
| POST | `/assistant/report/earthquake` | Body of `/simulate/earthquake`; explanatory report |
| POST | `/assistant/report/traffic` | Body `{ hour, restrictions, lang }`; explanatory report |
| POST | `/assistant/report/environment` | Body of `/environment/simulate` plus `lang`; explanatory report |
| POST | `/assistant/report/emergency` | Server-provided vulnerability counts and travel times, or selected route results; explanatory report |

Interactive docs (when running the AI service locally): `http://localhost:8000/docs`. In Docker the service is **not published on the host**; only the backend reaches it at `http://ai:8000`.

### `GET /epicenters`

```json
[{ "key": "vrancea", "name": "Vrancea", "latitude": 45.7, "longitude": 26.6 },
 { "key": "bucharest", "name": "Bucharest", "latitude": 44.4268, "longitude": 26.1025 }]
```

### `POST /stats/risk-classes`

Request: `{ "risk_classes": ["1.Clasa de risc seismic RsI.", "RsII", null] }`

Response:

```json
{ "total": 3,
  "counts": { "rsi": 1, "rsii": 1, "rsiii": 0, "other": 1 },
  "percentages": { "rsi": 33, "rsii": 33, "rsiii": 0 } }
```

Classification (`stats.py`) is accent/case-insensitive and checks `RsIII` before `RsII` before `RsI`, so classes are not double-counted; `RsIV` and unrecognized values fall under `other`.

### `POST /simulate/earthquake`

Request:

```json
{
  "magnitude": 7.4,
  "epicenter": "vrancea",
  "buildings": [
    { "id": 1, "sector": "Sector 3", "year_built": "1905",
      "risk_class": "1.Clasa de risc seismic RsI.",
      "latitude": 44.43, "longitude": 26.10 }
  ]
}
```

- `magnitude`: 1-15 (default 7.0), otherwise `422`.
- `epicenter`: `vrancea` (default) or `bucharest`; unknown keys fall back to Vrancea coordinates.
- Each building needs `latitude` and `longitude`; `risk_class`, `year_built` are optional and any other fields are passed through unchanged.

Response:

```json
{
  "summary": { "magnitude": 7.4, "epicenter": "Vrancea", "epicenterKey": "vrancea",
               "total": 1, "critical": 1, "high": 0, "moderate": 0, "low": 0,
               "unknown": 0, "impactScore": 100 },
  "assessment": { "title": "...", "riskLevel": "high", "text": "...",
                  "mostAffectedSectors": [["Sector 3", 1]],
                  "recommendations": ["..."], "oldCriticalBuildings": 1 },
  "buildings": [ { "id": 1, "normalized_risk": "HIGH", "impact_level": "critical",
                   "distance_km": 146.6, "...": "original fields" } ]
}
```

## Calculation model (`impact.py`)

1. **Distance**: Haversine distance (km) from the epicenter to the building.
2. **Risk class**: free-text `risk_class` normalized to `HIGH`, `MEDIUM`, `LOW`, `SAFE` or `UNKNOWN` (factors 1.4 / 1.0 / 0.6 / 0.25 / 0.4).
3. **Age factor**: before 1940 -> 1.2, before 1977 -> 0.9, before 1990 -> 0.6, later -> 0.35, unknown -> 0.6.
4. **Local intensity**: `max(magnitude - min(distance_km / 180, 2.5), 0)`.
5. **Damage index**: `intensity * risk_factor * age_factor` -> `critical` (>= 10), `high` (>= 7), `moderate` (>= 4), otherwise `low`.
6. **Impact score** (0-100): average of weights `critical 1`, `high 0.75`, `moderate 0.45`, `low 0.15`; `riskLevel` is `high` (>= 75), `medium` (>= 45) or `low`.

`js_round` reproduces JavaScript `Math.round` so results match the original backend implementation exactly.

### `POST /seismic/clusters`

Send `{ "buildings": [...], "radiusM": 200, "minBuildings": 5 }`. The service accepts up to 20,000 buildings. The radius range is 50–1,000 m and the minimum group size is 2–50 buildings. Unusable coordinates are skipped. The response includes ranked zones, member IDs, buffered GeoJSON polygons, statistics, and separate counts for grouped and ungrouped geocoded buildings.

The public backend entry point is `GET /api/risk-zones?radius=200&min=5`. Each zone contains its centroid and the distribution of normalized risk classes, average and median construction year, count built before 1940, and up to three sectors. The apartment total sums known counts when the input includes that field.

`seismic/clusters.py` groups the supplied points at the chosen scale using DBSCAN and Haversine distance. For the map, each group gets a convex hull with an approximately 40 m buffer using a local metre scale. The rank sums risk-class weight × age factor across each zone's buildings. Existing normalized classes have weights HIGH 4, MEDIUM 3, LOW 2, UNKNOWN 1 and SAFE 0.5. The age multiplier is 1.5 before 1940, 1.25 from 1940 through 1976, and 1.0 for later or unknown construction years. Equal scores are ordered by descending building count and ascending zone ID. This is unsupervised spatial analysis with a heuristic ranking. It has no training or prediction step.

## Running

With Docker (from the repo root); the port is internal to the Compose network, so from the host use:

```bash
docker compose up -d --build ai
docker compose exec ai python -c "import urllib.request; print(urllib.request.urlopen('http://localhost:8000/health').read())"
```

Locally:

```bash
cd ai
python -m venv .venv
.venv\Scripts\activate            # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Quick check (local run):

```bash
curl http://localhost:8000/health
```

Run the AI unit tests from the repository root:

```bash
python -m unittest discover ai -v
```

## AI reports (`assistant/`)

The LLM (Google Gemini) **never computes numbers**. The simulation report endpoints re-run the existing simulation (`simulate_earthquake`, `simulate_traffic`, `simulate_environment`). The emergency report consumes results from the same accessibility services as the map. `facts.py` turns these results into a flat digest of stable keys. For emergencies it derives category counts and shares, median driving times for reachable cells, or travel times and distances for the selected routes. The model only phrases the digest through a forced function call (`submit_report`).

- `llm.py`: `LLMClient` protocol, `GeminiLLM` (REST, no extra dependency), `FakeLLM` (queued canned responses, used by every test) and `AssistantUnavailable` (missing key, timeout, API error).
- `guard.py`: extracts every number and street/sector name from the text and checks them against the facts (rounding tolerance). On failure the model is retried once with the offending values, then the report falls back to `templates.py` (`source: "template"` plus `reason`; seismic reuses the existing assessment text).
- `report.py`: fixed system prompt and per-module glossary, in-memory LRU cache (key = facts, lang, module, model; only AI reports), and mandatory caveats appended in code (seismic: simplified heuristic; traffic: modelled, not real-time; environment: modelled traffic and screening-level dispersion).
- Response: `{ source: "ai"|"template", reason?, lang, model, headline, summary, findings, recommendations, caveats, generatedAt }`. Without a key the report endpoints return `503 { detail: { error: "assistant_unavailable" } }`; nothing else changes.
- Config (env): `GEMINI_API_KEY`, `ASSISTANT_MODEL` (default `gemini-3.5-flash-lite`), `ASSISTANT_BASE_URL`, `ASSISTANT_TIMEOUT_S` (20), `ASSISTANT_MAX_TOKENS` (800), `ASSISTANT_CACHE_SIZE` (64).
- Tests use `FakeLLM` only: no network and no key (`tests/assistant/`).

## PM background forecast

The complete correction pipeline was evaluated with the available data from approximately one month. The current model did not outperform raw CAMS across both pollutants and remains experimental.

Run the offline commands from `ai/` with `pip install -r requirements-train.txt`. The collectors and training scripts use PyArrow to read and write Parquet. `FORECAST_DATA_DIR` defaults to `./forecast-data`.

To backfill and train in one command, put your personal `CAMS_ADS_KEY` in the git-ignored root `.env`. You can also export it in your shell or configure `~/.cdsapirc` following the [ADS setup instructions](https://ads.atmosphere.copernicus.eu/how-to-api). Accept the [CAMS Europe dataset licence](https://ads.atmosphere.copernicus.eu/datasets/cams-europe-air-quality-forecasts?tab=download) through your ADS account. Collection and retraining run on demand with the command below.

```bash
python -m scripts.forecast.train --archive-start 2026-11-01 --archive-end 2026-11-27 --dataset 1
```

The range is UTC with an exclusive end. Start with several recent weeks as a trial and extend the range if coverage or holdout performance is poor. Leave time for EEA to report the measurements for the last 48-hour forecast. The collector groups missing ground-level CAMS ensemble runs into ADS requests of up to ten consecutive days and matches each run with the corresponding 00 UTC ECMWF IFS weather run from Open-Meteo Single Runs. Forecast horizons start at 09 UTC, after the two runs are normally available. Paired runs are cached in `archive-snapshots/` for resume. Pass `--refresh-observations` to check EEA again for delayed or revised measurements. This mode uses a fixed archived weather model. Live best-match weather can differ, so verify performance with collected live snapshots as they accumulate.

EEA records carry their reporting time when provided. Training and inference look back up to seven days for the latest observation that was available at the forecast issue time. The 24-hour features remain missing when reported values are insufficient. Validation excludes training labels whose reporting time falls inside or after the test window. If the official GIS layer cannot supply coordinates, the collector joins [published historical station coordinates derived from EEA](https://zenodo.org/records/14513586) by station ID. Measurement values still come from the EEA observation API. The trainer chooses the prediction strategy and the fraction of the predicted correction to apply separately for each pollutant on a development window before the final holdout. It writes `forecast-data/training-report.json` for each completed evaluation. By default a failed candidate leaves the active model in place. Add `--experimental` to publish it explicitly with its failed validation result and an experimental UI label.

To train on locally collected forecast snapshots instead:

```bash
python -m scripts.forecast.collect_eea_history --start 2025-01-01 --end 2025-02-01 --dataset 1
python -m scripts.forecast.collect_forecast_snapshots
python -m scripts.forecast.build_dataset --dataset 1
python -m scripts.forecast.evaluate
python -m scripts.forecast.train --margin 0.10
```

EEA collection requests hourly Romanian data and retains stations in the Bucharest bounds. If the download catalogue omits coordinates, station IDs are matched to the [official EEA monitoring station layer](https://air.discomap.eea.europa.eu/arcgis/rest/services/AirQuality/AirQualityDownloadServiceEUMonitoringStations/MapServer/0). Dataset 1 is provisional E2a and dataset 2 is verified E1a. The end date is exclusive. Completed Parquet chunks can be reused or fetched again with `--refresh`. Coverage is printed by station and pollutant. The optional snapshot command appends an atomic CAMS/weather pair using the same requested grid as Express, with a UTC collection timestamp recorded at request start. Train on as-issued forecasts for the corresponding dates. Later analyses or reforecasts can cause train-serve skew.

Dataset building joins actual valid times in UTC and uses a five-hour availability buffer for EEA lags. The exact origin error is available only when the provider documents publication by the issue time. Historical publication times are often absent, so the buffer is an approximation. QC removes invalid ranges and units, marks flat runs causally from the sixth repeated hourly value, and reports missing targets and features. Use provisional E2a for the closest match to serving.

Rolling evaluation purges training labels at or after the first test issue. Strategy selection uses an earlier fold, and the most recent holdout checks both pollutants at 24 hours against raw CAMS. The default required MAE reduction is 10% (`FORECAST_GATE_MARGIN` or `--margin`). Each artifact includes quantile models and a manifest with training dates, feature order and holdout metrics. AQI hit rate evaluates the individual particulate bands. PM10 exceedance accuracy is a diagnostic on hourly values.

`train.py` prints the model's MAE, RMSE, R², and mean bias error (MBE) at 24 hours against observed EEA concentrations, with a sample count per pollutant. MBE is the mean of prediction minus observation. `training-report.json` includes scores for each evaluated horizon and the CAMS comparison.

The training command writes artifacts to `../models` by default. Set `FORECAST_MODEL_DIR` for another training or serving directory. The container reads the trusted local artifacts from `/models` by default, and reloads when the manifest changes. Serving applies a uniform hourly offset for each pollutant using the median of the station-level corrections. The API returns that offset, a city series based on the CAMS grid mean, and the point-level grid series. The API keeps `passedGate` and `experimental` separate. When the model or inputs cannot supply a correction, the map and simulation use the original CAMS values. Traffic emissions and Gaussian dispersion deltas remain deterministic.

## Notes

- The service is stateless and has no database access; the caller supplies the buildings.
- Environmental emission and dispersion assumptions and limitations are documented in the root README. EEA station access uses `pyarrow`; provider failures return an empty collection so other environmental layers remain usable.
- Traffic scenarios are simulated with the existing OSM graph model before the environment service compares emissions. The Gaussian screening calculation only estimates PM2.5/PM10 concentration deltas at supplied CAMS grid receptors and requires non-calm wind plus background values; it does not estimate NO2 chemistry.
- AI tests are grouped by flow in `tests/traffic/` and `tests/environment/`; the OSM fetch script is in `scripts/traffic/`.
- The Docker image runs as a non-root user and copies `main.py` and each functional package explicitly.
