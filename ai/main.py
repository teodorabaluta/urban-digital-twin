from typing import Any, Literal

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from assistant.routes import router as assistant_router
from seismic.clusters import (
    compute_zones, DEFAULT_MIN_BUILDINGS, DEFAULT_RADIUS_M, MAX_BUILDINGS, MIN_BUILDINGS_LIMITS, RADIUS_LIMITS,
)
from seismic.impact import EPICENTERS, simulate_earthquake
from seismic.stats import get_risk_distribution
from traffic.service import get_network, list_roads, simulate_traffic
from traffic.restrictions import select_section
from traffic.roadgraph import SelectionError
from environment.model import simulate_environment
from environment.eea_stations import get_station_data
from emergency.routing import intervention_routes
from emergency.vulnerability import vulnerability
from forecast.model import load_model, predict as predict_forecast

app = FastAPI(title="Urban Digital Twin AI", version="1.2.0")
app.include_router(assistant_router)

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


class EmergencyFacility(RoadPoint):
    id: str = Field(max_length=80)
    type: Literal["hospital", "fireStation"]
    emergencyDepartment: bool | None = None


class EmergencyRequest(BaseModel):
    facilities: list[EmergencyFacility] = Field(max_length=500)
    hour: int = Field(ge=0, le=23)


class EmergencyRoutesRequest(EmergencyRequest):
    destination: RoadPoint
    hospitalId: str | None = Field(default=None, max_length=80)
    fireStationId: str | None = Field(default=None, max_length=80)


class EmergencyGridRequest(EmergencyRequest):
    boundary: dict[str, Any]
    cellSizeM: int = Field(ge=250, le=1500)
    thresholds: tuple[float, float, float]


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


class ClusterBuilding(Building):
    # Coordinate validation is per building, so unusable points can be skipped.
    latitude: Any = None
    longitude: Any = None


class ClusterRequest(BaseModel):
    buildings: list[ClusterBuilding] = Field(max_length=MAX_BUILDINGS)
    radiusM: float = Field(default=DEFAULT_RADIUS_M, ge=RADIUS_LIMITS[0], le=RADIUS_LIMITS[1])
    minBuildings: int = Field(default=DEFAULT_MIN_BUILDINGS, ge=MIN_BUILDINGS_LIMITS[0], le=MIN_BUILDINGS_LIMITS[1])


class RiskStatsRequest(BaseModel):
    risk_classes: list[str | None]


class EnvironmentRequest(BaseModel):
    hour: int = Field(default=8, ge=0, le=23)
    restrictions: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    wind: dict[str, float] | None = None
    background: list[dict[str, Any]] | None = None


class ForecastRequest(BaseModel):
    hours: int = Field(default=48, ge=1, le=48)
    cams: list[dict[str, Any]] = Field(max_length=64)
    weather: list[dict[str, Any]] = Field(max_length=64)
    issuedAt: str | None = None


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


@app.post("/seismic/clusters")
def seismic_clusters(request: ClusterRequest):
    return compute_zones(
        [building.model_dump() for building in request.buildings],
        request.radiusM,
        request.minBuildings,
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


@app.post("/environment/simulate")
def environment_simulation(request: EnvironmentRequest):
    try:
        return simulate_environment(request.hour, request.restrictions, request.wind,
                                   request.background)
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error))


@app.get("/environment/stations")
def environment_stations():
    return get_station_data()


@app.post("/environment/forecast")
def environment_forecast(request: ForecastRequest):
    artifact = load_model()
    history = get_station_data(include_history=True).get("history", []) if artifact else []
    return predict_forecast(request.cams, request.weather, history, request.hours,
                            issued_at=request.issuedAt, artifact=artifact)


@app.post("/emergency/routes")
def emergency_routes(request: EmergencyRoutesRequest):
    try:
        return intervention_routes(
            get_network(), [facility.model_dump() for facility in request.facilities],
            request.destination.model_dump(), request.hour, request.hospitalId, request.fireStationId,
        )
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/emergency/vulnerability")
def emergency_vulnerability(request: EmergencyGridRequest):
    low, medium, high = request.thresholds
    if not 0 < low < medium < high <= 120:
        raise HTTPException(status_code=422, detail="Invalid accessibility thresholds")
    try:
        return vulnerability(
            get_network(), [facility.model_dump() for facility in request.facilities],
            request.boundary, request.hour, request.cellSizeM, request.thresholds,
        )
    except (FileNotFoundError, ValueError) as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
