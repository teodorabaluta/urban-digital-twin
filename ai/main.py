from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field

from impact import EPICENTERS, simulate_earthquake
from stats import get_risk_distribution

app = FastAPI(title="Urban Digital Twin AI", version="1.1.0")


class Building(BaseModel):
    # Extra fields (id, street, sector, ...) are passed through to the response
    model_config = ConfigDict(extra="allow")

    latitude: float
    longitude: float
    risk_class: str | None = None
    year_built: Any = None


class EarthquakeRequest(BaseModel):
    magnitude: float = Field(default=7.0, ge=1, le=15)
    epicenter: str = "vrancea"
    lang: str = "en"
    buildings: list[Building]


class RiskStatsRequest(BaseModel):
    risk_classes: list[str | None]


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/epicenters")
def epicenters():
    return [{"key": key, **epicenter} for key, epicenter in EPICENTERS.items()]


@app.post("/stats/risk-classes")
def risk_classes(request: RiskStatsRequest):
    return get_risk_distribution(request.risk_classes)


@app.post("/simulate/earthquake")
def earthquake(request: EarthquakeRequest):
    return simulate_earthquake(
        request.magnitude,
        request.epicenter,
        [building.model_dump() for building in request.buildings],
        request.lang,
    )
