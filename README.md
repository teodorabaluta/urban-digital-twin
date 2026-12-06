# Urban Digital Twin

A web-based *digital twin* of Bucharest focused on **seismic risk analysis** of buildings. The data comes from the official list of technically assessed buildings (`data/RiscSeismic.csv`, ~2,800 records). It is geocoded and displayed on an interactive map, and users can run **earthquake simulations** (magnitude + epicenter) to see the estimated impact on each building.

## Table of contents

- [Features](#features)
- [Architecture](#architecture)
- [Flow diagrams](#flow-diagrams)
- [Repository structure](#repository-structure)
- [Tech stack](#tech-stack)
- [Running with Docker](#running-with-docker-recommended)
- [Azure deployment](AZURE_DEPLOYMENT.md)
- [Running locally (without Docker)](#running-locally-without-docker)
- [Environment variables](#environment-variables)
- [API](#api)
- [Data model](#data-model)
- [Loading data and geocoding](#loading-data-and-geocoding)
- [Troubleshooting](#troubleshooting)
- [Git workflow](#git-workflow)

## Features

- **Dashboard** with Risk Analysis, Traffic Intelligence, Environmental Monitoring and Emergency Management.
- **Responsive, resizable side panel**: its initial width and text size follow the screen size (1x up to 1920 px, 1.5x at 3840 px, also applied to the menu, headers and details panel), and it can be dragged (or resized with the arrow keys; double-click resets) - resizing changes the layout only (text size stays fixed and follows the screen, so a wider panel fits more per line). The width is saved in localStorage.
- **Interactive map** (MapLibre GL + MapTiler) showing buildings at seismic risk, colored by risk class.
- **Priority zones** in Risk Analysis, with a ranked list, selectable map polygons and adjustable spatial grouping.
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

Environmental Monitoring uses one MapTiler map with Air Quality, Pollution, Temperature and Green Spaces layers. Open-Meteo Air Quality (CAMS Europe) and Weather APIs are requested by the Express backend, cached for 30 minutes, and displayed at provider grid points (about 11 km for CAMS Europe); shaded cells communicate regional model resolution and are not street-level measurements. The timeline follows provider timestamps. EEA monitoring markers use the public Air Quality Download Service's recent E2a submissions, shown as measured but provisional values; markers appear only when recent records and station metadata are returned. RNMCA's own service requires issued credentials and is not needed for this EEA integration.

OSM parks and green-space polygons are retrieved through Overpass and cached for six hours. Green-area statistics use polygon geometry and a 100 m cell-center union over administrative-sector geometries, avoiding double-counting overlaps. PostGIS was evaluated but is unnecessary for this read-only dataset and current scale; these statistics are approximate rather than exact vector overlays. OSM may omit vegetation and some polygons may have incomplete tags or boundaries.

Overpass timeouts trigger up to three retries, each with the configured provider timeout (40 seconds by default). If all attempts fail, the backend returns previously cached green-space data when available.

Azure reads a validated OpenStreetMap snapshot for green spaces and emergency facilities from persistent VM storage. This lets both maps load during Overpass outages. The green-space provenance shows the date of the OpenStreetMap extract. See [Azure deployment](AZURE_DEPLOYMENT.md) for the refresh procedure.

Traffic emissions use `E = Q × L × EF(v)`: existing modeled road flow `Q` (vehicles/hour), OSM segment length `L` (km), and EMEP/EEA Tier 1 factors. The configurable default mix (54% petrol cars, 36% diesel cars, 8% diesel light commercial vehicles, 2% heavy vehicles) and fuel-use assumptions are estimates, not measured Bucharest fleet counts. Exhaust factors use a transparent U-shaped speed multiplier normalized at 50 km/h; this is a screening assumption, not a locally calibrated COPERT curve. Non-exhaust PM uses guidebook speed corrections. NOx is an emitted species, distinct from atmospheric NO2 concentration. PM2.5 and PM10 include Tier 1 exhaust PM and speed-corrected non-exhaust wear proxies; CO2 uses guidebook fuel factors. Tier 1 fleet assumptions can overstate emissions from newer vehicles.

Traffic scenarios are recalculated by the AI graph simulator before baseline and simulated road emissions are estimated. For PM2.5 and PM10 only, incremental concentration changes are estimated at CAMS grid points with a steady Gaussian screening plume, neutral stability, simplified urban dispersion coefficients, wind speed/direction and a near-ground release at each modeled road's representative point. Only the traffic-emission difference is dispersed and added to the modeled Open-Meteo background, avoiding a second addition of baseline traffic. These are simulated screening estimates, not measurements or regulatory dispersion predictions. Street-canyon flow, terrain, chemistry, deposition and time-varying stability are omitted. NO2 chemistry is not modeled, so NOx emissions are shown without an NO2 concentration delta. Calm or missing wind leaves emissions available and concentration differences unavailable.

Confirmed traffic restrictions and the simulation hour survive navigation and reloads in the same browser tab. Traffic reloads the simulation when reopened. Pollution shows the impact panel and comparison controls only when a scenario with restrictions is active. **Reset comparison** clears the environmental comparison while preserving the traffic restrictions.

Environmental sources: [Open-Meteo Air Quality](https://open-meteo.com/en/docs/air-quality-api), [Open-Meteo Weather](https://open-meteo.com/en/docs), [EEA Air Quality Download Service](https://www.eea.europa.eu/en/datahub/datahubitem-view/778ef9f5-6293-4846-badd-56a29c70880d), [EMEP/EEA Guidebook](https://www.eea.europa.eu/en/analysis/publications/emep-eea-guidebook-2023), and [OpenStreetMap](https://www.openstreetmap.org/copyright).

## Flow diagrams

### Frontend module routes

Each module has a stable path so it can be bookmarked or opened directly. The hostname and port remain the frontend origin (for example `localhost:8080`); the path identifies the selected flow.

| Module | Path |
|--------|------|
| Dashboard | `/` |
| Risk Analysis | `/risk-analysis` |
| Traffic Intelligence | `/traffic-intelligence` |
| Environmental Monitoring | `/environmental-monitoring` |
| Emergency Management | `/emergency-management` (`/emergency-response` alias) |

```mermaid
flowchart LR
  B[Browser] -->|/| D[Dashboard]
  B -->|/risk-analysis| R[Risk Analysis]
  B -->|/traffic-intelligence| T[Traffic Intelligence]
  B -->|/environmental-monitoring| E[Environmental Monitoring]
  B -->|/emergency-management| ER[Emergency Management]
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
    participant ENV as Environmental providers (Open-Meteo, EEA, Overpass)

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
    FE->>BE: GET /api/environment/air-quality, temperature, green-spaces
    BE->>ENV: Cached provider requests
    ENV-->>BE: CAMS/forecast grids + OSM polygons
    BE-->>FE: Environmental layers and source metadata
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
    OSM[OpenStreetMap extract via Geofabrik] --> M[Offline address matching]
    T -->|rows without coordinates| M
    M -->|unique address inside Bucharest| T
    T --> API[Backend API]
```

## Repository structure

Each module has its own README: [`backend/`](backend/README.md), [`ai/`](ai/README.md), [`frontend/`](frontend/README.md).

```
urban-digital-twin/
├── docker-compose.yml        # global orchestration (db, backend, frontend)
├── compose.azure.yml         # Azure HTTPS and internal-only application ports
├── deploy/azure/             # reverse proxy and exact-revision deployment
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
│   ├── seismic/              # earthquake assessment and risk statistics
│   ├── traffic/              # directed OSM graph, traffic model and restrictions
│   ├── environment/          # emissions, dispersion and station observations
│   ├── emergency/            # facility routing and clipped accessibility grid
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

**Makefile** (requires `make`): `make up` rebuilds `ai`, `backend` and `frontend` from scratch (stops them, removes their images with `docker rmi -f`, rebuilds, starts). The database is never recreated: it is started (and waited for) if it is not running, its volume is kept, `db/init.sql` is re-applied idempotently (creates or migrates the table), and the CSV seeds empty tables or backfills assessment years on existing rows. Rows without coordinates are then geocoded (needs `MAPTILER_API_KEY` in `.env`; skipped if unset; the first run takes several minutes, later runs only handle pending rows). Other targets: `make stop`, `make logs`, `make ps`, `make import`.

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

Copy `.env.example` to the git-ignored root `.env` and fill in the keys you use. For a local PostgreSQL server, set `DB_PASSWORD` to the password for your database account. The application supplies local defaults for the public settings.

```env
DB_PASSWORD=your_local_database_password
MAPTILER_API_KEY=your_key
VITE_MAPTILER_KEY=your_key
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

The versioned root `.env.local` contains shared public settings. The local backend and Vite load it automatically and accept shell overrides. Keep credentials in the ignored root `.env`. Compose uses its own defaults for container networking. To load the public settings explicitly in Compose, use `docker compose --env-file .env.local --env-file .env` before the subcommand. This also applies the configured `ASSISTANT_MODEL` to the AI container.

## Environment variables

| Variable | Where | Default | Description |
|----------|-------|---------|-------------|
| `PORT` | backend | `5000` | API port |
| `AI_SERVICE_URL` | backend | `http://localhost:8000` (`http://ai:8000` in Compose) | Base URL of the AI service |
| `DB_HOST` / `DB_PORT` | backend | `db` / `5432` (Docker) | PostgreSQL connection |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | backend, db | `postgres` / `postgres` / `urban_digital_twin` | Database credentials; in Compose they can be overridden from a root `.env` |
| `MAPTILER_API_KEY` | backend (geocoding script) | - | MapTiler key used for geocoding |
| `GEMINI_API_KEY` | AI | - | Optional; enables AI-written reports (Google Gemini). Without it the UI shows that the AI report is not available |
| `ASSISTANT_MODEL` | AI | `gemini-3.5-flash-lite` | Gemini model used for reports |
| `ASSISTANT_BASE_URL` / `ASSISTANT_TIMEOUT_S` / `ASSISTANT_MAX_TOKENS` / `ASSISTANT_CACHE_SIZE` | AI | Gemini v1beta URL / `20` / `800` / `64` | Report client tuning |
| `ASSISTANT_RATE_LIMIT` / `ASSISTANT_REPORT_RATE_LIMIT` / `ASSISTANT_RATE_WINDOW_MS` / `ASSISTANT_PROXY_TIMEOUT_MS` | backend | `60` / `10` / `60000` / `30000` | Rate limits and proxy timeout for `/api/assistant/*` |
| `TOMTOM_API_KEY` | backend | - | Optional; enables Live traffic mode (TomTom Traffic Flow tiles) |
| `ENV_PROVIDER_TIMEOUT_MS` | backend | `40000` | Timeout for Open-Meteo and Overpass requests |
| `ENV_PROVIDER_CACHE_MS` | backend | `1800000` | Air-quality/weather memory-cache lifetime |
| `ENV_GREEN_CACHE_MS` | backend | `21600000` | OSM green-space memory-cache lifetime |
| `OSM_SNAPSHOT_DIR` | backend | unset | Directory of validated OSM snapshots for green spaces and emergency facilities. Azure sets it to `/osm-snapshots`. |
| `EEA_STATIONS_CACHE_SECONDS` | AI | `1800` | EEA station-result cache lifetime |
| `FORECAST_MODEL_DIR` | AI and offline training | `/models` in Compose, `../models` when training from `ai/` | Directory for the validation manifest and quantile artifacts |
| `FORECAST_DATA_DIR` / `FORECAST_GATE_MARGIN` | Offline forecast tools | `forecast-data` / `0.10` | Local Parquet directory and minimum holdout MAE reduction |
| `CORS_ORIGINS` | backend | `http://localhost:8080,http://localhost:5173` | Comma-separated origins allowed to call the API |
| `MAPTILER_ORIGIN` | backend (geocoding script) | `http://localhost:8080` | `Origin` header sent when geocoding, for keys restricted by origin |
| `VITE_API_URL` | frontend (build time) | `http://localhost:5000` | API URL, baked into the bundle at build time |
| `VITE_MAPTILER_KEY` | frontend (build time) | - | Map style key; in Compose it is taken from `MAPTILER_API_KEY` |
| `DEFAULT_LANGUAGE` / `VITE_DEFAULT_LANGUAGE` | frontend (build time) | `en` | Initial UI language (`en` or `ro`). Users can switch with the top-right button; the choice is remembered in the browser |

`.env` files are git-ignored. The database is not published on the host and the AI service is internal, so the default `postgres` password is only reachable inside the Compose network; set `DB_PASSWORD` in `.env` before the **first** start for anything beyond local development.

## API

The Risk, Traffic, and Environmental Monitoring sidebars share an **About the data** section with source, data type, and relevant dates in Bucharest time. Provider timestamps that are unavailable are labeled as unspecified.

Risk Analysis uses the shared primary and secondary sidebar button styles for running and resetting an earthquake simulation.

### `GET /`
Health check: `{ "message": "Urban Digital Twin API" }`.

### AI reports (`/api/assistant`)
Optional explanatory reports for Risk, Traffic, Environmental Monitoring and Emergency Management use Google Gemini when `GEMINI_API_KEY` is set. `GET /api/assistant/status` returns `{ "available": bool }` (the UI shows "AI report not available right now" instead of the button when false). The simulation reports are available at `POST /api/assistant/report/{earthquake|traffic|environment}`. All reports accept `lang` (`ro`/`en`) and return `{ source: "ai"|"template", reason?, lang, model, headline, summary, findings, recommendations, caveats, generatedAt }`. Python computes the facts, and a number guard rejects unsupported values and can return a template report. Code adds the module's caveats. Without a key the endpoints return `503 { "error": "assistant_unavailable" }`.

`POST /api/assistant/report/emergency` accepts the vulnerability view (`mode: "vulnerability"`, `metric: "combined"|"hospital"|"fireStation"`) or the route selection (`mode: "routes"`, `destination` and optional facility IDs). In Emergency Management, **Generate report** appears in the vulnerability sidebar or after a route result loads. The report uses cached grid results or the existing routing service. It covers cell shares and estimates for driving access. Estimated driving times support planning and exclude dispatch.

### `GET /api/risk-buildings`
Returns up to 5,000 buildings that have coordinates:

```json
[{ "id": 1, "street": "Strada ACADEMIEI", "street_number": "1", "sector": "Sector 3",
   "year_built": "1905", "risk_class": "1.Clasa de risc seismic RsI.",
   "latitude": 44.43, "longitude": 26.10, "source": "AMCCRS",
   "assessment_year": "1994", "source_updated_at": null,
   "imported_at": "2026-11-29T10:00:00+00:00" }]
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

### Seismic priority zones

The **Priority zones** layer is on by default in Risk Analysis. The dashed outlines and rank labels identify zones. Click the map or ranked list to see the zone's building counts, construction years, sectors and heuristic score. The building markers remain available, and the panel counts the geocoded buildings outside any zone. Zone grouping covers the citywide input, independently of the individual building filters.

`GET /api/risk-zones?radius=200&min=5` accepts a radius from 50 to 1,000 m and a minimum group size from 2 to 50 buildings. Express validates the parameters and caches the Python response per parameter pair for five minutes. Changing either slider requests fresh zones after a short debounce.

```mermaid
flowchart LR
    M[Risk Analysis map and sidebar] -->|GET /api/risk-zones| B[Express cache]
    DB[(Geocoded buildings)] --> B
    B -->|POST /seismic/clusters| P[Python: DBSCAN and heuristic ranking]
    P --> B
    B --> M
```

Zones are spatial groupings at the chosen radius and minimum size. The ranking sums explicit risk and age weights as a heuristic without a trained or predictive model. [Scoring constants and response fields](ai/README.md#post-seismicclusters)

### Traffic Intelligence

The page has two modes: **Live traffic** (real-time TomTom Traffic Flow tiles proxied by the backend using `TOMTOM_API_KEY`) and **Simulation** (below). If the MapTiler style fails, Traffic Intelligence displays the local OpenStreetMap roads and continues to render the selected traffic layer. The UI distinguishes a missing TomTom configuration from a failed availability check.

Simulation traffic is **modelled**, not real-time: OpenStreetMap road geometry (`data/roads.json`, 7153 segments, regenerate with `python ai/scripts/traffic/fetch_roads.py`) combined with a typical hourly demand profile and a volume/capacity speed model. No open real-time feed exists for Bucharest; a provider such as TomTom Traffic Flow (API key required) could be plugged in later.

- `GET /api/traffic/live/status` and `GET /api/traffic/live/tiles/{z}/{x}/{y}.png`: live mode availability and TomTom flow tiles (`503` without key).
- `GET /api/traffic/roads`: road segments (`id`, `name`, `highway`, `coords`...), cached.
- `POST /api/traffic/section`: body `{ "a": { "lat", "lon" }, "b": { "lat", "lon" } }`. Snaps both points (within 150 m) and returns the connected same-street OSM polyline, partial endpoint fractions, length, speed metadata and legal directions. Invalid or disconnected selections return `422`.
- `POST /api/traffic/state`: body `{ "hour": 8, "restrictions": [{ "id", "type": "closure|speed|area", "direction": "both|ab|ba", "a", "b", "max_speed" }] }`; area restrictions use `lat`, `lon`, `radius_m`. The legacy `closures` and `speedZones` arrays remain accepted. The response includes per-road speed/level/delta, modeled before/after summaries, hotspots, impact estimates, affected segment counts and restricted length.

### Environmental Monitoring

The optional PM background forecast applies an hourly citywide correction to the CAMS dispersion background. The Pollution Concentration panel selects the ML background when a validated or explicitly published experimental model supplies a correction. Users can switch to raw CAMS. Metadata shows the version, training date, and 24-hour holdout MAE against CAMS. The panel labels experimental results and explains why raw CAMS is used when an hourly correction is unavailable. The traffic emission and Gaussian dispersion models stay deterministic. [Collection and retraining](ai/README.md#pm-background-forecast)

UrbanFlow implements the complete correction pipeline. In the evaluation using the available data from approximately one month, the model did not outperform raw CAMS across both pollutants, so it remains experimental.

Environmental Monitoring opens on PM2.5 concentration and selects the first available ML-corrected forecast hour. Selecting another day or hour keeps that selection and uses the CAMS background if there is no ML correction for it. The initial PM map checks for a correction before falling back to raw CAMS.

ML inference looks back up to seven days for eligible EEA observations. When the provider returns no eligible records or the required forecast inputs do not align, the map uses CAMS raw and explains that the correction is unavailable. New eligible inputs can restore the correction without retraining.

```mermaid
flowchart LR
  O[As-issued Open-Meteo snapshots] --> D[UTC station dataset]
  E[Hourly EEA observations] --> D
  D --> T[Time-ordered training and validation]
  T --> M[Trusted artifacts and holdout gate]
  C[Cached CAMS and weather] --> F[Forecast endpoint]
  M --> F
  F --> S[Optional corrected background]
  C --> R[Raw CAMS background]
  S --> G[Existing deterministic dispersion]
  R --> G
```

The Environment sidebar uses the same map-layer buttons, indicator cards and legend styles as the other modules. Select a forecast day in the sidebar and use the timeline slider to choose an hour available on that day. Labels use the selected UI language and times follow the Bucharest forecast. To verify the Pollution layer, open it after the environmental simulation loads, then switch between Concentration and Traffic Emissions. The map displays the corresponding modeled concentrations or road emissions.

The Temperature layer renders a smooth, feathered overlay over Bucharest using inverse-distance interpolation of Open-Meteo forecasts. Shading is strongest near forecast points and more transparent between them. The legend shows the minimum and maximum provider forecasts for the selected hour, and the map markers display each forecast in °C. Selecting a shaded area opens the nearest forecast point's hourly details.

Air Quality and Pollution in Concentration mode use the same feathered overlay and point labels. Their legends keep the fixed European AQI categories and pollutant concentration ranges. The CAMS grid has approximately 11 km resolution. Traffic Emissions retains the road overlay.

Below the Air Quality and Pollution Concentration legends, the minimum and maximum summarize the Bucharest forecast points for the selected hour, pollutant, and comparison view.

The Air Quality overlay blends the AQI colors between category midpoints. Good uses a deeper blue and Fair uses a lighter blue on the map and in the legend. The legend retains the categorical thresholds.

In Green Spaces, choosing a sector updates the mapped area, coverage, and counts to that sector. Choosing all sectors shows the city summary and sector breakdown. The category filter controls the map overlay.

- `GET /api/environment/overview`, `/air-quality`, `/pollution`, `/temperature`: provider grids with hourly timestamps, units, source, retrieval time and spatial-resolution metadata.
- `GET /api/environment/green-spaces` and `/green-spaces/stats`: OSM polygon features, category/sector filters and approximate 100 m union statistics.
- `GET /api/environment/stations`: recent EEA E2a measurement features; unavailable provider data returns an empty collection.
- `POST /api/environment/simulate`: `{ "hour": 8, "restrictions": [], "wind": { "speedKmh": 12, "directionDeg": 230 }, "background": [{ "lat": 44.4, "lon": 26.1, "background": { "PM2.5": 10, "PM10": 20 } }] }`; returns baseline/simulated road emissions, network metrics and wind-dispersed PM2.5/PM10 deltas on the CAMS grid when meteorology allows.
- From Traffic Intelligence, **Analyze environmental impact** passes the active traffic scenario to this endpoint. See the feature methodology and limitations above; EEA E2a station data are measured submissions but provisional, while Open-Meteo/CAMS and all traffic-derived estimates are modeled.
- The offline PM background trainer fetches missing archived forecast runs and EEA observations on demand for a selected date range. The `--experimental` flag explicitly permits publication if the model fails chronological validation. [Archive setup and training](ai/README.md#pm-background-forecast)
- The training script displays MAE, RMSE, R² and mean bias error against observed EEA values at the 24-hour horizon. The JSON report includes metrics for every evaluated horizon.

**CAMS data attribution.** Copernicus Atmosphere Monitoring Service (CAMS) European Air Quality Forecasts, [DOI 10.24381/a4005cee](https://doi.org/10.24381/a4005cee), licensed under [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/). UrbanFlow processes the original forecasts and may correct them with its machine learning models. The resulting predictions are independent estimates and are not official Copernicus forecasts.

The November 2026 training inputs, prepared dataset and evaluation are available in the [Bucharest forecast data snapshot](ai/forecast-data/README.md). The corresponding experimental model is tracked in `models/` and is loaded by the AI container through its existing read-only mount.
- Tests are grouped by flow inside each service: `ai/tests/traffic`, `ai/tests/environment`, `backend/tests/address`, `backend/tests/environment`, and `frontend/tests/{routing,environment}`. Run `python -m unittest discover ai -v` from the repository root and `npm test` from `backend/` or `frontend/`.

### Emergency Management

The module has one map with **Facilities**, **Intervention Routes**, and **Vulnerable Areas**. OpenStreetMap via Overpass supplies hospitals, fire stations and the Bucharest boundary (`ISO3166-2=RO-B`). Facilities are merged when nearby or overlapping objects share a name or address, or when they share a Wikidata ID. Hospital eligibility requires affirmative OSM emergency-department tagging or a mapped emergency ward within the hospital grounds. Missing names, addresses, sectors and emergency department information remain unknown.

Intervention routes snap places within 150 m of the OSM driving network. The medical route leads from the selected point to the hospital. The intervention route leads from a fire station to the selected point. The service minimizes modeled driving time and traverses directed road edges, using the Traffic Intelligence baseline for a fixed reference hour. You can also select a specific facility.

Vulnerability uses a regular hex grid clipped to the published city boundary with Shapely. Each cell samples the road point inside it nearest to the polygon's representative point. Two multi-source shortest-path searches cover all cells, using reverse edges for travel toward hospitals and forward edges from fire stations. Combined accessibility uses the longer time when both are available. The map distinguishes unavailable inputs from locations that cannot reach a known facility on the modeled graph. Counts and percentages describe cells. The default thresholds of 5, 10 and 15 minutes are application assumptions.

| Endpoint | Purpose |
|---|---|
| `GET /api/emergency/facilities` | OSM facilities, summary counts and retrieval date |
| `POST /api/emergency/routes` | `destination: {lat, lon}` with optional `hospitalId` and `fireStationId` |
| `GET /api/emergency/vulnerability` | Clipped GeoJSON cells, accessibility results and category counts |

In **Vulnerable Areas**, enable **Show vulnerable corridors** to see roads with frequently used segments in the estimated routes. The service ranks up to 20 segments internally by the number of grid cells that use each segment. The selector groups those segments by street name. Selecting a street frames its available geometry from the OSM traffic network. A solid line highlights the ranked segments and a dashed line provides context for the rest of the street. The details show the count for its most-used segment. The combined view includes cells with both routes and counts each cell once per segment. This uses the cached grid calculation and makes no external routing requests.

Set `EMERGENCY_CELL_SIZE_M` (default 500, range 250–1500), `EMERGENCY_REFERENCE_HOUR` (default 8, range 0–23) and `EMERGENCY_THRESHOLDS_MINUTES` (default `5,10,15`, three increasing positive values up to 120) in the Compose environment or the local backend environment. Use the existing MapTiler map key and `ROADS_PATH` setup. If the MapTiler style cannot load, the module draws the local OSM road network as its base map. No additional API keys or database tables are required.

Express shares one public Overpass request across concurrent loads and caches successful results for six hours in memory. It retains the last successful result during provider outages and rechecks after a short cooldown. Vulnerability is computed once per successful facility snapshot per backend process. Routes and vulnerability use zero TomTom requests. The estimates inherit the road extract's coverage and one-way flags. Junction turn restrictions and facility entrances are outside the current road model. OSM tag completeness and the fixed modeled traffic hour also affect estimates. This module supports planning. Estimated driving times exclude dispatch, staffing and emergency vehicle behavior.

### AI service (`ai/`)

- `GET /traffic/roads`, `POST /traffic/section`, `POST /traffic/state`: the traffic endpoints above (`503` if `roads.json` is missing).
- `GET /health`: `{ "status": "ok" }`.
- `GET /epicenters`: list of epicenters (`key`, `name`, `latitude`, `longitude`); the single source of truth, also exposed by the backend as `GET /api/epicenters`.
- `POST /stats/risk-classes`: body `{ "risk_classes": [...] }`; returns counts and RsI/RsII/RsIII percentages (backend: `POST /api/risk-stats`).
- `POST /simulate/earthquake`: body `{ "magnitude": 7.4, "epicenter": "vrancea", "lang": "ro", "buildings": [...] }` (each building needs `latitude`, `longitude`; `risk_class`, `year_built` and any other fields are optional and passed through). Returns the same `{ summary, assessment, buildings }` payload described above. Invalid magnitude (outside 1-15) returns `422`.
- `POST /seismic/clusters`: groups geocoded buildings at the chosen radius and minimum group size using DBSCAN. The priority ranking uses documented risk and age weights as a heuristic. It has no training or prediction step. [Parameters and scoring](ai/README.md#post-seismicclusters)
- If the AI service is unreachable, the backend responds with `502 { "error": "AI service unavailable" }`.

## Data model

Table `risk_buildings`:

| Column | Type | Description |
|--------|------|-------------|
| `id` | serial, PK | Identifier |
| `street`, `street_number`, `sector` | text | Address |
| `year_built` | text | Year of construction |
| `assessment_year` | text | Technical assessment year from the AMCCRS CSV |
| `source_updated_at` | date | Published update date when available |
| `imported_at` | timestamptz | Import timestamp or migration-day default for older rows |
| `risk_class` | text | Latest seismic risk classification |
| `geocode_address_short` | text | Address used for geocoding |
| `latitude`, `longitude` | double | Coordinates (after geocoding) |
| `geocoding_status` | text | `success`, `failed`, `invalid` or `osm_address_match` |

## Loading data and geocoding

The database started with Docker is **empty**: `data/RiscSeismic.csv` has no coordinates, so loading takes two steps (run them with the stack up):

1. Import the CSV into `risk_buildings` (street, number, sector, year, risk class, and `geocode_address_short`). It is mounted into the backend container at `/data`:
   ```bash
   docker compose exec backend npm run import
   ```
   On an existing database, apply `db/init.sql` first. The migration fills missing import dates with the date it runs. The import then backfills missing assessment years where the CSV identifies the building unambiguously and preserves the stored coordinates. `make up` applies the schema and runs the import as part of startup.
2. Geocode (requires a `MAPTILER_API_KEY`, see below):
   ```bash
   docker compose exec backend npm run geocode
   ```
   The script builds a clean query from street, number and sector, restricts MapTiler to Romania and a Bucharest bounding box, and accepts only coordinates inside that box. It is resumable: rows without coordinates are retried, including previous failed/invalid geocodes. After changing geocoding code, rebuild the backend image before running this command.

**MapTiler key**: create a free account at https://cloud.maptiler.com and generate a key. Put `MAPTILER_API_KEY=...` in a root `.env` (git-ignored) so Compose passes it to the backend. Each developer can use their own free key; a shared team key also works but should be shared privately, never committed.

**Offline address matching** uses an OpenStreetMap extract and a local OSM snapshot containing the Bucharest boundary. The matcher previews changes by default and fills missing coordinates only for unique street and house-number matches. The map and simulation cover the records with coordinates. See [Azure deployment](AZURE_DEPLOYMENT.md#risk-building-coordinates) for the procedure and attribution.

## Troubleshooting

- **Blank page / map without buildings**: check `curl http://localhost:5000/api/risk-buildings`. A `500` can indicate a missing table or database connection. `[]` means there are no geocoded rows, even when the CSV import succeeded.
- **Another service on port 5000** (e.g. a local backend or WSL relay): stop it, otherwise the browser will not reach the container.
- **Clone fails at checkout on Windows**: the repo contains a `*:Zone.Identifier` file whose name is invalid on Windows; exclude it (sparse-checkout) or delete it from the repo.
- **`dotenv ... injecting env (0)` messages** in containers are normal: variables come from Compose, not from a `.env` file.

## Git workflow

- `main`: stable branch.
- `develop`: integration.
- `feature/*`: development (e.g. `feature/containerize-and-improve`).
