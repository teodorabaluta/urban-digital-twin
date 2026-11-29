from typing import Any

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field

from impact import simulate_earthquake

app = FastAPI(title="Urban Digital Twin AI", version="1.0.0")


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
    buildings: list[Building]


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/simulate/earthquake")
def earthquake(request: EarthquakeRequest):
    return simulate_earthquake(
        request.magnitude,
        request.epicenter,
        [building.model_dump() for building in request.buildings],
    )
