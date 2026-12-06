# Backend

Node.js / Express REST API for Urban Digital Twin. It reads seismic-risk buildings from PostgreSQL and delegates earthquake-impact calculations to the [AI service](../ai/README.md).

Environmental routes are in `routes/environment.js`; cached Open-Meteo, Overpass and green-space parsing are in `services/environment.js`. Traffic-scenario environmental calculations are delegated to the AI service. Risk-building scripts are grouped under `scripts/risk-buildings/`; tests live under `tests/<flow>/`.

`scripts/risk-buildings/matchOsmAddresses.js` previews offline exact-address matches or writes missing coordinates with `--apply`. Its inputs are a public OSM address extract and the locally mounted Bucharest boundary. See [the deployment procedure](../AZURE_DEPLOYMENT.md#risk-building-coordinates).

When `OSM_SNAPSHOT_DIR` is set, the green-space and emergency loaders read their corresponding validated snapshot before querying Overpass. `node scripts/osm/refreshSnapshots.js <directory> <Overpass interpreter URL>` refreshes both snapshots and validates the Bucharest sectors, boundary and facility types before publishing the files. Azure mounts the directory read-only in the backend.

`GET /api/environment/forecast?hours=48` sends the cached CAMS and weather grids and their UTC offsets to the AI service. It returns the ML correction when current inputs are usable and the model passed validation or was explicitly published as experimental. The model metadata exposes both flags. Upstream failures return 502. The simulation request and route are unchanged. See the [AI forecast runbook](../ai/README.md#pm-background-forecast).

## Stack

- Node.js 22, Express 5
- `pg` (PostgreSQL), `dotenv`, `cors`, `axios`
- `nodemon` for development

## Structure

```
backend/
├── docker/Dockerfile
├── server.js                     # Express app and route mounting
├── config/db.js                  # PostgreSQL connection pool (DB_* env vars)
├── routes/
│   ├── riskZones.js              # GET /api/risk-buildings
│   ├── priorityZones.js          # GET /api/risk-zones
│   ├── simulations.js            # POST /api/simulations/earthquake
│   ├── assistant.js              # /api/assistant: status and AI report proxy (rate limited)
│   └── analytics.js              # GET /api/epicenters, POST /api/risk-stats (proxy to AI)
├── services/
│   ├── aiClient.js               # HTTP client for the AI service
│   └── buildingsRepository.js    # shared DB query for geocoded buildings
├── scripts/
│   ├── importRiskBuildings.js    # loads data/RiscSeismic.csv into risk_buildings
│   └── geocodeRiskBuildings.js   # fills latitude/longitude via MapTiler
└── tests/                        # Node.js utility tests
```

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/` | Health check |
| GET | `/api/risk-buildings` | Up to 5,000 buildings that have coordinates |
| GET | `/api/risk-zones?radius=200&min=5` | Ranked citywide spatial groups of geocoded buildings |
| GET | `/api/epicenters` | Epicenter list, proxied from the AI service |
| POST | `/api/risk-stats` | Body `{ risk_classes: [...] }`; risk-class distribution computed by the AI service |
| POST | `/api/simulations/earthquake` | Body `{ magnitude (1-15), epicenter: "vrancea" \| "bucharest" }` |
| GET | `/api/assistant/status` | `{ available }`: whether AI reports are enabled (a `GEMINI_API_KEY` is set) |
| POST | `/api/assistant/report/earthquake` | Body `{ magnitude, epicenter, lang }` |
| POST | `/api/assistant/report/traffic` | Body `{ hour, restrictions, lang }` |
| POST | `/api/assistant/report/environment` | Body as `/api/environment/simulate` plus `lang` |
| POST | `/api/assistant/report/emergency` | Body `{ mode: "vulnerability", metric, lang }` or `{ mode: "routes", destination, hospitalId?, fireStationId?, lang }`. Uses server-side accessibility results. |

Report routes validate the input (`lang` is `ro` or `en`), proxy to the AI service and add no calculation. A missing key, an AI timeout (`ASSISTANT_PROXY_TIMEOUT_MS`) or an AI 503 returns `503 { error: "assistant_unavailable" }`; other AI failures return `502`. The source (`ai`/`template`) is logged for each report. All `/api/assistant/*` routes are rate limited (`ASSISTANT_RATE_LIMIT`, report routes `ASSISTANT_REPORT_RATE_LIMIT`, window `ASSISTANT_RATE_WINDOW_MS`). The wind/background validation of `/api/environment/simulate` is shared through `services/environmentInput.js`.

Errors:

- `400` invalid magnitude / `risk_classes` not an array
- `500` database error
- `502` AI service unavailable (simulation, epicenters and stats endpoints)

### Simulation flow

1. Validate the magnitude.
2. Load buildings with coordinates from `risk_buildings`.
3. `POST` them with magnitude and epicenter to `{AI_SERVICE_URL}/simulate/earthquake`.
4. Return the AI service response unchanged (`summary`, `assessment`, `buildings`).

The backend contains no impact logic; change it in `ai/seismic/impact.py`.

### Priority zones

`routes/priorityZones.js` validates numeric `radius` and integer `min`, clamps them to 50–1,000 m and 2–50 buildings, and uses defaults of 200 m and 5 buildings. Malformed parameters return `400`. It loads geocoded records through `findGeocodedBuildings()`, proxies to `POST /seismic/clusters` using `postAi`, and caches successful responses for five minutes per pair of parameters. Upstream errors return `502`. The database schema has no apartment count field. Python owns the grouping and heuristic score. [Method and scoring weights](../ai/README.md#post-seismicclusters)

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `5000` | HTTP port |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_NAME` | `localhost`, `5432`, `postgres`, `urban_digital_twin` | Local PostgreSQL connection defaults |
| `DB_PASSWORD` | - | PostgreSQL password |
| `AI_SERVICE_URL` | `http://localhost:8000` | AI service base URL (`http://ai:8000` in Compose) |
| `CORS_ORIGINS` | `http://localhost:8080,http://localhost:5173` | Allowed browser origins |
| `MAPTILER_API_KEY` | - | Only for the geocoding script |

For local development, the backend loads public settings from the versioned root `.env.local`. Put credentials in the ignored root `.env` and set overrides in the shell as needed.

```env
DB_PASSWORD=your_local_database_password
MAPTILER_API_KEY=your_key
```

## Running

With Docker (from the repo root):

```bash
docker compose up -d --build
```

Locally (needs PostgreSQL and the AI service running):

```bash
cd backend
npm install
npm run dev        # nodemon; or: npm start
```

## Import and geocoding scripts

```bash
npm run import              # CSV -> risk_buildings (skips if the table is not empty; --reset to redo)
npm run geocode             # needs MAPTILER_API_KEY
npm test                    # backend tests
```

`import` reads `data/RiscSeismic.csv` (override with `CSV_PATH`), normalizes street, number, sector, year and risk class, and builds `geocode_address_short`.

Geocodes rows with missing coordinates through MapTiler, accepts only results inside Bucharest, and stores `geocoding_status` (`success`, `failed`, `invalid`).

## Notes

- The Docker image copies explicit paths (`server.js`, `config`, `routes`, `services`, `scripts`); add new top-level files/folders to `docker/Dockerfile`.
- Table schema: `db/init.sql` at the repo root.
