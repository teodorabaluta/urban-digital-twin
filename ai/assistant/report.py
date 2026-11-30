"""LLM report generation: the model phrases the facts, code owns every number and caveat."""

import hashlib
import json
import logging
from datetime import datetime, timezone
from typing import Any, Callable

from . import config
from .cache import LruCache
from .facts import Facts, render_digest
from .guard import check_text
from .llm import LLMClient
from .templates import facts_template

logger = logging.getLogger("assistant")

LANGS = ("ro", "en")
LANGUAGE_NAMES = {"ro": "Romanian", "en": "English"}
MAX_LIST_ITEMS = 8

REPORT_TOOL: dict[str, Any] = {
    "name": "submit_report",
    "description": "Submit the explanatory report built only from the FACTS.",
    "input_schema": {
        "type": "object",
        "properties": {
            "headline": {"type": "string", "description": "One short sentence."},
            "summary": {"type": "string", "description": "Two to four sentences."},
            "findings": {"type": "array", "items": {"type": "string"}},
            "recommendations": {"type": "array", "items": {"type": "string"}},
        },
        "required": ["headline", "summary", "findings", "recommendations"],
    },
}

SYSTEM_PROMPT = (
    "You write short explanatory reports for an urban digital twin of Bucharest.\n"
    "Rules:\n"
    "- Use ONLY values that appear in FACTS. Never compute, estimate, round differently, "
    "convert or infer any number, percentage or difference.\n"
    "- If a value you would need is missing or 'unavailable', say it is unavailable.\n"
    "- Mention only sectors, streets and epicenters listed in FACTS.\n"
    "- Do not predict casualties, costs or damage. Recommendations are limited to analysis "
    "and planning steps.\n"
    "- Explain mechanisms only as described in the GLOSSARY; do not invent causes.\n"
    "- Do not number the items of lists and do not write caveats; they are added separately.\n"
    "- Write in the requested language."
)

GLOSSARY = {
    "earthquake": (
        "Each building gets an impact level from a heuristic that combines its seismic risk "
        "class, the magnitude, the distance from the epicenter and the construction year "
        "(older buildings weigh more). The impact score is the weighted average of the impact "
        "levels over all buildings. Distances are great-circle distances from the epicenter. "
        "The overall risk level is derived from the impact score."
    ),
    "traffic": (
        "Speeds come from a modelled hourly demand profile on OpenStreetMap roads, not from "
        "live measurements. A road closure removes the section from the routing graph; a speed "
        "limit caps the speed on the section; an area closure closes the roads inside a circle. "
        "Diverted traffic is re-routed over the remaining graph by shortest path and slows the "
        "roads it fills. Congestion levels (free, moderate, heavy, severe) come from the ratio "
        "between speed and free-flow speed. Hotspots are grid cells ranked by a congestion score "
        "(relative slowdown against free flow). Newly congested segments were not moderate, "
        "heavy or severe in the baseline but are in the scenario."
    ),
    "environment": (
        "Road emissions are flow times length times a speed-dependent emission factor "
        "(EMEP/EEA Tier 1 screening). Scenario differences come from restrictions changing the "
        "flow and speed on each road. Dispersion is a steady Gaussian screening plume that "
        "spreads only the emission difference downwind; it needs wind and is unavailable when "
        "wind is missing or too calm. Background concentrations come from the provider grid."
    ),
    "emergency": (
        "Accessibility is modelled on the OpenStreetMap road network at the reference traffic hour. "
        "Hospital travel goes from the location to the hospital. Fire station travel goes from "
        "the station to the location. Combined vulnerability uses the slower of the two trips "
        "when both are known. Inaccessible means the road model found no connection. Missing "
        "means inputs are insufficient. Shares are of grid cells, not of inhabitants. "
        "Median times cover only cells with a usable route to the corresponding service."
    ),
}

CAVEATS = {
    "earthquake": {
        "en": ["Simplified heuristic model, not an engineering assessment."],
        "ro": ["Model euristic simplificat, nu o evaluare inginerească."],
    },
    "traffic": {
        "en": ["Modelled traffic estimate based on typical hourly demand, not real-time data."],
        "ro": ["Estimare de trafic modelată pe baza cererii orare tipice, nu date în timp real."],
    },
    "environment": {
        "en": [
            "Traffic is modelled, not real-time, and fleet composition is an assumption.",
            "Dispersion is a screening-level estimate, not regulatory air-quality modelling.",
        ],
        "ro": [
            "Traficul este modelat, nu în timp real, iar compoziția parcului auto este o ipoteză.",
            "Dispersia este o estimare orientativă, nu modelare reglementată a calității aerului.",
        ],
    },
    "emergency": {
        "en": ["Driving times are modelled estimates for planning. Emergency response times depend on dispatch and field conditions."],
        "ro": ["Timpii de deplasare sunt estimări modelate pentru planificare. Timpii de intervenție depind de dispecerizare și de condițiile din teren."],
    },
}

# Names that must appear in FACTS when the generated text mentions them
ENTITY_NAMES = {"earthquake": ("Vrancea",), "traffic": (), "environment": (), "emergency": ()}

_cache = LruCache(config.cache_size())


def clear_cache() -> None:
    _cache.clear()


def _cache_key(module: str, facts: Facts, lang: str, model: str) -> str:
    payload = json.dumps([module, facts, lang, model], sort_keys=True, default=str)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _clean_report(raw: dict[str, Any]) -> dict[str, Any] | None:
    """Normalize the tool output; None when it is malformed."""
    try:
        report = {
            "headline": str(raw["headline"]).strip(),
            "summary": str(raw["summary"]).strip(),
            "findings": [str(item).strip() for item in raw.get("findings", [])][:MAX_LIST_ITEMS],
            "recommendations": [str(item).strip() for item in raw.get("recommendations", [])][
                :MAX_LIST_ITEMS
            ],
        }
    except (KeyError, TypeError, AttributeError):
        return None
    return report if report["headline"] and report["summary"] else None


def _texts(report: dict[str, Any]) -> list[str]:
    return [report["headline"], report["summary"], *report["findings"], *report["recommendations"]]


def _user_prompt(module: str, facts: Facts, lang: str, offending: list[str] | None) -> str:
    prompt = (
        f"LANGUAGE: {LANGUAGE_NAMES[lang]}\nMODULE: {module}\n\nGLOSSARY:\n{GLOSSARY[module]}\n\n"
        f"FACTS:\n{render_digest(facts)}\n\nWrite the report."
    )
    if offending:
        prompt += (
            "\n\nYour previous draft used values that are not in FACTS: "
            f"{', '.join(offending)}. Rewrite it using only values from FACTS and drop any "
            "statement that needs other values."
        )
    return prompt


def _envelope(module: str, report: dict[str, Any], lang: str, source: str, model: str | None,
              reason: str | None = None) -> dict[str, Any]:
    result: dict[str, Any] = {
        "source": source,
        "lang": lang,
        "model": model,
        **report,
        "caveats": list(CAVEATS[module][lang]),
        "generatedAt": datetime.now(timezone.utc).isoformat(),
    }
    if reason:
        result["reason"] = reason
    return result


def generate_report(
    module: str,
    facts: Facts,
    lang: str,
    llm: LLMClient,
    *,
    template: Callable[[], dict[str, Any]] | None = None,
    model: str | None = None,
) -> dict[str, Any]:
    """Return an AI report whose numbers are all in `facts`, else a template report.

    AssistantUnavailable from the client is not caught: the caller maps it to HTTP 503.
    """
    lang = lang if lang in LANGS else "en"
    model = model or config.model_name()
    key = _cache_key(module, facts, lang, model)
    cached = _cache.get(key)
    if cached is not None:
        logger.info("assistant report module=%s source=ai cached=true", module)
        return json.loads(json.dumps(cached))

    offending: list[str] | None = None
    reason = "number_guard"
    for _attempt in range(2):
        raw = llm.call_tool(
            SYSTEM_PROMPT,
            _user_prompt(module, facts, lang, offending),
            REPORT_TOOL,
            model,
            config.max_tokens(),
        )
        report = _clean_report(raw)
        if report is None:
            offending, reason = ["malformed output"], "malformed_output"
            continue
        offending = check_text(_texts(report), facts, ENTITY_NAMES[module])
        if not offending:
            result = _envelope(module, report, lang, "ai", model)
            _cache.set(key, result)
            logger.info("assistant report module=%s source=ai cached=false", module)
            return result
        reason = "number_guard"

    fallback = template() if template else facts_template(module, facts, lang)
    logger.warning("assistant report module=%s source=template reason=%s", module, reason)
    return _envelope(module, fallback, lang, "template", None, reason)
