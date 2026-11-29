# Backend

Node.js / Express REST API for Urban Digital Twin. It reads seismic-risk buildings from PostgreSQL and delegates earthquake-impact calculations to the [AI service](../ai/README.md).

Environmental routes are in `routes/environment.js`; cached Open-Meteo, Overpass and green-space parsing are in `services/environment.js`. Traffic-scenario environmental calculations are delegated to the AI service. Risk-building scripts are grouped under `scripts/risk-buildings/`; tests live under `tests/<flow>/`.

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
│   ├── simulations.js            # POST /api/simulations/earthquake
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
| GET | `/api/epicenters` | Epicenter list, proxied from the AI service |
| POST | `/api/risk-stats` | Body `{ risk_classes: [...] }`; risk-class distribution computed by the AI service |
| POST | `/api/simulations/earthquake` | Body `{ magnitude (1-15), epicenter: "vrancea" \| "bucharest" }` |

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

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `5000` | HTTP port |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | - | PostgreSQL connection |
| `AI_SERVICE_URL` | `http://localhost:8000` | AI service base URL (`http://ai:8000` in Compose) |
| `CORS_ORIGINS` | `http://localhost:8080,http://localhost:5173` | Allowed browser origins |
| `MAPTILER_API_KEY` | - | Only for the geocoding script |

Local `backend/.env` example:

```env
PORT=5000
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=urban_digital_twin
AI_SERVICE_URL=http://localhost:8000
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
