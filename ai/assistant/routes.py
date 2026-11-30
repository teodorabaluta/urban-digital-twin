from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from environment.model import simulate_environment
from seismic.impact import simulate_earthquake
from traffic.service import simulate_traffic

from . import facts as facts_module
from .llm import AssistantUnavailable, GeminiLLM, LLMClient, is_available
from .report import generate_report
from .templates import seismic_template

router = APIRouter(prefix="/assistant")


class Building(BaseModel):
    model_config = ConfigDict(extra="allow")

    latitude: float
    longitude: float
    risk_class: str | None = None
    year_built: Any = None


class EarthquakeReportRequest(BaseModel):
    magnitude: float = Field(default=7.0, ge=1, le=15)
    epicenter: str = "vrancea"
    lang: str = "en"
    buildings: list[Building]


class TrafficReportRequest(BaseModel):
    hour: int = Field(default=8, ge=0, le=23)
    restrictions: list[dict[str, Any]] = Field(default_factory=list, max_length=20)
    lang: str = "en"


class EnvironmentReportRequest(TrafficReportRequest):
    wind: dict[str, float] | None = None
    background: list[dict[str, Any]] | None = None


def get_llm() -> LLMClient:
    return GeminiLLM()


def _unavailable(error: AssistantUnavailable) -> HTTPException:
    return HTTPException(
        status_code=503, detail={"error": "assistant_unavailable", "reason": error.reason}
    )


@router.get("/status")
def status():
    return {"available": is_available()}


@router.post("/report/earthquake")
def earthquake_report(request: EarthquakeReportRequest, llm: LLMClient = Depends(get_llm)):
    result = simulate_earthquake(
        request.magnitude,
        request.epicenter,
        [building.model_dump() for building in request.buildings],
        request.lang,
    )
    try:
        return generate_report(
            "earthquake",
            facts_module.earthquake_facts(result),
            request.lang,
            llm,
            template=lambda: seismic_template(result["assessment"]),
        )
    except AssistantUnavailable as error:
        raise _unavailable(error)


@router.post("/report/traffic")
def traffic_report(request: TrafficReportRequest, llm: LLMClient = Depends(get_llm)):
    try:
        result = simulate_traffic(request.hour, restrictions=request.restrictions)
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error))
    try:
        return generate_report("traffic", facts_module.traffic_facts(result), request.lang, llm)
    except AssistantUnavailable as error:
        raise _unavailable(error)


@router.post("/report/environment")
def environment_report(request: EnvironmentReportRequest, llm: LLMClient = Depends(get_llm)):
    try:
        result = simulate_environment(
            request.hour, request.restrictions, request.wind, request.background
        )
    except FileNotFoundError as error:
        raise HTTPException(status_code=503, detail=str(error))
    try:
        return generate_report(
            "environment", facts_module.environment_facts(result), request.lang, llm
        )
    except AssistantUnavailable as error:
        raise _unavailable(error)
