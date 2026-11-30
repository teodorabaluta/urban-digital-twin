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
| POST | `/environment/simulate` | Compare traffic emissions and PM dispersion for a scenario |
| GET | `/environment/stations` | Recent provisional EEA station observations, when available |
| POST | `/emergency/routes` | Directed routes from the existing road graph for a destination |
| POST | `/emergency/vulnerability` | Calculate hospital and fire station accessibility for the clipped hex grid |
| GET | `/assistant/status` | `{ "available": bool }`: true when `GEMINI_API_KEY` is set |
| POST | `/assistant/report/earthquake` | Body of `/simulate/earthquake`; explanatory report |
| POST | `/assistant/report/traffic` | Body `{ hour, restrictions, lang }`; explanatory report |
| POST | `/assistant/report/environment` | Body of `/environment/simulate` plus `lang`; explanatory report |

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

The LLM (Google Gemini) **never computes numbers**. The report endpoints re-run the existing simulation (`simulate_earthquake`, `simulate_traffic`, `simulate_environment`), and `facts.py` turns the result into a flat digest of stable keys with every value, delta and percentage computed in Python. The model only phrases that digest through a forced function call (`submit_report`).

- `llm.py`: `LLMClient` protocol, `GeminiLLM` (REST, no extra dependency), `FakeLLM` (queued canned responses, used by every test) and `AssistantUnavailable` (missing key, timeout, API error).
- `guard.py`: extracts every number and street/sector name from the text and checks them against the facts (rounding tolerance). On failure the model is retried once with the offending values, then the report falls back to `templates.py` (`source: "template"` plus `reason`; seismic reuses the existing assessment text).
- `report.py`: fixed system prompt and per-module glossary, in-memory LRU cache (key = facts, lang, module, model; only AI reports), and mandatory caveats appended in code (seismic: simplified heuristic; traffic: modelled, not real-time; environment: modelled traffic and screening-level dispersion).
- Response: `{ source: "ai"|"template", reason?, lang, model, headline, summary, findings, recommendations, caveats, generatedAt }`. Without a key the report endpoints return `503 { detail: { error: "assistant_unavailable" } }`; nothing else changes.
- Config (env): `GEMINI_API_KEY`, `ASSISTANT_MODEL` (default `gemini-3.5-flash-lite`), `ASSISTANT_BASE_URL`, `ASSISTANT_TIMEOUT_S` (20), `ASSISTANT_MAX_TOKENS` (800), `ASSISTANT_CACHE_SIZE` (64).
- Tests use `FakeLLM` only: no network and no key (`tests/assistant/`).

## Notes

- The service is stateless and has no database access; the caller supplies the buildings.
- Environmental emission and dispersion assumptions and limitations are documented in the root README. EEA station access uses `pyarrow`; provider failures return an empty collection so other environmental layers remain usable.
- Traffic scenarios are simulated with the existing OSM graph model before the environment service compares emissions. The Gaussian screening calculation only estimates PM2.5/PM10 concentration deltas at supplied CAMS grid receptors and requires non-calm wind plus background values; it does not estimate NO2 chemistry.
- AI tests are grouped by flow in `tests/traffic/` and `tests/environment/`; the OSM fetch script is in `scripts/traffic/`.
- The Docker image runs as a non-root user and copies `main.py` and each functional package explicitly.
