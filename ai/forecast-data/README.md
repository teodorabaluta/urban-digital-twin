# Bucharest particulate forecast training data

This snapshot supports the November 2026 PM2.5 and PM10 experiment.
On approximately one month of available data, the full correction pipeline's model did not outperform raw CAMS across both pollutants and remains experimental.

| Files | Contents |
| --- | --- |
| `archive-snapshots/*.parquet` | 26 daily CAMS and weather forecast pairs for 1–26 November 2026. The files preserve UTC forecast origins, hourly valid times and Bucharest grid coordinates. |
| `eea/dataset-1/*.parquet` | Hourly provisional EEA observations selected for seven Bucharest stations, including the late-October lookback. The records include station coordinates and reporting times. Available measurements end on 23 November 2026. |
| `archive-dataset.parquet` | 9,112 eligible examples after joining the forecasts and observations and applying quality checks. |
| `snapshots/*.parquet` | The 30 November 2026 as-issued snapshot used to verify model inference. |
| `training-report.json` | The experimental model's chronological evaluation. |
| `ads-format-sample.zip`, `ads-batch-format.zip` | Original CAMS NetCDF archives used to check the single-run and grouped-download formats. |
| `eea-provider-sample.zip` | Original Romanian EEA E2a provider sample used to check the Parquet schema and reporting timestamps. |
| `eea-station-metadata.tsv` | Original station and sampling-point catalogue from the [EEA Download Service](https://ereporting.blob.core.windows.net/downloadservice/metadata.csv). |
| `eea-station-derived.parquet` | Original annual EEA-derived data from which station coordinates were read. [European Environment Agency and Johannes Heisig, CC BY 4.0](https://zenodo.org/records/17085064) |
| `../../models/` | The two Joblib artifacts and serving manifest for experimental model `20261130T013007Z-bf014844`. |

## Sources

- Copernicus Atmosphere Monitoring Service (CAMS) European Air Quality Forecasts were subset to the Bucharest grid and converted to Parquet. UrbanFlow's corrected estimates are independent. [Dataset DOI](https://doi.org/10.24381/a4005cee) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Weather inputs use ECMWF IFS via Open-Meteo Single Runs. The inference snapshot uses Open-Meteo's Weather and Air Quality APIs. The selected grid and variables were converted to Parquet. [Single Runs documentation](https://open-meteo.com/en/docs/single-runs-api) · [Open-Meteo licence](https://open-meteo.com/en/license)
- Air-quality station values are provisional E2a submissions compiled by the European Environment Agency. UrbanFlow filtered the observations to Bucharest, joined station coordinates by ID and kept the original reporting times when provided. [EEA dataset and licence](https://sdi.eea.europa.eu/catalogue/datahub/api/records/fe809728-9cec-41c0-a9be-3a8f04600974/formatters/xsl-view?approved=true&language=eng&output=pdf) · [Station coordinate reference](https://doi.org/10.5281/zenodo.14513586)
