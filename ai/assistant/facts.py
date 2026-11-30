"""Facts digests: every number the report may mention is computed here, in Python.

A digest is a flat dict of stable keys to scalars (int, float, str or None). The
LLM only phrases these values; the number guard rejects anything else.
"""

from collections import Counter
from statistics import median
from typing import Any

from seismic.impact import parse_year

Facts = dict[str, Any]

OLD_BUILDING_YEAR = 1940
TOP_SECTORS = 3
TOP_HOTSPOTS = 5
MAX_IMPACTS = 10
IMPACT_LEVELS = ("critical", "high", "moderate", "low", "unknown")
TRAFFIC_KEYS = (
    "averageSpeedKmh",
    "congestedKm",
    "congestedShare",
    "closedSegments",
    "estimatedTravelTimeHours",
)
PCT_KEYS = ("averageSpeedKmh", "congestedKm", "estimatedTravelTimeHours")
ENV_TRAFFIC_KEYS = ("averageSpeedKmh", "travelTimeHours", "congestedSegments")


def _pct(part: float, whole: float, digits: int = 1) -> float | None:
    return round(part / whole * 100, digits) if whole else None


def _diff(after: float, before: float, digits: int = 2) -> float:
    return round(after - before, digits)


def _yes_no(value: bool) -> str:
    return "yes" if value else "no"


def earthquake_facts(result: dict) -> Facts:
    summary = result["summary"]
    assessment = result["assessment"]
    buildings = result["buildings"]
    total = summary["total"]

    facts: Facts = {
        "scenario.magnitude": summary["magnitude"],
        "scenario.epicenter": summary["epicenter"],
        "scenario.impact_score": summary["impactScore"],
        "scenario.risk_level": assessment["riskLevel"],
        "buildings.total": total,
        "buildings.critical_share_pct": _pct(summary["critical"], total),
        "buildings.old_critical": assessment["oldCriticalBuildings"],
        "buildings.old_year_threshold": OLD_BUILDING_YEAR,
    }
    for level in IMPACT_LEVELS:
        facts[f"buildings.{level}"] = summary[level]

    distances = sorted(b["distance_km"] for b in buildings if b.get("distance_km") is not None)
    if distances:
        facts["distance_km.min"] = distances[0]
        facts["distance_km.median"] = round(median(distances), 1)
        facts["distance_km.max"] = distances[-1]

    for risk, count in sorted(Counter(b.get("normalized_risk") or "UNKNOWN" for b in buildings).items()):
        facts[f"buildings.risk_class.{risk.lower()}"] = count

    per_sector: dict[str, Counter] = {}
    for building in buildings:
        sector = building.get("sector")
        if sector and building.get("impact_level") in ("critical", "high"):
            per_sector.setdefault(sector, Counter())[building["impact_level"]] += 1
    ranked = sorted(per_sector.items(), key=lambda item: (-sum(item[1].values()), item[0]))
    for rank, (sector, counts) in enumerate(ranked[:TOP_SECTORS], 1):
        facts[f"sector.top{rank}.name"] = sector
        facts[f"sector.top{rank}.critical"] = counts["critical"]
        facts[f"sector.top{rank}.high"] = counts["high"]

    for rank, (sector, count) in enumerate(assessment["mostAffectedSectors"], 1):
        facts[f"sector.most_critical{rank}.name"] = sector
        facts[f"sector.most_critical{rank}.critical"] = count
    return facts


def _impact_facts(impacts: list[dict]) -> Facts:
    facts: Facts = {"scenario.restrictions_applied": len(impacts)}
    for index, impact in enumerate(impacts[:MAX_IMPACTS], 1):
        prefix = f"impact.{index}"
        facts[f"{prefix}.type"] = impact["type"]
        facts[f"{prefix}.length_m"] = impact.get("lengthM")
        facts[f"{prefix}.flow_vph"] = impact["flowVph"]
        facts[f"{prefix}.diverted_vph"] = impact["divertedVph"]
        facts[f"{prefix}.no_alternative"] = _yes_no(impact["noAlternative"])
        facts[f"{prefix}.detour_seconds"] = impact["detourSeconds"]
        facts[f"{prefix}.travel_time_before_s"] = impact["travelTimeBeforeS"]
        facts[f"{prefix}.travel_time_after_s"] = impact["travelTimeAfterS"]
    return facts


def _error_facts(errors: list[dict], key: str) -> Facts:
    facts: Facts = {key: len(errors)}
    if errors:
        facts[f"{key}_codes"] = ", ".join(sorted({str(error.get("code")) for error in errors}))
    return facts


def traffic_facts(result: dict) -> Facts:
    summary = result["summary"]
    baseline = result.get("baseline")
    facts: Facts = {
        "scenario.hour": result["hour"],
        "scenario.has_restrictions": _yes_no(baseline is not None),
        "scenario.restricted_length_m": result["restrictedLengthM"],
        "scenario.affected_road_segments": result["affectedRoadSegments"],
        "scenario.newly_congested_segments": result["newlyCongestedSegments"],
    }
    for key in TRAFFIC_KEYS:
        facts[f"traffic.after.{key}"] = summary[key]
        if baseline:
            facts[f"traffic.before.{key}"] = baseline[key]
            facts[f"traffic.change.{key}"] = _diff(summary[key], baseline[key])
            if key in PCT_KEYS:
                facts[f"traffic.change_pct.{key}"] = _pct(summary[key] - baseline[key], baseline[key])

    for rank, hotspot in enumerate(result["hotspots"][:TOP_HOTSPOTS], 1):
        facts[f"hotspot.{rank}.streets"] = ", ".join(hotspot["streets"])
        facts[f"hotspot.{rank}.congestion_score"] = hotspot["congestionScore"]
        facts[f"hotspot.{rank}.congested_km"] = hotspot["congestedKm"]

    facts.update(_impact_facts(result["impacts"]))
    facts.update(_error_facts(result["errors"], "scenario.restriction_errors"))
    return facts


def _largest_dispersion_cell(cells: list[dict]) -> dict | None:
    def magnitude(cell: dict) -> float:
        return max((abs(value) for value in cell["deltaUgM3"].values()), default=0.0)

    return max(cells, key=magnitude, default=None)


def environment_facts(result: dict) -> Facts:
    emissions = result["emissions"]
    traffic = result["traffic"]
    dispersion = result["dispersion"]
    facts: Facts = {"scenario.hour": result["hour"]}

    for pollutant, value in emissions["baselineGph"].items():
        facts[f"emissions.baseline_gph.{pollutant}"] = value
        facts[f"emissions.simulated_gph.{pollutant}"] = emissions["simulatedGph"].get(pollutant)
        facts[f"emissions.difference_gph.{pollutant}"] = emissions["differenceGph"].get(pollutant)
        facts[f"emissions.difference_pct.{pollutant}"] = emissions["differencePercent"].get(pollutant)

    for key in ENV_TRAFFIC_KEYS:
        before, after = traffic["baseline"][key], traffic["simulated"][key]
        facts[f"traffic.before.{key}"] = before
        facts[f"traffic.after.{key}"] = after
        facts[f"traffic.change.{key}"] = _diff(after, before)

    facts.update(_impact_facts(result["trafficImpacts"]))
    facts.update(_error_facts(result["restrictionErrors"], "scenario.restriction_errors"))

    facts["dispersion.available"] = _yes_no(dispersion["available"])
    if not dispersion["available"]:
        facts["dispersion.reason"] = dispersion.get("reason")
        return facts

    facts["dispersion.cells"] = len(dispersion["cells"])
    cell = _largest_dispersion_cell(dispersion["cells"])
    if cell:
        facts["dispersion.max_cell.lat"] = cell["lat"]
        facts["dispersion.max_cell.lon"] = cell["lon"]
        for pollutant, delta in cell["deltaUgM3"].items():
            facts[f"dispersion.max_cell.delta_ugm3.{pollutant}"] = delta
            facts[f"dispersion.max_cell.before_ugm3.{pollutant}"] = cell["beforeUgM3"].get(pollutant)
            facts[f"dispersion.max_cell.after_ugm3.{pollutant}"] = cell["afterUgM3"].get(pollutant)
    return facts


EMERGENCY_SERVICES = ("hospital", "fireStation")
EMERGENCY_CATEGORIES = ("good", "moderate", "high", "veryHigh", "inaccessible", "missing")


def emergency_facts(result: dict) -> Facts:
    facts: Facts = {"emergency.mode": result["mode"], "emergency.reference_hour": result["hour"]}
    if result["mode"] == "vulnerability":
        facts["emergency.metric"] = result["metric"]
        counts = result["counts"]
        total = sum(counts.get(category, 0) for category in EMERGENCY_CATEGORIES)
        facts["cells.total"] = total
        for category in EMERGENCY_CATEGORIES:
            count = counts.get(category, 0)
            facts[f"cells.{category}.count"] = count
            facts[f"cells.{category}.share_pct"] = _pct(count, total)
        for kind in EMERGENCY_SERVICES:
            if result["metric"] not in ("combined", kind):
                continue
            seconds = result["travelTimes"].get(kind, [])
            facts[f"access.{kind}.median_minutes"] = round(median(seconds) / 60, 1) if seconds else None
    else:
        for kind in EMERGENCY_SERVICES:
            route = result.get(kind) or {"status": "missing"}
            status = route["status"]
            if status == "available" and (route.get("seconds") is None or route.get("distanceM") is None):
                status = "missing"
            facts[f"route.{kind}.status"] = status
            if status == "available":
                facts[f"route.{kind}.minutes"] = round(route["seconds"] / 60, 1)
                facts[f"route.{kind}.distance_km"] = round(route["distanceM"] / 1000, 2)
    return facts


def render_digest(facts: Facts) -> str:
    return "\n".join(
        f"{key}: {'unavailable' if value is None else value}" for key, value in facts.items()
    )
