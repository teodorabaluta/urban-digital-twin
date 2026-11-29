# AGENTS.md

Instructions for AI agents (Copilot CLI, etc.) working in this repo. Read before changing code.

## Project

Urban Digital Twin: seismic risk analysis and simulation for buildings in Bucharest. Details in `README.md`.

- `backend/`: Node.js 22 + Express 5 + pg (CommonJS), port 5000. Reads from the DB and delegates impact calculation to `ai/`.
- `ai/`: Python 3.12 + FastAPI, port 8000. Owns all analysis logic: earthquake impact (`impact.py`: Haversine distance, risk-class normalization, age/risk factors, impact levels, score, text assessment), risk-class statistics (`stats.py`) and the epicenter definitions (`GET /epicenters`). Backend and frontend must not reimplement or hardcode any of it.
- `frontend/`: React 19 + Vite (ESM), react-map-gl/MapLibre, served by nginx in Docker (host 8080).
- Frontend module URLs are defined in `frontend/src/routing.js`; preserve direct navigation and browser history when adding flows. nginx serves the SPA entry point for module paths.
- Traffic Intelligence: `ai/traffic_model.py` owns OSM ways, demand and baseline speed; `ai/roadgraph.py` builds directed connectivity, snapping and A*; `ai/restrictions.py` applies graph restrictions; `ai/traffic.py` exposes modeled state and hotspots. Section selection is `/traffic/section` and `/api/traffic/section`; state accepts a `restrictions` list. Live mode shows TomTom flow tiles proxied by `backend/routes/traffic.js` (`TOMTOM_API_KEY`, never exposed to the browser). Simulated traffic is modeled, not real-time; say so in UI and docs.
- `db/init.sql`: PostgreSQL schema. `data/RiscSeismic.csv`: data source.
- `docker-compose.yml`: `db`, `ai`, `backend`, `frontend`.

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
cd frontend && npm test                   # frontend routing tests
```

Tests live in each service's `tests/` directory (`ai/tests/`, `backend/tests/`, `frontend/tests/`). Run AI tests with `python -m unittest discover ai -v`, and Node tests with `npm test` from the corresponding service directory. Validate frontend changes with `npm run format`, `npm run lint` and `npm run build`, then `docker compose build`.

## Conventions

- Backend uses CommonJS (`require`); frontend uses ESM/JSX; `ai/` is typed Python (FastAPI + Pydantic).
- Use explicit `COPY` lines in Dockerfiles (no `COPY . .`), to avoid copying secrets into images.
- Changing impact logic: edit `ai/impact.py` only. Keep the response shape (`summary`, `assessment`, `buildings`) stable, since the frontend consumes it; `Math.round` semantics are reproduced by `js_round`.
- Each service has its own `docker/Dockerfile`; the build context is the service folder. Do not add `docker` to a `.dockerignore`.
- The frontend API URL comes from `VITE_API_URL` (build time), default `http://localhost:5000`. Do not hardcode URLs.
- Configuration is read from environment variables (`DB_*`, `PORT`, `MAPTILER_API_KEY`, `TOMTOM_API_KEY`). Never commit `.env` files, keys or passwords.
- SQL queries use parameters (`$1`, ...) for any user-supplied value.
- Keep changes small and targeted; do not reformat untouched files.
- Geocoding queries are normalized in `backend/services/address.js`; MapTiler requests must be limited to Romania/Bucharest and results must pass the existing Bucharest coordinate bounds.
- The UI supports English and Romanian. All UI strings live in rontend/src/languages/translations.js (add every key to both languages, use `t('key')`, never hardcode text in components). The AI assessment text is translated in i/impact.py (TEXTS) using the lang sent by the frontend. Default language: `DEFAULT_LANGUAGE` (build time).
- Sidebars must use `ResizableSidebar` (CSS var `--sidebar-width`; resizing must not change text size); do not set a fixed sidebar width. Non-map UI scales on large screens via `--ui-scale` (`utils/uiScale.js`, applied with `zoom`); use it for new top-level UI blocks, never on the map canvas.
- Frontend code is formatted with Prettier (`.prettierrc`): run `npm run format` and `npm run lint` in `frontend/` before finishing.
- **Always** update `README.md` and `AGENTS.md` in the same change whenever you add or change a feature, API, env variable, structure or startup step (including the Mermaid diagrams). Do not leave docs for later.

## Git

- Branches: `main` (stable) -> `develop` -> `feature/*`. Work on `feature/*`.
- Commit docs (`README.md`, `AGENTS.md`) together with the feature they describe, in the same commit; never make a separate docs commit for the same functionality.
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
