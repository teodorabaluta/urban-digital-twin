# Urban Digital Twin

A web-based *digital twin* of Bucharest focused on **seismic risk analysis** of buildings. The data comes from the official list of technically assessed buildings (`data/RiscSeismic.csv`, ~2,800 records). It is geocoded and displayed on an interactive map, and users can run **earthquake simulations** (magnitude + epicenter) to see the estimated impact on each building.

## Table of contents

- [Features](#features)
- [Architecture](#architecture)
- [Flow diagrams](#flow-diagrams)
- [Repository structure](#repository-structure)
- [Tech stack](#tech-stack)
- [Running with Docker](#running-with-docker-recommended)
- [Running locally (without Docker)](#running-locally-without-docker)
- [Environment variables](#environment-variables)
- [API](#api)
- [Data model](#data-model)
- [Loading data and geocoding](#loading-data-and-geocoding)
- [Troubleshooting](#troubleshooting)
- [Git workflow](#git-workflow)

## Features

- **Dashboard** with modules: Risk Analysis and Traffic Intelligence (live TomTom layer, hourly modelled map, congestion hotspots, graph-based road closures, speed limits and circular area closures), Environmental Monitoring, Emergency Response (placeholders for future work).
- **Responsive, resizable side panel**: its initial width and text size follow the screen size (1x up to 1920 px, 1.5x at 3840 px, also applied to the menu, headers and details panel), and it can be dragged (or resized with the arrow keys; double-click resets) - resizing changes the layout only (text size stays fixed and follows the screen, so a wider panel fits more per line). The width is saved in localStorage.
- **Interactive map** (MapLibre GL + MapTiler) showing buildings at seismic risk, colored by risk class.
- **Filtering** by sector and address search.
- **Building details**: street, number, sector, year built, risk class.
- **Earthquake simulation**: configurable magnitude (1-15), Vrancea or Bucharest epicenter, propagation circles (50/100/150/200 km), per-building impact level (`critical`, `high`, `moderate`, ...), aggregated statistics and an automatically generated text assessment.

## Architecture

Three services plus a database, orchestrated with Docker Compose.

```mermaid
flowchart LR
    U[User / Browser]
    subgraph Docker Compose
        FE[frontend<br/>React + Vite<br/>nginx :80 -> host 8080]
        BE[backend<br/>Node.js + Express<br/>:5000]
        AI[ai<br/>Python + FastAPI<br/>:8000]
        DB[(PostgreSQL 16<br/>risk_buildings)]
    end
    MT[MapTiler<br/>tiles + geocoding]

    U -->|HTTP 8080| FE
    U -->|fetch /api/*| BE
    U -->|vector tiles| MT
    BE -->|SQL| DB
    BE -->|POST /simulate/earthquake| AI
    BE -.->|geocoding script| MT
```

The frontend is a static app served by nginx; the browser calls the backend API directly (the API URL is fixed at build time through `VITE_API_URL`).

Traffic restrictions use the OSM road geometries and directed connectivity in `data/roads.json`. Road Closure and Speed Limit share a two-click A/B selector; the AI service snaps both clicks to a road and returns a connected polyline section. Area Closure remains a circular selector. Confirmed restrictions are applied to the graph: closures remove affected directed edges and incremental A* assignments redistribute modeled demand; speed limits cap congested speed only when binding and retain routing availability. Closure effects take priority over overlapping speed limits. These are modeled estimates based on a typical hourly demand profile, not predictions from live traffic. The current model approximates demand at OSM-way level, treats a partially closed graph edge as unavailable for routing, and selects an area way when one of its vertices falls inside the circle.

## Flow diagrams

### Frontend module routes

Each module has a stable path so it can be bookmarked or opened directly. The hostname and port remain the frontend origin (for example `localhost:8080`); the path identifies the selected flow.

| Module | Path |
|--------|------|
| Dashboard | `/` |
| Risk Analysis | `/risk-analysis` |
| Traffic Intelligence | `/traffic-intelligence` |
| Environmental Monitoring | `/environmental-monitoring` |
| Emergency Response | `/emergency-response` |

```mermaid
flowchart LR
  B[Browser] -->|/| D[Dashboard]
  B -->|/risk-analysis| R[Risk Analysis]
  B -->|/traffic-intelligence| T[Traffic Intelligence]
  B -->|/environmental-monitoring| E[Environmental Monitoring]
  B -->|/emergency-response| ER[Emergency Response]
```

Navigation uses the browser history, so Back and Forward switch modules and direct links work through the nginx SPA fallback.

### Loading the map

```mermaid
sequenceDiagram
    actor U as User
    participant FE as Frontend (React)
    participant BE as Backend (Express)
    participant AI as AI service (Python)
    participant DB as PostgreSQL
    participant MT as MapTiler

    U->>FE: Open http://localhost:8080
    FE-->>U: Dashboard
    U->>FE: Click "Risk Analysis"
    FE->>BE: GET /api/risk-buildings
    BE->>DB: SELECT ... FROM risk_buildings (with coordinates)
    DB-->>BE: rows
    BE-->>FE: JSON (building list)
    FE->>BE: GET /api/epicenters
    BE->>AI: GET /epicenters
    AI-->>FE: epicenter list (via backend)
    FE->>MT: Map style + tiles
    FE-->>U: Map + sidebar with buildings
    U->>FE: Sector filter / address search
    FE-->>U: Filtered buildings (in the browser)
    FE->>BE: POST /api/risk-stats {risk_classes}
    BE->>AI: POST /stats/risk-classes
    AI-->>FE: RsI / RsII / RsIII percentages (via backend)
```

### Earthquake simulation

```mermaid
sequenceDiagram
    actor U as User
    participant FE as Frontend
    participant BE as Backend
    participant AI as AI service (Python)
    participant DB as PostgreSQL

    U->>FE: Pick magnitude + epicenter, click "Simulate"
    FE->>BE: POST /api/simulations/earthquake {magnitude, epicenter}
    BE->>BE: Validate magnitude (1..15)
    BE->>DB: SELECT buildings with coordinates
    DB-->>BE: buildings
    BE->>AI: POST /simulate/earthquake {magnitude, epicenter, buildings}
    loop for each building
        AI->>AI: distance to epicenter (Haversine)
        AI->>AI: impact level (risk class, magnitude, distance, age)
    end
    AI->>AI: Summary + text assessment
    AI-->>BE: {summary, assessment, buildings[]}
    BE-->>FE: same payload
    FE-->>U: Buildings recolored by impact + propagation circles + statistics
```

### Data pipeline

```mermaid
flowchart LR
    CSV[data/RiscSeismic.csv] -->|import| T[(risk_buildings)]
    T -->|rows without coordinates| G[scripts/geocodeRiskBuildings.js]
    G -->|address| MT[MapTiler Geocoding API]
    MT -->|lat, lon| G
    G -->|Bucharest bounding-box check<br/>UPDATE lat/lon + geocoding_status| T
    T --> API[Backend API]
```

## Repository structure

Each module has its own README: [`backend/`](backend/README.md), [`ai/`](ai/README.md), [`frontend/`](frontend/README.md).

```
urban-digital-twin/
├── docker-compose.yml        # global orchestration (db, backend, frontend)
├── db/
│   └── init.sql              # initial PostgreSQL schema
├── data/
│   └── RiscSeismic.csv       # source list of buildings at seismic risk
├── backend/
│   ├── docker/Dockerfile
│   ├── server.js             # Express entrypoint
│   ├── config/db.js          # PostgreSQL pool
│   ├── routes/
│   │   ├── riskZones.js      # GET /api/risk-buildings
│   │   ├── simulations.js    # POST /api/simulations/earthquake (DB read + call to AI service)
│   │   └── analytics.js      # GET /api/epicenters, POST /api/risk-stats (proxy to AI service)
│   ├── services/             # aiClient.js (AI HTTP client), buildingsRepository.js (DB queries)
│   ├── scripts/
│   │   ├── importRiskBuildings.js
│   │   └── geocodeRiskBuildings.js
│   └── tests/                 # backend utility tests
├── ai/
│   ├── docker/Dockerfile
│   ├── main.py               # FastAPI app (/health, /simulate/earthquake)
│   ├── impact.py             # impact calculation logic + epicenter definitions
│   ├── stats.py              # risk-class distribution
│   ├── traffic.py, traffic_model.py, roadgraph.py, restrictions.py
│   ├── scripts/                # OSM road data preparation
│   ├── tests/                  # AI unit tests
│   └── requirements.txt
├── frontend/
│   ├── docker/
│   │   ├── Dockerfile        # Vite build + nginx
│   │   └── nginx.conf
│   ├── tests/                # frontend routing tests
│   └── src/
│       ├── App.jsx           # global state, API calls
│       └── components/       # Dashboard, RiskMap, RiskSidebar, BuildingDetailsPanel, ...
├── AGENTS.md                 # instructions for AI agents
└── README.md
```

## Tech stack

| Layer | Technologies |
|-------|--------------|
| Frontend | React 19, Vite, react-map-gl, MapLibre GL |
| Backend | Node.js 22, Express 5, pg, axios, dotenv |
| AI service | Python 3.12, FastAPI, uvicorn |
| Data | PostgreSQL 16 |
| Infrastructure | Docker, Docker Compose, nginx |
| External services | MapTiler (map and geocoding) |

## Running with Docker (recommended)

Requirements: Docker Desktop (with Compose v2).

```bash
git clone https://github.com/teodorabaluta/urban-digital-twin.git
cd urban-digital-twin
docker compose up -d --build
```

| Service | URL |
|---------|-----|
| Frontend | http://localhost:8080 |
| Backend (API) | http://localhost:5000 |
| AI service | internal only (`http://ai:8000` inside Compose, not published on the host) |

Useful commands:

```bash
docker compose logs -f backend     # backend logs
docker compose down                # stop services
docker compose down -v             # stop and delete database data
```

**Makefile** (requires `make`): `make up` rebuilds `ai`, `backend` and `frontend` from scratch (stops them, removes their images with `docker rmi -f`, rebuilds, starts). The database is never recreated: it is started (and waited for) if it is not running, its volume is kept, `db/init.sql` is re-applied idempotently (creates the table if missing), and the CSV is imported only if `risk_buildings` is empty. Rows without coordinates are then geocoded (needs `MAPTILER_API_KEY` in `.env`; skipped if unset; the first run takes several minutes, later runs only handle pending rows). Other targets: `make stop`, `make logs`, `make ps`, `make import`.

On first start, `db/init.sql` creates the (empty) `risk_buildings` table. See [Loading data and geocoding](#loading-data-and-geocoding).

> Port 5000 must be free on the host. If you also run the backend locally, stop it before `docker compose up`.

## Running locally (without Docker)

Requirements: Node.js 22+, Python 3.12+, PostgreSQL 14+.

**1. Database**

```bash
createdb urban_digital_twin
psql -d urban_digital_twin -f db/init.sql
```

**2. AI service**

```bash
cd ai
python -m venv .venv
.venv\Scripts\activate            # Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --port 8000
```

**3. Backend**

Create `backend/.env`:

```env
PORT=5000
DB_HOST=localhost
DB_PORT=5432
DB_USER=postgres
DB_PASSWORD=postgres
DB_NAME=urban_digital_twin
MAPTILER_API_KEY=your_key
AI_SERVICE_URL=http://localhost:8000
```

```bash
cd backend
npm install
npm run dev      # nodemon; or: npm start
```

**4. Frontend**

```bash
cd frontend
npm install
npm run dev      # http://localhost:5173
```

The frontend uses `http://localhost:5000` as the API by default; override it with `VITE_API_URL` (in `frontend/.env`).

## Environment variables

| Variable | Where | Default | Description |
|----------|-------|---------|-------------|
| `PORT` | backend | `5000` | API port |
| `AI_SERVICE_URL` | backend | `http://localhost:8000` (`http://ai:8000` in Compose) | Base URL of the AI service |
| `DB_HOST` / `DB_PORT` | backend | `db` / `5432` (Docker) | PostgreSQL connection |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | backend, db | `postgres` / `postgres` / `urban_digital_twin` | Database credentials; in Compose they can be overridden from a root `.env` |
| `MAPTILER_API_KEY` | backend (geocoding script) | - | MapTiler key used for geocoding |
| `TOMTOM_API_KEY` | backend | - | Optional; enables Live traffic mode (TomTom Traffic Flow tiles) |
| `CORS_ORIGINS` | backend | `http://localhost:8080,http://localhost:5173` | Comma-separated origins allowed to call the API |
| `MAPTILER_ORIGIN` | backend (geocoding script) | `http://localhost:8080` | `Origin` header sent when geocoding, for keys restricted by origin |
| `VITE_API_URL` | frontend (build time) | `http://localhost:5000` | API URL, baked into the bundle at build time |
| `VITE_MAPTILER_KEY` | frontend (build time) | - | Map style key; in Compose it is taken from `MAPTILER_API_KEY` |
| `DEFAULT_LANGUAGE` / `VITE_DEFAULT_LANGUAGE` | frontend (build time) | `en` | Initial UI language (`en` or `ro`). Users can switch with the top-right button; the choice is remembered in the browser |

`.env` files are git-ignored. The database is not published on the host and the AI service is internal, so the default `postgres` password is only reachable inside the Compose network; set `DB_PASSWORD` in `.env` before the **first** start for anything beyond local development.

## API

### `GET /`
Health check: `{ "message": "Urban Digital Twin API" }`.

### `GET /api/risk-buildings`
Returns up to 5,000 buildings that have coordinates:

```json
[{ "id": 1, "street": "Strada ACADEMIEI", "street_number": "1", "sector": "Sector 3",
   "year_built": "1905", "risk_class": "1.Clasa de risc seismic RsI.",
   "latitude": 44.43, "longitude": 26.10 }]
```

Database error: `500 { "error": "Database error" }`.

### `POST /api/simulations/earthquake`

Request:

```json
{ "magnitude": 7.4, "epicenter": "vrancea" }
```

- `magnitude`: number between 1 and 15 (default 7.0), otherwise `400`.
- `epicenter`: `vrancea` (default) or `bucharest`.

Response: a summary (building counts per impact level), a text assessment and the list of buildings with their `impact_level` and distance from the epicenter. The backend loads the buildings and delegates the calculation to the AI service.

### Traffic Intelligence

The page has two modes: **Live traffic** (real-time TomTom Traffic Flow tiles, proxied by the backend so the key stays server-side; needs `TOMTOM_API_KEY`) and **Simulation** (below). MapTiler stays the base map; TomTom is used only for the traffic layer, subject to its terms of use.

Simulation traffic is **modelled**, not real-time: OpenStreetMap road geometry (`data/roads.json`, 7153 segments, regenerate with `python ai/scripts/fetch_roads.py`) combined with a typical hourly demand profile and a volume/capacity speed model. No open real-time feed exists for Bucharest; a provider such as TomTom Traffic Flow (API key required) could be plugged in later.

- `GET /api/traffic/live/status` and `GET /api/traffic/live/tiles/{z}/{x}/{y}.png`: live mode availability and TomTom flow tiles (`503` without key).
- `GET /api/traffic/roads`: road segments (`id`, `name`, `highway`, `coords`...), cached.
- `POST /api/traffic/section`: body `{ "a": { "lat", "lon" }, "b": { "lat", "lon" } }`. Snaps both points (within 150 m) and returns the connected same-street OSM polyline, partial endpoint fractions, length, speed metadata and legal directions. Invalid or disconnected selections return `422`.
- `POST /api/traffic/state`: body `{ "hour": 8, "restrictions": [{ "id", "type": "closure|speed|area", "direction": "both|ab|ba", "a", "b", "max_speed" }] }`; area restrictions use `lat`, `lon`, `radius_m`. The legacy `closures` and `speedZones` arrays remain accepted. The response includes per-road speed/level/delta, modeled before/after summaries, hotspots, impact estimates, affected segment counts and restricted length.
- Tests are grouped under each service: `python -m unittest discover ai -v` from the repository root for AI tests, or `npm test` from `backend/` and `frontend/` for Node tests.

### AI service (`ai/`)

- `GET /traffic/roads`, `POST /traffic/section`, `POST /traffic/state`: the traffic endpoints above (`503` if `roads.json` is missing).
- `GET /health`: `{ "status": "ok" }`.
- `GET /epicenters`: list of epicenters (`key`, `name`, `latitude`, `longitude`); the single source of truth, also exposed by the backend as `GET /api/epicenters`.
- `POST /stats/risk-classes`: body `{ "risk_classes": [...] }`; returns counts and RsI/RsII/RsIII percentages (backend: `POST /api/risk-stats`).
- `POST /simulate/earthquake`: body `{ "magnitude": 7.4, "epicenter": "vrancea", "lang": "ro", "buildings": [...] }` (each building needs `latitude`, `longitude`; `risk_class`, `year_built` and any other fields are optional and passed through). Returns the same `{ summary, assessment, buildings }` payload described above. Invalid magnitude (outside 1-15) returns `422`.
- If the AI service is unreachable, the backend responds with `502 { "error": "AI service unavailable" }`.

## Data model

Table `risk_buildings`:

| Column | Type | Description |
|--------|------|-------------|
| `id` | serial, PK | Identifier |
| `street`, `street_number`, `sector` | text | Address |
| `year_built` | text | Year of construction |
| `risk_class` | text | Latest seismic risk classification |
| `geocode_address_short` | text | Address used for geocoding |
| `latitude`, `longitude` | double | Coordinates (after geocoding) |
| `geocoding_status` | text | `success`, `failed` or `invalid` |

## Loading data and geocoding

The database started with Docker is **empty**: `data/RiscSeismic.csv` has no coordinates, so loading takes two steps (run them with the stack up):

1. Import the CSV into `risk_buildings` (street, number, sector, year, risk class, and `geocode_address_short`). It is mounted into the backend container at `/data`:
   ```bash
   docker compose exec backend npm run import
   ```
   It skips if the table already has rows; add `-- --reset` to truncate and re-import.
2. Geocode (requires a `MAPTILER_API_KEY`, see below):
   ```bash
   docker compose exec backend npm run geocode
   ```
   The script builds a clean query from street, number and sector, restricts MapTiler to Romania and a Bucharest bounding box, and accepts only coordinates inside that box. It is resumable: rows without coordinates are retried, including previous failed/invalid geocodes. After changing geocoding code, rebuild the backend image before running this command.

**MapTiler key**: create a free account at https://cloud.maptiler.com and generate a key. Put `MAPTILER_API_KEY=...` in a root `.env` (git-ignored) so Compose passes it to the backend. Each developer can use their own free key; a shared team key also works but should be shared privately, never committed.

## Troubleshooting

- **Blank page / map without buildings**: check `curl http://localhost:5000/api/risk-buildings`. A `500` means the table or the DB connection is missing; `[]` means the table is empty.
- **Another service on port 5000** (e.g. a local backend or WSL relay): stop it, otherwise the browser will not reach the container.
- **Clone fails at checkout on Windows**: the repo contains a `*:Zone.Identifier` file whose name is invalid on Windows; exclude it (sparse-checkout) or delete it from the repo.
- **`dotenv ... injecting env (0)` messages** in containers are normal: variables come from Compose, not from a `.env` file.

## Git workflow

- `main`: stable branch.
- `develop`: integration.
- `feature/*`: development (e.g. `feature/containerize-and-improve`).
