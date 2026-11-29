import math
import re
import unicodedata

EPICENTERS = {
    "vrancea": {"name": "Vrancea", "latitude": 45.7, "longitude": 26.6},
    "bucharest": {"name": "Bucharest", "latitude": 44.4268, "longitude": 26.1025},
}

TEXTS = {
    "en": {
        "title": "AI assessment for an M{magnitude:g} earthquake",
        "unknown_sector": "Unknown",
        "text": (
            "The simulation indicates a {level} impact level for Bucharest, in the scenario "
            "of an earthquake with its epicenter in {epicenter}. "
            "{critical} buildings with critical impact and {high} "
            "buildings with high impact were identified. A significant share of the critical "
            "buildings are old constructions, built before 1940, which increases urban vulnerability."
        ),
        "recommendations": [
            "Prioritize buildings with critical impact for rapid technical inspections.",
            "Focus interventions on the sectors with the most critical buildings.",
            "Correlate the results with evacuation routes and emergency crew access.",
            "Update the database with structure, height regime and conservation state information.",
        ],
        "levels": {"high": "high", "medium": "medium", "low": "low"},
        "epicenters": {"vrancea": "Vrancea", "bucharest": "Bucharest"},
    },
    "ro": {
        "title": "Evaluare AI pentru un cutremur de magnitudine {magnitude:g}",
        "unknown_sector": "Necunoscut",
        "text": (
            "Simularea indică un nivel de impact {level} pentru București, în scenariul "
            "unui cutremur cu epicentrul în {epicenter}. "
            "Au fost identificate {critical} clădiri cu impact critic și {high} "
            "clădiri cu impact ridicat. O pondere semnificativă a clădirilor critice sunt "
            "construcții vechi, construite înainte de 1940, ceea ce crește vulnerabilitatea urbană."
        ),
        "recommendations": [
            "Prioritizează clădirile cu impact critic pentru inspecții tehnice rapide.",
            "Concentrează intervențiile pe sectoarele cu cele mai multe clădiri critice.",
            "Corelează rezultatele cu rutele de evacuare și accesul echipelor de urgență.",
            "Actualizează baza de date cu informații despre structură, regim de înălțime și starea de conservare.",
        ],
        "levels": {"high": "ridicat", "medium": "mediu", "low": "scăzut"},
        "epicenters": {"vrancea": "Vrancea", "bucharest": "București"},
    },
}

DEFAULT_LANG = "en"

EARTH_RADIUS_KM = 6371


def js_round(value: float) -> int:
    # Math.round semantics (half rounds up), unlike Python's banker's rounding
    return math.floor(value + 0.5)


def normalize_text(value) -> str:
    text = unicodedata.normalize("NFD", str(value).lower())
    text = "".join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", text).strip()


def normalize_risk_class(risk_class) -> str:
    text = normalize_text(risk_class or "")

    if (
        "incadrare in categorie de urgenta" in text
        or "incadrare in categoria de urgenta" in text
        or "u2" in text
    ):
        return "HIGH"
    if "rsiii" in text or "rsiv" in text:
        return "LOW"
    if "rsii" in text:
        return "MEDIUM"
    if "rsi" in text:
        return "HIGH"
    if "neincadrat" in text or "consolidat" in text or "consolidate" in text:
        return "SAFE"
    return "UNKNOWN"


def get_distance_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Haversine distance between two coordinates, in kilometers."""
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)

    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lon / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return EARTH_RADIUS_KM * c


def parse_year(year_built):
    try:
        year = float(str(year_built)[:4])
    except ValueError:
        return None
    if not year or math.isnan(year):
        return None
    return year


def get_building_age_factor(year_built) -> float:
    year = parse_year(year_built)

    if year is None:
        return 0.6
    if year < 1940:
        return 1.2
    if year < 1977:
        return 0.9
    if year < 1990:
        return 0.6
    return 0.35


def get_risk_factor(risk: str) -> float:
    return {"HIGH": 1.4, "MEDIUM": 1.0, "LOW": 0.6, "SAFE": 0.25}.get(risk, 0.4)


def get_impact_level(risk_class, magnitude: float, distance_km: float, year_built) -> str:
    risk = normalize_risk_class(risk_class)

    distance_factor = min(distance_km / 180, 2.5)
    local_intensity = max(magnitude - distance_factor, 0)

    damage_index = (
        local_intensity * get_risk_factor(risk) * get_building_age_factor(year_built)
    )

    if damage_index >= 10:
        return "critical"
    if damage_index >= 7:
        return "high"
    if damage_index >= 4:
        return "moderate"
    return "low"


def get_impact_weight(impact_level: str) -> float:
    return {"critical": 1, "high": 0.75, "moderate": 0.45, "low": 0.15}.get(
        impact_level, 0
    )


def generate_risk_assessment(
    summary: dict, buildings: list[dict], lang: str = DEFAULT_LANG
) -> dict:
    texts = TEXTS.get(lang) or TEXTS[DEFAULT_LANG]
    critical = [b for b in buildings if b["impact_level"] == "critical"]

    sector_counts: dict[str, int] = {}
    for building in critical:
        sector = building.get("sector") or texts["unknown_sector"]
        sector_counts[sector] = sector_counts.get(sector, 0) + 1

    most_affected_sectors = sorted(
        sector_counts.items(), key=lambda item: item[1], reverse=True
    )[:3]

    old_critical = [
        b
        for b in critical
        if (year := parse_year(b.get("year_built"))) is not None and year < 1940
    ]

    score = summary["impactScore"]
    if score >= 75:
        level = "high"
    elif score >= 45:
        level = "medium"
    else:
        level = "low"

    return {
        "title": texts["title"].format(magnitude=summary["magnitude"]),
        "riskLevel": level,
        "text": texts["text"].format(
            level=texts["levels"][level],
            epicenter=texts["epicenters"].get(
                summary["epicenterKey"], summary["epicenter"]
            ),
            critical=summary["critical"],
            high=summary["high"],
        ),
        "mostAffectedSectors": [list(item) for item in most_affected_sectors],
        "recommendations": texts["recommendations"],
        "oldCriticalBuildings": len(old_critical),
    }


def simulate_earthquake(
    magnitude: float,
    epicenter_key: str,
    buildings: list[dict],
    lang: str = DEFAULT_LANG,
) -> dict:
    epicenter = EPICENTERS.get(epicenter_key) or EPICENTERS["vrancea"]

    results = []
    for building in buildings:
        distance_km = get_distance_km(
            epicenter["latitude"],
            epicenter["longitude"],
            float(building["latitude"]),
            float(building["longitude"]),
        )
        results.append(
            {
                **building,
                "normalized_risk": normalize_risk_class(building.get("risk_class")),
                "impact_level": get_impact_level(
                    building.get("risk_class"),
                    magnitude,
                    distance_km,
                    building.get("year_built"),
                ),
                "distance_km": js_round(distance_km * 10) / 10,
            }
        )

    counts = {
        level: sum(1 for b in results if b["impact_level"] == level)
        for level in ("critical", "high", "moderate", "low", "unknown")
    }

    total = len(results)
    weighted = sum(get_impact_weight(b["impact_level"]) for b in results)

    summary = {
        "magnitude": magnitude,
        "epicenter": epicenter["name"],
        "epicenterKey": epicenter_key,
        "total": total,
        **counts,
        "impactScore": js_round(weighted / max(total, 1) * 100),
    }

    return {
        "summary": summary,
        "assessment": generate_risk_assessment(summary, results, lang),
        "buildings": results,
    }
