# AGENTS.md

Instructions for AI agents (Copilot CLI, etc.) working in this repo. Read before changing code.

## Project

Urban Digital Twin: seismic risk analysis and simulation for buildings in Bucharest. Details in `README.md`.

- `backend/`: Node.js 22 + Express 5 + pg (CommonJS), port 5000. Reads from the DB and delegates impact calculation to `ai/`.
- `ai/`: Python 3.12 + FastAPI, port 8000. Owns earthquake impact, risk statistics, traffic simulation, and environmental emission/dispersion calculations. `eea_stations.py` fetches recent EEA observations; backend and frontend must not reimplement AI calculations.
- `frontend/`: React 19 + Vite (ESM), react-map-gl/MapLibre, served by nginx in Docker (host 8080).
- Frontend module URLs are defined in `frontend/src/routing.js`; preserve direct navigation and browser history when adding flows. nginx serves the SPA entry point for module paths.
- Traffic Intelligence: `ai/traffic/model.py` owns OSM ways, demand and baseline speed; `ai/traffic/roadgraph.py` builds directed connectivity, snapping and A*; `ai/traffic/restrictions.py` applies graph restrictions; `ai/traffic/service.py` exposes modeled state and hotspots. Section selection is `/traffic/section` and `/api/traffic/section`; state accepts a `restrictions` list. Live mode shows TomTom flow tiles proxied by `backend/routes/traffic.js` (`TOMTOM_API_KEY`, never exposed to the browser). Simulated traffic is modeled, not real-time; say so in UI and docs.
- Traffic Intelligence falls back to the local OSM road network when the MapTiler style request fails. Show the missing TomTom key message only when the status endpoint explicitly reports it.
- `db/init.sql`: PostgreSQL schema. `data/RiscSeismic.csv`: data source.
- Risk imports include the AMCCRS technical assessment year. Apply `db/init.sql` to existing volumes before backfilling from the CSV. Preserve IDs and coordinates, skip ambiguous matches, and default missing import dates to the migration day. Keep source update dates unset unless documented by the provider.
- For offline geocoding, the risk-building scripts extract OSM addresses and match them inside the Bucharest boundary. Run the preview first. Apply only unambiguous exact street and house-number matches to rows with both coordinate fields empty. Record OSM attribution and measured coverage in the deployment notes.
- `ai/seismic/clusters.py` owns priority-zone spatial grouping and heuristic ranking. `POST /seismic/clusters` uses DBSCAN with Haversine distance and stays separate from the earthquake simulation. `GET /api/risk-zones` validates and caches results by radius and minimum group size (defaults 200 m and 5 buildings). The risk map renders the Python polygons with a ranked list and keeps ungrouped building markers. Document the ranking weights and explain the heuristic in both UI languages. Keep priority-zone tests in the seismic flow folders.
- Use `DataProvenance` for the common source, data type, and date section in Risk, Traffic and Environmental Monitoring. Forecast wall-clock times follow the Bucharest provider time zone.
- Risk simulation and traffic configuration buttons share the primary and secondary sidebar action styles.
- Environmental Monitoring: Express orchestrates cached Open-Meteo Air Quality/Weather and Overpass green-space requests. AI estimates traffic emissions/scenario deltas and reads provisional measurements from the public EEA Parquet API.
- Overpass green-space requests retry timeouts up to three times with a fresh provider timeout per attempt, then use previously cached data when available.
- Azure mounts validated green-space and emergency facility OSM snapshots read-only through `OSM_SNAPSHOT_DIR`. Refresh with `backend/scripts/osm/refreshSnapshots.js` from an Overpass instance that permits this use. The provider date is retained in the snapshot. Without a local snapshot, the loaders query Overpass.
- The PM2.5/PM10 dispersion step receives representative road points internally from the traffic network. Preserve the road-emissions API payload and verify the coupled model with a downwind receptor and a traffic restriction.
- PM background inference lives in `ai/forecast`, with offline commands under `ai/scripts/forecast` and tests under `ai/tests/forecast`. Train from as-issued snapshots in `FORECAST_DATA_DIR`, align in UTC, and use only time-ordered splits with labels available before the test issue. Serve trusted artifacts from `FORECAST_MODEL_DIR` after both pollutants meet the raw CAMS margin at 24 hours, or when explicitly published with `--experimental`. Keep the real gate status and mark experimental results in the UI. `FORECAST_GATE_MARGIN` configures the validation margin. Keep the dispersion request unchanged and correct only its background.
- In `EnvironmentMap.jsx`, import the map component as `MapView` so native `Map` remains available for concentration and road-emission lookups. Verify both Pollution modes with simulation data loaded.
- The Environment sidebar shares the layer buttons, statistic cards and legend styles used in the other modules. Group forecast timestamps by Bucharest calendar day and limit the hour slider to the selected day. Match weather and air-quality inputs by timestamp when running the impact model.
- Keep confirmed Traffic restrictions and the simulation hour in browser session storage. Environmental Monitoring shows comparison controls only for an active scenario with restrictions. Resetting the environmental comparison leaves the Traffic scenario intact.
- Temperature, Air Quality and Pollution Concentration share a georeferenced raster with feathered edges over Bucharest. It interpolates grid values and emphasizes source points. Temperature uses the selected hour's minimum and maximum, while Air Quality and Pollution use fixed categories and concentration ranges. Traffic Emissions uses a road layer.
- Green-space statistics follow the selected sector. Use the service's raster coverage and mapped area for the selected sector, and count the green features assigned to it. The category filter controls the map overlay.
- Air Quality and Pollution Concentration show the citywide minimum and maximum from the active surface points below their fixed legends.
- Open Environmental Monitoring on PM2.5 concentration at the first available ML-corrected hour. Keep a manually selected day or hour. When a correction is unavailable, show the CAMS background and the reason.
- Use deeper blue for Good and lighter blue for Fair in the Air Quality palette. Blend AQI colors between category midpoints in the raster and keep the thresholds in the legend.
- `docker-compose.yml`: `db`, `ai`, `backend`, `frontend`.
- Azure VM deployment layers `compose.azure.yml` over the local Compose file. Only Caddy publishes ports 80 and 443. Serve the frontend and `/api/` on the same origin. Keep the Compose project name `urbanflow` stable so the PostgreSQL and TLS volumes persist between releases. Keep the Azure GitHub Actions deployment manual and use OIDC with VM-scoped permissions. See `AZURE_DEPLOYMENT.md`.
- Keep AI implementation in `ai/seismic`, `ai/traffic`, `ai/environment` and `ai/emergency`, with `ai/main.py` as the FastAPI entry point. Include each package explicitly in the AI Dockerfile.
- Emergency reports reuse the existing vulnerability and routing services. Build the digest with `emergency_facts`, keep inaccessible locations separate from missing data, and label driving times as modeled planning estimates.
- Emergency Management reuses OSM facility retrieval, the directed traffic graph and the fixed modeled baseline. Cache vulnerability by the OSM facility snapshot and keep missing inputs distinct from graph-inaccessible locations. `EMERGENCY_CELL_SIZE_M`, `EMERGENCY_REFERENCE_HOUR` and `EMERGENCY_THRESHOLDS_MINUTES` configure the analysis.
- Emergency Management falls back to the local OSM road layer if the MapTiler style fails. Its entry point has no dependency on the seismic database.
- Rank emergency corridors by the number of distinct grid cells whose reference routes use each road edge. In the combined view, include only cells with both routes and deduplicate shared edges.
- Group ranked emergency corridor edges by street name in the selector. Keep the edge limit internal and label counts as belonging to the most-used segment. When a named street is selected, use the existing OSM road network to frame its available geometry. Use a solid line for ranked edges and a dashed line for road context.

## Commands

```bash
docker compose up -d --build          # whole stack
docker compose logs -f backend
docker compose down [-v]              # -v deletes DB data

cd backend  && npm install && npm run dev    # local API
cd frontend && npm install && npm run dev    # Vite on :5173
cd ai && pip install -r requirements.txt && uvicorn main:app --port 8000  # AI service
cd frontend && npm run lint && npm run build # frontend checks
cd backend && npm test                    # backend utility tests
cd frontend && npm test                   # frontend flow tests
```

Tests live under service-local flow folders: `ai/tests/{traffic,environment,assistant}`, `backend/tests/{address,environment,assistant}`, and `frontend/tests/{routing,environment}`. Run AI tests with `python -m unittest discover ai -v`, and Node tests with `npm test` from the corresponding service directory. Validate frontend changes with `npm run format`, `npm run lint` and `npm run build`, then `docker compose build`.

## Conventions

- Backend uses CommonJS (`require`); frontend uses ESM/JSX; `ai/` is typed Python (FastAPI + Pydantic).
- Use explicit `COPY` lines in Dockerfiles (no `COPY . .`), to avoid copying secrets into images.
- Changing impact logic: edit `ai/seismic/impact.py` only. Keep the response shape (`summary`, `assessment`, `buildings`) stable, since the frontend consumes it; `Math.round` semantics are reproduced by `js_round`.
- Each service has its own `docker/Dockerfile`; the build context is the service folder. Do not add `docker` to a `.dockerignore`.
- The frontend API URL comes from `VITE_API_URL` (build time), default `http://localhost:5000`. Do not hardcode URLs.
- Keep shared public development settings in the versioned root `.env.local`. Keep keys and passwords in the single git-ignored root `.env`. The backend and Vite load both files for local development and accept shell overrides. Compose keeps its own container networking defaults. Never commit credentials or create service-local `.env` files.
- AI reports (`ai/assistant/`, Gemini): **the LLM never computes numbers**. All values, deltas and percentages are computed in Python (`facts.py`) and passed as a facts digest; `guard.py` rejects unknown numbers/names and falls back to a template (`source: "template"`). Caveats are appended in code, never by the model. The backend only validates, rate-limits and proxies via `services/aiClient.js`; the frontend (`components/AiReport.jsx`) renders the report and shows "not available right now" instead of the button when `/api/assistant/status` is unavailable. Config only through `GEMINI_API_KEY`/`ASSISTANT_*` env vars; the app must work unchanged without a key. Tests use `FakeLLM` (no network, no key). Simulated traffic is modelled, not real-time: say so in UI and docs.
- SQL queries use parameters (`$1`, ...) for any user-supplied value.
- Keep changes small and targeted; do not reformat untouched files.
- Geocoding queries are normalized in `backend/services/address.js`; MapTiler requests must be limited to Romania/Bucharest and results must pass the existing Bucharest coordinate bounds.
- The UI supports English and Romanian. All UI strings live in rontend/src/languages/translations.js (add every key to both languages, use `t('key')`, never hardcode text in components). The AI assessment text is translated in i/impact.py (TEXTS) using the lang sent by the frontend. Default language: `DEFAULT_LANGUAGE` (build time).
- Sidebars must use `ResizableSidebar` (CSS var `--sidebar-width`; resizing must not change text size); do not set a fixed sidebar width. Non-map UI scales on large screens via `--ui-scale` (`utils/uiScale.js`, applied with `zoom`); use it for new top-level UI blocks, never on the map canvas.
- Keep scripts grouped by product flow: backend risk-building scripts under `backend/scripts/risk-buildings`, and OSM road preparation under `ai/scripts/traffic`.
- Historical PM background training runs on demand via the offline `ai/scripts/forecast/train.py` archive options. Use CAMS forecast runs, Open-Meteo Single Runs weather and EEA observations, preserving issue and reporting times and the chronological acceptance gate. Keep ADS credentials outside versioned files.
- Print the model's 24-hour holdout MAE, RMSE, R², and MBE against EEA observations in the training CLI. Retain per-horizon scores in the report.
- Describe the current ML model as experimental. The complete pipeline was evaluated with approximately one month of available data, and the model did not outperform raw CAMS across both pollutants.
- The repository includes the November 2026 forecast data snapshot with source attribution in `ai/forecast-data/README.md` and the corresponding experimental artifacts in `models/`. Keep new local downloads and artifacts ignored unless the owner explicitly asks to publish them.
- Credit CAMS European Air Quality Forecasts (DOI 10.24381/a4005cee, CC BY 4.0) in the Environmental Monitoring provenance and README. Describe UrbanFlow processing and identify the corrected predictions as independent estimates.
- Frontend code is formatted with Prettier (`.prettierrc`): run `npm run format` and `npm run lint` in `frontend/` before finishing.
- **Always** update `README.md` and `AGENTS.md` in the same change whenever you add or change a feature, API, env variable, structure or startup step (including the Mermaid diagrams). Do not leave docs for later.

## Git

- Branches: `main` (stable) -> `develop` -> `feature/*`. Work on `feature/*`.
- Commit docs (`README.md`, `AGENTS.md`) together with the feature they describe, in the same commit; never make a separate docs commit for the same functionality.
- Use separate commits for clearly distinct features when each commit makes sense on its own. Keep related changes together and avoid excessive splitting.
- After every change, run `git add` on the touched files (owner's request). Do not commit or push unless asked.
- Commit messages: English, start with a lowercase letter, short (max 10 words). No `Co-authored-by` trailers: commits must show only the repo owner as author.
- Repo-local git identity: `diana389 <sg22dia@gmail.com>` (set with `git config --local`).
- The remote belongs to `teodorabaluta`; pushing may return 403 without collaborator access.

## Known pitfalls

- **Windows**: the repo contains `frontend/assets/Bucharest, Romania.jpeg:Zone.Identifier`, a name that is invalid on Windows. Do not restore it, and do not include its deletion in a commit by accident (it shows up as `D`).
- **Git proxy**: the globally configured proxy (`prx-b05.orange.ro:8080`) may be unreachable; bypass it per command with `git -c http.proxy= -c https.proxy= ...`.
- **Port 5000**: if `wslrelay` or a local backend holds the port, the browser cannot reach the container. Check this before debugging the frontend.
- **Empty DB**: `risk_buildings` is created by `db/init.sql`; fill it with `npm run import` then `npm run geocode` in the backend (needs `MAPTILER_API_KEY`). A non-list API response must not break the UI.
- **PowerShell**: `${...}` inside double-quoted strings gets expanded; write JS template literals with the edit tool, not through shell commands.
- **IntelliJ** does not pick up external file changes automatically; use `Ctrl+Alt+Y` (Reload All from Disk).
- The MapTiler key for the map style comes from `VITE_MAPTILER_KEY` (build time); copy `.env.example` to `.env` and set `MAPTILER_API_KEY`. Do not hardcode keys.
