# UrbanFlow Azure deployment

The approved VM is running and [UrbanFlow is reachable over HTTPS](https://urbanflow-server.swedencentral.cloudapp.azure.com/). The first release is based on `cbbb05c41acd51c3fede5050530fffde81e8941a` plus the Azure deployment files and the backend runtime security update. On 6 December 2026, all 2,794 imported AMCCRS records had coordinates. Offline OpenStreetMap address matching supplied 2,018 coordinate pairs and MapTiler supplied the other 776.

## Architecture and operating cost

UrbanFlow runs on `urbanflow-server` in the `urbanflow-rg` resource group in **Sweden Central**. The `Standard_B2ats_v2` VM has 2 burstable vCPUs, 1 GiB RAM, 2 GiB swap, Ubuntu Server 24.04 LTS x86-64, Trusted Launch, and a 30 GiB Standard SSD LRS billed at the E4 tier. The attached Standard public IPv4 has an Azure DNS label. The network security group allows public TCP 80/443 and administrator SSH from one IPv4 address. The subscription's deployment policy permits Sweden Central, Switzerland North, Spain Central, Austria East and Germany West Central.

```mermaid
flowchart LR
    Browser -->|HTTPS| Caddy
    subgraph VM["Azure VM in Sweden Central"]
        Caddy -->|Static app| Frontend["React on nginx"]
        Caddy -->|API| Backend["Express"]
        Backend --> AI["FastAPI and tracked model"]
        Backend --> PG[("PostgreSQL on persistent Docker volume")]
    end
```

Sweden Central USD retail figures below use a 730-hour month. The portal reported the subscription active. Azure Education reported $91 available, 341 days remaining, expiry on 7 November 2027, and $0 in current-month costs. Recheck the exact free meters before provisioning.

| Resource | Monthly cost with eligible allowances | Retail exposure |
| --- | ---: | --- |
| B2ats v2 Linux compute | $0 | $7.10 at $0.00972/hour |
| One Standard SSD E4 | $2.40 plus disk operations | The image uses 30 GiB, within the 32 GiB tier |
| Standard public IPv4 | $3.65 | $0.005/hour |
| Internet egress | $0 in the standard first 100 GB/month allowance | $0.087/GB for the next tier from Europe |
| Caddy TLS, virtual network and network security group | $0 in additional service charges | The Azure-managed public DNS label is on the existing IP |
| PostgreSQL, image builds and rotated logs | $0 in additional Azure service charges | These run on the VM using its disk and compute. |
| **Expected total** | **About $6.05/month plus disk operations** | A 31-day month can raise the IP to $3.72. |

The E4 tier was chosen because the managed P6 disk meter has a different identifier from the published Premium Page Blob P6 meter in the free-benefit view. The E4 transaction meter is $0.002 per 10,000 operations at Sweden Central retail rates. At $6.05/month, $91 would mathematically cover about 15 months, past the 341-day credit expiry. Keep the Azure for Students spending limit enabled and track free-meter usage separately from retail prices. Verify actual charges after the billing reporting delay.

### Scale-to-zero option

If the free VM cannot be validated, use Azure Static Web Apps Free, two Azure Container Apps on the Consumption profile (Node.js 0.25 vCPU/0.5 GiB and Python 0.5 vCPU/1 GiB), PostgreSQL Flexible Server B1ms (1 vCPU, 2 GiB and 32 GiB storage), and the included Standard Azure Container Registry. Store backups and any data/model packages that need independent persistence in a private Azure Blob container. Use the platform HTTPS endpoint and internal ingress for Python. Use HTTPS and restricted access for the database, and verify workable network controls and regional availability before accepting this design. Deploy the static bundle manually and set the frontend API URL and backend CORS to the corresponding Azure domains.

At around 60 hours per month with both app replicas provisioned, the combined 45 vCPU-hours and 90 GiB-hours fit the monthly Container Apps allowance. The request allowance is 2 million per month for the subscription. At 90 such hours, compute and RAM cost about $1.89 in Sweden Central before request or networking overages. Billable replica lifetimes include time spent running around requests, and keeping minimum replicas at zero introduces cold starts. Managed PostgreSQL and ACR would be $0 within the verified offer. Static Web Apps Free includes 100 GB of monthly bandwidth. Separate AI and database resources, image publishing and more extensive routing/network changes make this option less direct than the existing Compose deployment. App Service F1 has shared CPU quotas that could interrupt the analysis workload.

## Application and data

- React is built by Vite and served by nginx. Preserve SPA fallback and configure the public deployment to send `/api/` to Express on the same origin.
- Express uses Node.js 22, and the AI service uses Python 3.12 with FastAPI, PyArrow, scikit-learn, Shapely and NumPy. Keep one AI worker on a small VM. Add 1–2 GiB of swap for short peaks. Build or package images outside the VM when needed to avoid concurrent builds competing for its 1 GiB RAM.
- PostgreSQL 16 uses the named `db-data` volume. Preserve that volume across restarts and deployments. Export existing data with `pg_dump`, verify the dump and restore into a fresh target before switching traffic. Keep existing data until the migration is verified.
- The repository includes about 2.13 MiB of application source data (including OSM roads), 15.31 MiB of historical CAMS/EEA files and 2.27 MiB of versioned model artifacts. The AI service mounts `models/` read-only. Keep model version and metrics with each release. The current model is experimental on the available validation data.
- The local Python benchmark used the road extract, model and a 2,749-cell vulnerability calculation with representative test inputs. It peaked at 233 MiB on Windows. On the small VM, build service images sequentially. Review peak RAM and swap during concurrent user traffic. Track disk use from Docker layers and retained releases.
- Live integration still fetches data from Open-Meteo/CAMS, EEA and OpenStreetMap/Overpass, with MapTiler, TomTom and Gemini where configured. Keep `DB_PASSWORD`, `MAPTILER_API_KEY`, `TOMTOM_API_KEY` and `GEMINI_API_KEY` in protected settings, and use `CAMS_ADS_KEY` only for authenticated historical collection. A MapTiler browser key is included in the frontend bundle, so restrict its allowed origins. Set `VITE_API_URL` at build time, `CORS_ORIGINS` for the public origin as needed, and keep AI and database addresses internal.

## Deployment, verification and recovery

- The VM uses SSH key authentication with the `urbanflowadmin` account. The dedicated client key stays outside the repository. Verify the host key against the public key returned by Azure Portal Run Command before the first SSH connection. Update the SSH source rule if the administrator's network changes. Keep PostgreSQL, Python and the direct Express port off public interfaces. Caddy uses the public IP's DNS label and renews its public certificate automatically.
- Run [the bootstrap script](deploy/azure/bootstrap.sh) as root on the Azure VM. It installs Docker Engine, Compose and Git, enables Docker at boot, and configures 2 GiB of swap. Prepare and validate the production proxy, environment and persistent volume before starting the application.
- The [Azure deployment workflow](.github/workflows/deploy-azure.yml) uses `workflow_dispatch` and serializes deployments. GitHub requires the workflow on the default branch before manual dispatch is available. In GitHub **Settings → Environments**, a repository administrator creates `azure-production`, selects **Selected branches and tags**, and adds `main` and `feature/azure-deployment` if both branches should be able to deploy. Under **Environment variables**, set `AZURE_CLIENT_ID` and `AZURE_TENANT_ID` from the managed identity's Azure Overview, `AZURE_SUBSCRIPTION_ID` from Azure for Students, `AZURE_RESOURCE_GROUP=urbanflow-rg`, and `AZURE_VM_NAME=urbanflow-server`.
- Azure has the user-assigned managed identity `urbanflow-github-deploy` and its verified federated credential `github-azure-production`. The credential matches the GitHub issuer `https://token.actions.githubusercontent.com`, the repository's legacy subject `repo:teodorabaluta/urban-digital-twin:environment:azure-production`, and audience `api://AzureADTokenExchange`. The custom role `UrbanFlow VM Deployment` permits virtual machine read and Run Command. Assign it to the managed identity at the `urbanflow-server` VM scope after the GitHub environment restrictions are in place, then validate the workflow manually. Run Command executes scripts as root on the VM. Keep database and provider secrets on the VM in `/opt/urbanflow/shared/.env` with mode 0600.
- The VM release command checks out the selected commit into `/opt/urbanflow/releases/<sha>`, uses `compose.azure.yml`, and retains the persistent Compose project `urbanflow`. It builds one image at a time, reapplies the idempotent schema, checks the backend and updates the current release symlink after startup. Git history and retained releases include the trackable models and environmental datasets. Before promotion, keep a separate database backup if a change requires a migration beyond the startup schema.
- The repository has no scheduled collection or retraining workflow. Archive collection and model retraining run on demand with the commands in [ai/README.md](ai/README.md). Run those separately from the hosting workload and package validated datasets and models for manual release.
- Verify public HTTPS, all four application flows, database connectivity and persistence after a reboot, external integrations, and load and disk usage. Review Azure cost by resource and free-meter consumption after reporting catches up.
- The initial Azure database dump is `/opt/urbanflow/backups/initial-csv.pgcustom`, readable only by root. Its archive contents were verified with `pg_restore --list`. This backup shares the VM disk. Keep a verified copy outside the VM on Azure Blob when independent backup storage is configured within the approved cost. Keep a previous application release and model package for rollback.
- To migrate the local geocoded database, create a custom-format dump inside the local PostgreSQL container and copy it out with `docker compose cp`. Transfer the archive to the verified Azure SSH host. Restore it into a new PostgreSQL database using `pg_restore --exit-on-error --no-owner --no-acl`. Verify total rows, geocoded rows and representative coordinates, then switch `DB_NAME` in the protected Azure environment and recreate the backend. Retain the source database and existing Azure database through verification.
- If Azure reports `NotAvailableForSubscription`, inspect the deployment activity log, policy assignments, SKU region and zone availability, and both regional and family vCPU quotas. If a browser flow fails after deployment, check the SPA route, same-origin API proxy, container health, logs, database connectivity and provider keys.
- Azure Portal **Stop** should leave the VM **Stopped (deallocated)** to stop compute charges. Disks and an allocated public IPv4 can remain billable. Export and verify the data before separately approving deletion of the resource group or any persistent resource.

## Risk building coordinates

The risk building list, earthquake simulation and priority zones use geocoded records. The AMCCRS CSV includes addresses, so the import must be followed by a coordinate migration or geocoding.

The 6 December 2026 backfill used OSM data from 5 December 2026 at 21:22 UTC, followed by MapTiler for the remaining rows. The pre-update backups are retained under `/opt/urbanflow/backups/` with the prefixes `risk-before-osm.` and `risk-before-maptiler.`.

To backfill coordinates offline, download the timestamped [Romania PBF from Geofabrik](https://download.geofabrik.de/europe/romania.html). With `osmium` installed in a Python environment, run `python backend/scripts/risk-buildings/extractOsmAddresses.py <input.osm.pbf> <addresses.json>`. Copy the address JSON to the server and make it available to the backend container. This derived file contains street names, house numbers and node or building-center coordinates. Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0, via Geofabrik.

With `OSM_SNAPSHOT_DIR` configured and the emergency snapshot present, run `node scripts/risk-buildings/matchOsmAddresses.js <addresses.json>` in the backend container for a preview. Back up `risk_buildings` before rerunning with `--apply`. The script preserves existing coordinates and IDs, skips conflicting matches and reports how many records it updated. Check `/api/risk-buildings` and run a simulation through the public site afterward.

For MapTiler geocoding on Azure, back up `risk_buildings` and run `docker exec urbanflow-backend-1 sh -c 'export MAPTILER_ORIGIN="$CORS_ORIGINS"; npm run geocode'`. The MapTiler key used by the backend must allow the Azure hostname. The script processes records with missing coordinates and accepts the first candidate inside the configured Bucharest bounds. Its `success` status does not establish an exact house-number match.

## OpenStreetMap snapshots

Azure Compose mounts `/opt/urbanflow/shared/osm-data` read-only into the backend. Set `URBANFLOW_OSM_DIR` in the Azure environment to override the host directory. The two snapshot files persist across deployments and VM restarts. They contain OpenStreetMap data and its source date. Overpass is queried only when the corresponding snapshot is absent.

Refresh on demand from a checkout using `node backend/scripts/osm/refreshSnapshots.js <output-directory> <Overpass-interpreter-URL>`. Choose a published [Overpass instance](https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances) that permits this use. The command validates both responses before writing `green-spaces.json` and `emergency-facilities.json`. Keep the prior copies and publish the new files to the mounted directory using atomic renames. Cached results refresh within six hours. Restart the backend for immediate verification of both API endpoints.

## Validation and known limitations

- The cloud release served all four module pages over HTTPS. Public checks returned HTTP 200 for backend health, road data, a TomTom tile, EEA station data, Open-Meteo air-quality data, the forecast endpoint and the report-service status. The tracked forecast model loaded on the VM. The November model remains experimental.
- A controlled guest reboot changed the boot ID. Public HTTPS returned successfully afterward and PostgreSQL retained all 2,794 imported records.
- If MapTiler returns HTTP 403, check that the browser key allows the production hostname. The green-space overlay, emergency facilities and their derived accessibility calculations use the OSM snapshots when available.
- The lint and production frontend build, 19 frontend tests, 20 backend tests, 51 Python tests and Azure Compose configuration checks passed. The patched backend image reported zero vulnerabilities in its production npm dependency audit.
- Sample during validation: the AI container used 178 MiB and the backend 15 MiB. The host reported 475 MiB of available RAM, 467 MiB of swap in use and 6.9 GiB used on the 29 GiB filesystem. These are point-in-time measurements.

Official references: [Azure for Students](https://azure.microsoft.com/en-us/free/students/), [student storage benefits](https://azureforeducation.microsoft.com/en-us/Student), [spending limit](https://learn.microsoft.com/en-us/azure/cost-management-billing/manage/spending-limit), [Retail Prices API](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices), [internet bandwidth](https://azure.microsoft.com/en-us/pricing/details/bandwidth/), [Container Apps billing](https://learn.microsoft.com/en-us/azure/container-apps/billing), [Static Web Apps limits](https://learn.microsoft.com/en-us/azure/static-web-apps/quotas).
