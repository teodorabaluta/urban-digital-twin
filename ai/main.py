from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from impact import EPICENTERS, simulate_earthquake
from stats import get_risk_distribution
from traffic import get_network, list_roads, simulate_traffic
from restrictions import select_section
from roadgraph import SelectionError

app = FastAPI(title="Urban Digital Twin AI", version="1.2.0")


class Zone(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    radius_m: float = Field(gt=0, le=5000)


class SpeedZone(Zone):
    max_speed: int = Field(ge=10, le=130)


class TrafficRequest(BaseModel):
    hour: int = Field(default=8, ge=0, le=23)
    closures: list[Zone] = Field(default_factory=list, max_length=20)
    speed_zones: list[SpeedZone] = Field(default_factory=list, max_length=20)
    restrictions: list[dict[str, Any]] = Field(default_factory=list, max_length=20)


class RoadPoint(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class SectionRequest(BaseModel):
    a: RoadPoint
    b: RoadPoint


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


@app.get("/traffic/roads")
def traffic_roads():
    try:
        return list_roads()
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error))


@app.post("/traffic/state")
def traffic_state(request: TrafficRequest):
    try:
        return simulate_traffic(
            request.hour,
            restrictions=request.restrictions,
            closures=[zone.model_dump() for zone in request.closures],
            speed_zones=[zone.model_dump() for zone in request.speed_zones],
        )
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error))


@app.post("/traffic/section")
def traffic_section(request: SectionRequest):
    try:
        return select_section(get_network(), request.a.model_dump(), request.b.model_dump())
    except SelectionError as error:
        raise HTTPException(status_code=422, detail={"code": error.code})
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error))
