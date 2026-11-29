# Frontend

React single-page app for Urban Digital Twin. It shows seismic-risk buildings of Bucharest on an interactive map and lets users run earthquake simulations. Built with Vite; in Docker it is served by nginx.

Environmental Monitoring is implemented in `src/components/EnvironmentPage.jsx` and `EnvironmentMap.jsx`, with AQI/grid helpers in `src/utils/environment.js`. It reuses the app's MapTiler map, resizable sidebar, API client and English/Romanian translations. Frontend flow tests live under `tests/{routing,environment}/`.

## Stack

- React 19, Vite
- `react-map-gl` + MapLibre GL (map rendering, MapTiler vector style)
- ESLint

## Structure

```
frontend/
├── docker/
│   ├── Dockerfile        # multi-stage: Vite build -> nginx
│   └── nginx.conf        # SPA fallback to index.html
├── public/               # static files (favicon, icons)
├── tests/                # Node.js tests for module URL routing
└── src/
    ├── assets/           # background image (bundled by Vite)
    ├── main.jsx          # entrypoint
    ├── App.jsx           # global state, API calls, module routing
    ├── App.css
    └── components/
        ├── Dashboard.jsx             # module menu (Risk, Traffic, Environment, Emergency)
        ├── RiskSidebar.jsx           # filters, search, simulation controls, results
        ├── RiskMap.jsx               # map, building markers/extrusions, epicenter and circles
        └── BuildingDetailsPanel.jsx  # details of the selected building
```

## How it works

1. `App.jsx` opens the module that matches the current URL. Module paths are defined in `routing.js`; dashboard links and browser back/forward navigation keep the URL in sync.
2. On load it calls `GET {API_URL}/api/risk-buildings` (a non-list response is treated as empty) and `GET {API_URL}/api/epicenters`; the epicenter dropdown and map marker come from the latter (no hardcoded coordinates).
3. Filtering by sector and address is done in the browser. The risk distribution (RsI/RsII/RsIII percentages) of the filtered buildings is computed by the AI service through `POST {API_URL}/api/risk-stats` (debounced 300 ms).
4. "Simulate" sends `POST {API_URL}/api/simulations/earthquake` with `{ magnitude, epicenter }`. The returned buildings (with `impact_level`) replace the displayed ones and are recolored on the map; the epicenter and 50/100/150/200 km circles are drawn.

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `VITE_API_URL` | `http://localhost:5000` | Backend base URL. Read at **build time**, so changing it requires a rebuild |
| `VITE_MAPTILER_KEY` | - | MapTiler key for the map style (build time) |

## Running

Run the frontend routing and environment helper tests from this directory with `npm test`.

With Docker (from the repo root):

```bash
docker compose up -d --build frontend
# http://localhost:8080
```

Locally:

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

Other scripts:

```bash
npm run lint       # ESLint
npm run build      # production build into dist/
npm run preview    # serve the build locally
```

Docker build arg example:

```bash
docker build -f docker/Dockerfile --build-arg VITE_API_URL=https://api.example.com -t udt-frontend .
```

## Notes

- The MapTiler key for the map style is read from `VITE_MAPTILER_KEY` at build time (Compose maps it from `MAPTILER_API_KEY`).
- The Dockerfile copies explicit paths (`index.html`, `vite.config.js`, `public`, `src`); add new top-level files there if the build needs them.
