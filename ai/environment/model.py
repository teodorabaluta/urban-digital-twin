"""Transparent traffic-emission and screening dispersion estimates.

Emission factors are a configurable Tier 1 passenger-car proxy based on the
EMEP/EEA 2023 road-transport chapter (Update 2024), plus the 2025 non-exhaust
road-wear guidebook. The traffic model has no measured counts or fleet mix.
Concentrations are incremental screening estimates on provider grid points;
they are not observations or a regulatory dispersion model.
"""

from __future__ import annotations

import math
from typing import Any

from traffic.service import get_network
from traffic.restrictions import run_simulation

GUIDEBOOK_URL = "https://www.eea.europa.eu/en/analysis/publications/emep-eea-guidebook-2023"
ROAD_TRANSPORT_URL = "https://copert.emisia.com/wp-content/uploads/2024/07/1.A.3.b.i-iv-Road-transport-2024.pdf"
NON_EXHAUST_URL = "https://copert.emisia.com/wp-content/uploads/2025/10/1.A.3.b.vi-vii-Road-tyre-and-brake-wear-2025.pdf"
EPA_GAUSSIAN_URL = "https://www.epa.gov/system/files/documents/2022-05/402-r-00-004.pdf"

# Passenger-car Tier 1 fuel use (g/km) and factors (g/kg fuel), EMEP/EEA 2024.
# Fleet mix is configured here because the existing model has no vehicle classes.
FLEET = {"pc_petrol": 0.54, "pc_diesel": 0.36, "lcv_diesel": 0.08, "hdv_diesel": 0.02}
FUEL_G_KM = {"pc_petrol": 61.9, "pc_diesel": 56.8, "lcv_diesel": 79.0, "hdv_diesel": 216.8}
FACTORS_G_KG = {
    "NOx": {"pc_petrol": 3.98, "pc_diesel": 11.77, "lcv_diesel": 13.48, "hdv_diesel": 25.95},
    "CO": {"pc_petrol": 48.36, "pc_diesel": 2.41, "lcv_diesel": 6.81, "hdv_diesel": 6.10},
    # Table 3-6 mean Tier 1 PM factors (g/kg fuel).
    "PM exhaust": {"pc_petrol": 0.02, "pc_diesel": 0.78, "lcv_diesel": 1.22, "hdv_diesel": 0.55},
}
CO2_G_KG_FUEL = {"pc_petrol": 3168.0, "pc_diesel": 3180.0, "lcv_diesel": 3180.0, "hdv_diesel": 3180.0}
# Tier 1 non-exhaust PM10/PM2.5 factors in g/km, PC proxy from EMEP/EEA 2025.
WEAR_G_KM = {"PM10": 0.0259, "PM2.5": 0.0146}
FUEL_SPEED_REFERENCE_KMH = 50.0
FUEL_SPEED_CURVATURE = 0.00008


def _clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def emission_factors(speed_kmh: float) -> dict[str, float]:
    """Return weighted g/vehicle-km, using a documented fleet assumption.

    Exhaust Tier 1 factors are fuel based. PM wear applies the guidebook's
    speed correction to a passenger-car proxy; the 4-class fleet composition
    itself is configurable and intentionally surfaced in every response.
    """
    result: dict[str, float] = {}
    for pollutant, factors in FACTORS_G_KG.items():
        result[pollutant] = sum(
            FLEET[vehicle] * FUEL_G_KM[vehicle] / 1000 * factors[vehicle]
            for vehicle in FLEET
        )
    result["CO2"] = sum(
        FLEET[vehicle] * FUEL_G_KM[vehicle] / 1000 * CO2_G_KG_FUEL[vehicle]
        for vehicle in FLEET
    )
    speed = _clamp(speed_kmh, 5, 130)
    # Transparent U-shaped fuel/emission response around urban cruise speed.
    # It is a configurable screening assumption, not a local COPERT calibration.
    speed_factor = 1 + FUEL_SPEED_CURVATURE * (speed - FUEL_SPEED_REFERENCE_KMH) ** 2
    exhaust_pm = result.pop("PM exhaust")
    for pollutant in ("NOx", "CO", "CO2"):
        result[pollutant] *= speed_factor
    exhaust_pm *= speed_factor
    st = 1.39 if speed < 40 else (-0.00974 * speed + 1.78 if speed <= 90 else 0.902)
    sb = 1.67 if speed < 40 else (-0.027 * speed + 2.75 if speed <= 95 else 0.185)
    # Vehicle wear is given a speed response; road-surface wear is represented
    # by the speed-independent remainder of the Tier 1 total.
    # Guidebook exhaust PM is reported as total PM; conservatively count it in
    # both PM10 and PM2.5 (PM2.5 is a subset of PM10).
    result["PM10"] = exhaust_pm + 0.014 * st + 0.007 * sb + 0.0049
    result["PM2.5"] = exhaust_pm + 0.006 * st + 0.003 * sb + 0.0056
    return result


def calculate_emissions(network, loads: list[float], speeds: list[float]) -> tuple[list[dict], dict[str, float]]:
    roads, totals = [], {}
    for index, segment in enumerate(network.segments):
        flow = max(0.0, float(loads[index]))
        speed = max(1.0, float(speeds[index]))
        length_km = segment.length_m / 1000
        factors = emission_factors(speed)
        emissions = {pollutant: flow * length_km * factor for pollutant, factor in factors.items()}
        roads.append({"id": segment.id, "name": segment.name,
                      "lengthM": segment.length_m,
                      "flowVph": round(flow, 1), "speedKmh": round(speed, 1),
                      "congestionLevel": None, "emissionsGph": {k: round(v, 4) for k, v in emissions.items()}})
        for pollutant, value in emissions.items():
            totals[pollutant] = totals.get(pollutant, 0.0) + value
    return roads, {key: round(value, 2) for key, value in totals.items()}


def _wind_components(wind: dict[str, float]) -> tuple[float, float, float]:
    speed = float(wind["speedKmh"]) / 3.6
    # Meteorological direction indicates where wind comes from.
    downwind = math.radians((float(wind["directionDeg"]) + 180) % 360)
    return speed, math.sin(downwind), math.cos(downwind)


def _local_xy(origin: tuple[float, float], point: tuple[float, float]) -> tuple[float, float]:
    lat0 = math.radians(origin[0])
    return ((point[1] - origin[1]) * 111320 * math.cos(lat0),
            (point[0] - origin[0]) * 111320)


def dispersion_delta(roads_before: list[dict], roads_after: list[dict], receptors: list[dict], wind: dict | None) -> dict:
    """Apply a neutral-class ground-level Gaussian screening plume per road.

    EPA Gaussian equation uses Q/(pi*u*sy*sz) at ground level including the
    reflected plume term. Stability D screening sigmas are simple urban
    distance functions. Only the emissions *difference* is dispersed to avoid
    double-counting traffic already represented in the CAMS background.
    """
    if not wind or wind.get("speedKmh", 0) < 3:
        return {"available": False, "reason": "wind_missing_or_too_calm", "cells": []}
    wind_ms, down_east, down_north = _wind_components(wind)
    if wind_ms < 0.5:
        return {"available": False, "reason": "wind_missing_or_too_calm", "cells": []}
    after_by_id = {road["id"]: road for road in roads_after}
    outputs = []
    for receptor in receptors:
        pollutant_deltas = {"PM2.5": 0.0, "PM10": 0.0}
        for road in roads_before:
            changed = after_by_id.get(road["id"], {})
            origin = road.get("mid")
            if origin is None:
                coords = road.get("coords", [])
                if not coords:
                    continue
                origin = coords[len(coords) // 2]
            dx, dy = _local_xy((float(origin[0]), float(origin[1])),
                               (float(receptor["lat"]), float(receptor["lon"])))
            along = dx * down_east + dy * down_north
            if along < 50 or along > 8000:
                continue
            cross = abs(dx * down_north - dy * down_east)
            sigma_y = max(20.0, 0.32 * along / math.sqrt(1 + 0.0004 * along))
            sigma_z = max(12.0, 0.24 * along * math.sqrt(1 + 0.001 * along))
            kernel = math.exp(-0.5 * (cross / sigma_y) ** 2) / (math.pi * wind_ms * sigma_y * sigma_z)
            for pollutant in pollutant_deltas:
                before = road["emissionsGph"].get(pollutant, 0.0) / 3600
                after = changed.get("emissionsGph", {}).get(pollutant, 0.0) / 3600
                pollutant_deltas[pollutant] += (after - before) * kernel * 1e6
        background = receptor.get("background", {})
        outputs.append({"lat": receptor["lat"], "lon": receptor["lon"],
                        "deltaUgM3": {key: round(value, 5) for key, value in pollutant_deltas.items()},
                        "beforeUgM3": {key: background.get(key) for key in pollutant_deltas},
                        "afterUgM3": {key: None if background.get(key) is None else round(background[key] + pollutant_deltas[key], 5)
                                       for key in pollutant_deltas}})
    return {"available": True, "method": "steady Gaussian screening plume, neutral stability D, ground reflection",
            "cells": outputs, "limitations": ["screening model, not regulatory dispersion modelling",
                "fixed urban neutral stability, flat terrain, no chemistry or deposition",
                "input traffic and fleet composition are modelled assumptions",
                "displayed only at the approximately 11 km CAMS provider grid"]}


def simulate_environment(hour: int, restrictions: list[dict[str, Any]], wind: dict | None,
                         background: list[dict] | None) -> dict:
    network = get_network()
    baseline = network.baseline(hour)
    after_result, errors = run_simulation(network, hour, restrictions)
    before_roads, before_totals = calculate_emissions(network, baseline["load"], baseline["speed"])
    after_roads, after_totals = calculate_emissions(network, after_result["load"], after_result["speed"])
    for index, road in enumerate(before_roads):
        road["congestionLevel"] = baseline["level"][index]
        after_roads[index]["congestionLevel"] = after_result["level"][index]
    differences = {key: round(after_totals.get(key, 0) - value, 2) for key, value in before_totals.items()}
    percent = {key: round(differences[key] / before_totals[key] * 100, 2) if before_totals.get(key) else 0
               for key in differences}
    dispersion_sources = [
        {**road, "mid": segment.mid}
        for road, segment in zip(before_roads, network.segments, strict=True)
    ]
    dispersion = dispersion_delta(dispersion_sources, after_roads, background or [], wind)
    return {
        "hour": hour, "mode": "modelled estimate", "traffic": {"baseline": network_summary(network, baseline["speed"], baseline["level"]),
            "simulated": network_summary(network, after_result["speed"], after_result["level"])},
        "emissions": {"baselineGph": before_totals, "simulatedGph": after_totals,
                      "differenceGph": differences, "differencePercent": percent},
        "roadEmissions": after_roads, "baselineRoadEmissions": before_roads, "dispersion": dispersion,
        "trafficImpacts": after_result.get("impacts", []), "restrictionErrors": errors,
        "methodology": {"equation": "E = Q × L × EF(v)", "fleetShares": FLEET,
            "factors": "EMEP/EEA Tier 1 exhaust proxy, screening U-shaped speed correction, speed-corrected non-exhaust PM",
            "sources": [ROAD_TRANSPORT_URL, NON_EXHAUST_URL, GUIDEBOOK_URL, EPA_GAUSSIAN_URL],
            "trafficFlowIsMeasured": False, "dispersionUsesEmissionDifferenceOnly": True},
    }


def network_summary(network, speed, level) -> dict:
    open_rows = [(segment.length_m, speed[i]) for i, segment in enumerate(network.segments) if level[i] < 4]
    length = sum(item[0] for item in open_rows)
    return {"averageSpeedKmh": round(sum(distance * value for distance, value in open_rows) / length, 2) if length else 0,
            "travelTimeHours": round(sum(distance / 1000 / max(value, 1) for distance, value in open_rows), 2),
            "congestedSegments": sum(value >= 2 for value in level), "roadSegments": len(level)}
