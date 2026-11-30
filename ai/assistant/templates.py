"""Fallback reports built only from the facts digest (no LLM involved)."""

from .facts import EMERGENCY_CATEGORIES, EMERGENCY_SERVICES, Facts

STRINGS = {
    "en": {
        "traffic_headline": "Modelled traffic at {hour}:00",
        "traffic_summary": (
            "Modelled average speed is {speed} km/h and {congested_km} km of roads are congested "
            "({share}% of the open network)."
        ),
        "traffic_change": (
            "Compared with the baseline, average speed changes by {speed_change} km/h and "
            "{newly} road segments become newly congested."
        ),
        "traffic_hotspot": "Hotspot {rank}: {streets} (congestion score {score}).",
        "traffic_no_restrictions": "No restrictions are applied; this is the modelled baseline.",
        "traffic_recommendations": [
            "Review the hotspots and the restrictions that may feed them.",
            "Compare alternative restriction layouts before planning any intervention.",
        ],
        "environment_headline": "Modelled emission scenario at {hour}:00",
        "environment_summary": "Modelled PM2.5 exhaust and non-exhaust emissions change by {pct}% ({diff} g/h) against the baseline.",
        "environment_dispersion_ok": "The dispersion screening covers {cells} cells.",
        "environment_dispersion_off": "Dispersion is unavailable: {reason}.",
        "environment_recommendations": [
            "Treat the figures as screening-level estimates for comparing scenarios.",
            "Check measured station data before drawing conclusions about air quality.",
        ],
        "emergency_headline": "Emergency accessibility at {hour}:00",
        "emergency_services": {"hospital": "Hospital access", "fireStation": "Fire station access", "combined": "Combined accessibility"},
        "emergency_categories": {
            "good": "Good", "moderate": "Moderate", "high": "High vulnerability",
            "veryHigh": "Very high vulnerability", "inaccessible": "Inaccessible", "missing": "Missing data",
        },
        "emergency_grid": "{metric} across {total} grid cells.",
        "emergency_cell": "{category}: {count} cells ({share}%).",
        "emergency_median": "{service}: median drive of {minutes} min for cells with a route.",
        "emergency_no_median": "{service}: median driving time unavailable.",
        "emergency_routes": "Estimated drives to a hospital and from a fire station for the selected destination.",
        "emergency_route": "{service}: {minutes} min, {km} km.",
        "emergency_route_status": "{service}: {status}.",
        "emergency_recommendations": ["Review road and facility coverage in areas with poor or missing access."],
    },
    "ro": {
        "traffic_headline": "Trafic modelat la ora {hour}:00",
        "traffic_summary": (
            "Viteza medie modelată este {speed} km/h, iar {congested_km} km de drumuri sunt "
            "aglomerați ({share}% din rețeaua deschisă)."
        ),
        "traffic_change": (
            "Față de situația de referință, viteza medie se schimbă cu {speed_change} km/h, iar "
            "{newly} segmente de drum devin nou aglomerate."
        ),
        "traffic_hotspot": "Hotspot {rank}: {streets} (scor de aglomerare {score}).",
        "traffic_no_restrictions": "Nu este aplicată nicio restricție; aceasta este situația modelată de referință.",
        "traffic_recommendations": [
            "Analizează hotspot-urile și restricțiile care le pot alimenta.",
            "Compară variante de restricții înainte de a planifica orice intervenție.",
        ],
        "environment_headline": "Scenariu modelat de emisii la ora {hour}:00",
        "environment_summary": "Emisiile modelate de PM2.5 se schimbă cu {pct}% ({diff} g/h) față de situația de referință.",
        "environment_dispersion_ok": "Analiza de dispersie acoperă {cells} celule.",
        "environment_dispersion_off": "Dispersia nu este disponibilă: {reason}.",
        "environment_recommendations": [
            "Tratează valorile ca estimări orientative pentru compararea scenariilor.",
            "Verifică datele măsurate de la stații înainte de concluzii despre calitatea aerului.",
        ],
        "emergency_headline": "Accesibilitate pentru urgențe la ora {hour}:00",
        "emergency_services": {"hospital": "Acces la spital", "fireStation": "Acces de la stația de pompieri", "combined": "Accesibilitate combinată"},
        "emergency_categories": {
            "good": "Bună", "moderate": "Moderată", "high": "Vulnerabilitate ridicată",
            "veryHigh": "Vulnerabilitate foarte ridicată", "inaccessible": "Inaccesibil", "missing": "Date lipsă",
        },
        "emergency_grid": "{metric} în {total} celule ale grilei.",
        "emergency_cell": "{category}: {count} celule ({share}%).",
        "emergency_median": "{service}: timp median de {minutes} min pentru celulele cu rută.",
        "emergency_no_median": "{service}: timpul median de deplasare este indisponibil.",
        "emergency_routes": "Deplasări estimate spre un spital și de la o stație de pompieri pentru destinația selectată.",
        "emergency_route": "{service}: {minutes} min, {km} km.",
        "emergency_route_status": "{service}: {status}.",
        "emergency_recommendations": ["Verifică acoperirea rețelei rutiere și a unităților în zonele cu acces dificil sau necunoscut."],
    },
}


def _traffic(facts: Facts, text: dict) -> dict:
    findings = []
    if facts["scenario.has_restrictions"] == "yes":
        findings.append(
            text["traffic_change"].format(
                speed_change=facts["traffic.change.averageSpeedKmh"],
                newly=facts["scenario.newly_congested_segments"],
            )
        )
    else:
        findings.append(text["traffic_no_restrictions"])
    rank = 1
    while f"hotspot.{rank}.streets" in facts:
        findings.append(
            text["traffic_hotspot"].format(
                rank=rank,
                streets=facts[f"hotspot.{rank}.streets"],
                score=facts[f"hotspot.{rank}.congestion_score"],
            )
        )
        rank += 1
    return {
        "headline": text["traffic_headline"].format(hour=facts["scenario.hour"]),
        "summary": text["traffic_summary"].format(
            speed=facts["traffic.after.averageSpeedKmh"],
            congested_km=facts["traffic.after.congestedKm"],
            share=facts["traffic.after.congestedShare"],
        ),
        "findings": findings,
        "recommendations": text["traffic_recommendations"],
    }


def _environment(facts: Facts, text: dict) -> dict:
    if facts["dispersion.available"] == "yes":
        dispersion = text["environment_dispersion_ok"].format(cells=facts["dispersion.cells"])
    else:
        dispersion = text["environment_dispersion_off"].format(reason=facts.get("dispersion.reason"))
    return {
        "headline": text["environment_headline"].format(hour=facts["scenario.hour"]),
        "summary": text["environment_summary"].format(
            pct=facts.get("emissions.difference_pct.PM2.5"),
            diff=facts.get("emissions.difference_gph.PM2.5"),
        ),
        "findings": [dispersion],
        "recommendations": text["environment_recommendations"],
    }


def seismic_template(assessment: dict) -> dict:
    """Reuse the existing heuristic assessment text (already translated)."""
    return {
        "headline": assessment["title"],
        "summary": assessment["text"],
        "findings": [],
        "recommendations": list(assessment["recommendations"]),
    }


def _emergency(facts: Facts, text: dict) -> dict:
    services = text["emergency_services"]
    categories = text["emergency_categories"]
    findings = []
    if facts["emergency.mode"] == "vulnerability":
        metric = facts["emergency.metric"]
        summary = text["emergency_grid"].format(metric=services[metric], total=facts["cells.total"])
        for category in EMERGENCY_CATEGORIES:
            count = facts[f"cells.{category}.count"]
            if count:
                findings.append(text["emergency_cell"].format(
                    category=categories[category], count=count, share=facts[f"cells.{category}.share_pct"],
                ))
        for kind in EMERGENCY_SERVICES:
            key = f"access.{kind}.median_minutes"
            if key in facts:
                minutes = facts[key]
                template = "emergency_no_median" if minutes is None else "emergency_median"
                findings.append(text[template].format(service=services[kind], minutes=minutes))
    else:
        summary = text["emergency_routes"]
        for kind in EMERGENCY_SERVICES:
            status = facts[f"route.{kind}.status"]
            if status == "available":
                findings.append(text["emergency_route"].format(
                    service=services[kind], minutes=facts[f"route.{kind}.minutes"], km=facts[f"route.{kind}.distance_km"],
                ))
            else:
                findings.append(text["emergency_route_status"].format(service=services[kind], status=categories[status]))
    return {
        "headline": text["emergency_headline"].format(hour=facts["emergency.reference_hour"]),
        "summary": summary,
        "findings": findings,
        "recommendations": text["emergency_recommendations"],
    }


def facts_template(module: str, facts: Facts, lang: str) -> dict:
    text = STRINGS.get(lang) or STRINGS["en"]
    if module == "emergency":
        return _emergency(facts, text)
    return _traffic(facts, text) if module == "traffic" else _environment(facts, text)
