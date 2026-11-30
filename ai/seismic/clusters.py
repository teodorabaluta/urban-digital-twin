"""Spatial grouping of geocoded buildings and a heuristic ranking of the groups."""

from collections import Counter, defaultdict
from math import cos, isfinite, radians
from statistics import fmean, median
from typing import Any

import numpy as np
from shapely.affinity import scale
from shapely.geometry import MultiPoint, mapping
from sklearn.cluster import DBSCAN

from seismic.impact import normalize_risk_class

EARTH_RADIUS_M = 6_371_000
HULL_BUFFER_M = 40
DEFAULT_RADIUS_M = 200
DEFAULT_MIN_BUILDINGS = 5
RADIUS_LIMITS = (50, 1000)
MIN_BUILDINGS_LIMITS = (2, 50)
MAX_BUILDINGS = 20_000
TOP_SECTORS = 3
OLD_BUILDING_YEAR = 1940
RISK_WEIGHTS = {"HIGH": 4, "MEDIUM": 3, "LOW": 2, "UNKNOWN": 1, "SAFE": 0.5}
AGE_FACTORS = ((OLD_BUILDING_YEAR, 1.5), (1977, 1.25))
DEFAULT_AGE_FACTOR = 1.0


def _number(value: Any) -> float | None:
    if not isinstance(value, (str, int, float)) or isinstance(value, bool):
        return None
    try:
        number = float(value)
    except (ValueError, OverflowError):
        return None
    return number if isfinite(number) else None


def _coordinates(building: dict[str, Any]) -> tuple[float, float] | None:
    lat, lon = (_number(building.get(key)) for key in ("latitude", "longitude"))
    if lat is None or lon is None or abs(lat) > 90 or abs(lon) > 180:
        return None
    return lat, lon


def _hull(points: list[tuple[float, float]], lat: float, lon: float) -> dict[str, Any]:
    # Local metre scale for Bucharest. Buffer after projecting, including point and line hulls.
    lat_scale = radians(1) * EARTH_RADIUS_M
    lon_scale = lat_scale * max(cos(radians(lat)), 1e-6)
    origin = (lon, lat)
    hull = MultiPoint([(x, y) for y, x in points]).convex_hull
    buffered = scale(hull, lon_scale, lat_scale, origin=origin).buffer(HULL_BUFFER_M)
    return mapping(scale(buffered, 1 / lon_scale, 1 / lat_scale, origin=origin))


def _zone(zone_id: int, records: list[tuple[tuple[float, float], dict[str, Any]]]) -> dict[str, Any]:
    points, buildings = zip(*records, strict=True)
    lat, lon = map(fmean, zip(*points, strict=True))
    risk_counts = dict.fromkeys(RISK_WEIGHTS, 0)
    years, apartment_values = [], []
    sectors: Counter[str] = Counter()
    score = 0.0
    for building in buildings:
        risk = normalize_risk_class(building.get("risk_class"))
        risk_counts[risk] += 1
        year = _number(building.get("year_built"))
        age_factor = DEFAULT_AGE_FACTOR
        if year is not None and year > 0 and year.is_integer():
            years.append(year)
            age_factor = next((factor for cutoff, factor in AGE_FACTORS if year < cutoff), DEFAULT_AGE_FACTOR)
        # The score sums explicit risk and age weights for planning. No parameters are learned.
        score += RISK_WEIGHTS[risk] * age_factor

        sector = building.get("sector")
        if isinstance(sector, str) and sector.strip():
            sectors[sector.strip()] += 1
        apartments = _number(building.get("apartments"))
        if apartments is not None and apartments >= 0 and apartments.is_integer():
            apartment_values.append(int(apartments))

    stats = {
        "riskCounts": risk_counts,
        "averageYearBuilt": round(fmean(years), 1) if years else None,
        "medianYearBuilt": median(years) if years else None,
        "builtBefore1940": sum(year < OLD_BUILDING_YEAR for year in years),
        "topSectors": [
            {"sector": sector, "count": count}
            for sector, count in sorted(sectors.items(), key=lambda item: (-item[1], item[0]))[:TOP_SECTORS]
        ],
    }
    if any("apartments" in building for building in buildings):
        stats["apartmentCount"] = sum(apartment_values) if apartment_values else None
    return {
        "id": zone_id,
        "buildingCount": len(buildings),
        "centroid": {"latitude": lat, "longitude": lon},
        "polygon": _hull(list(points), lat, lon),
        "buildingIds": [building["id"] for building in buildings if building.get("id") is not None],
        "stats": stats,
        "score": score,
    }


def compute_zones(buildings: list[dict[str, Any]], radius_m: float, min_buildings: int) -> dict[str, Any]:
    """Group buildings at the chosen scale and rank the spatial groups."""
    if not RADIUS_LIMITS[0] <= radius_m <= RADIUS_LIMITS[1]:
        raise ValueError("radius_m must be between 50 and 1000")
    if not isinstance(min_buildings, int) or not MIN_BUILDINGS_LIMITS[0] <= min_buildings <= MIN_BUILDINGS_LIMITS[1]:
        raise ValueError("min_buildings must be an integer between 2 and 50")
    if len(buildings) > MAX_BUILDINGS:
        raise ValueError("at most 20000 buildings are allowed")

    records = [(point, building) for building in buildings if (point := _coordinates(building)) is not None]
    # The input order can decide which cluster gets an ambiguous border point.
    records.sort(key=lambda record: (record[0], str(record[1].get("id", ""))))
    groups: dict[int, list[tuple[tuple[float, float], dict[str, Any]]]] = defaultdict(list)
    if len(records) >= min_buildings:
        labels = DBSCAN(
            eps=radius_m / EARTH_RADIUS_M, min_samples=min_buildings,
            metric="haversine", algorithm="ball_tree",
        ).fit_predict(np.radians([point for point, _ in records]))
        for label, record in zip(labels, records, strict=True):
            if label != -1:
                groups[int(label)].append(record)

    zones = [_zone(label + 1, members) for label, members in groups.items()]
    zones.sort(key=lambda zone: (-zone["score"], -zone["buildingCount"], zone["id"]))
    clustered = sum(zone["buildingCount"] for zone in zones)
    for rank, zone in enumerate(zones, 1):
        zone["rank"] = rank
    return {
        "zones": zones,
        "noiseCount": len(records) - clustered,
        "totalBuildings": len(records),
        "clusteredBuildings": clustered,
        "params": {"radiusM": radius_m, "minBuildings": min_buildings},
        "method": {"algorithm": "DBSCAN", "metric": "haversine", "scoring": "heuristic"},
    }
