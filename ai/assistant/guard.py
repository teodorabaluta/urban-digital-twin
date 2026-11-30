"""Number guard: reject generated text that mentions values absent from the facts."""

import re

from seismic.impact import normalize_text

from .facts import Facts

NUMBER_RE = re.compile(r"\d{1,3}(?:[ \u00a0\u202f.,’']\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?")
TIME_RE = re.compile(r"\b(\d{1,2}):(\d{2})\b")
POLLUTANT_RE = re.compile(r"\b(?:PM\s?2[.,]5|PM\s?10|PM\s?1|CO2|NO2|NOx|SO2|O3)\b", re.IGNORECASE)
SECTOR_RE = re.compile(r"\bsector(?:ul)?\s*(\d)\b", re.IGNORECASE)
STREET_WORD = r"[A-ZĂÂÎȘȚŞŢ0-9][\wăâîșțşţ.\-]*"
STREET_RE = re.compile(
    r"\b(?:Strada|Str\.|Bulevardul|Bd\.|Calea|Șoseaua|Soseaua|Splaiul|Aleea|Piața|Piata|"
    r"Street|Boulevard|Avenue|Road)\s+" + STREET_WORD + rf"(?:\s+{STREET_WORD}){{0,3}}"
)
GROUP_CHARS = " \u00a0\u202f’'"
SEPARATORS = ".,"
MIN_ROUNDED_INTEGER = 1000
TOLERANCE = 1e-9


def numeric_facts(facts: Facts) -> list[float]:
    return [
        abs(float(value))
        for value in facts.values()
        if isinstance(value, (int, float)) and not isinstance(value, bool)
    ]


def _allowed_names(facts: Facts) -> list[str]:
    names: list[str] = []
    for value in facts.values():
        if isinstance(value, str):
            names.extend(normalize_text(part) for part in value.split(","))
    return [name for name in names if name]


def _interpretations(token: str) -> list[tuple[float, int]]:
    """Possible (value, decimals) readings of a number token; ambiguous ones yield several."""
    compact = "".join(ch for ch in token if ch not in GROUP_CHARS)
    present = [sep for sep in SEPARATORS if sep in compact]
    if len(present) == 2:
        decimal = max(present, key=compact.rindex)
        group = SEPARATORS.replace(decimal, "")
        compact = compact.replace(group, "").replace(decimal, ".")
        return [(float(compact), len(compact.split(".")[1]))]
    if len(present) == 1:
        sep = present[0]
        parts = compact.split(sep)
        if len(parts) > 2:
            return [(float("".join(parts)), 0)]
        readings = [(float(f"{parts[0]}.{parts[1]}"), len(parts[1]))]
        if len(parts[1]) == 3 and len(parts[0]) <= 3:
            readings.append((float("".join(parts)), 0))
        return readings
    return [(float(compact), 0)]


def _matches(value: float, decimals: int, known: list[float]) -> bool:
    if decimals == 0 and value >= MIN_ROUNDED_INTEGER:
        zeros = len(str(int(value))) - len(str(int(value)).rstrip("0"))
        decimals = -zeros
    return any(abs(round(fact, decimals) - value) < TOLERANCE for fact in known)


def _unknown_numbers(text: str, known: list[float]) -> list[str]:
    offending = []
    for match in NUMBER_RE.finditer(text):
        token = match.group()
        if not any(_matches(value, decimals, known) for value, decimals in _interpretations(token)):
            offending.append(token)
    return offending


def _unknown_names(text: str, facts: Facts, entity_names: tuple[str, ...]) -> tuple[list[str], str]:
    """Return unknown named entities and the text with validated entities removed."""
    allowed = _allowed_names(facts)
    allowed_text = " | ".join(allowed)
    offending: list[str] = []

    def check_sector(match: re.Match) -> str:
        if f"sector {match.group(1)}" not in allowed:
            offending.append(f"Sector {match.group(1)}")
        return " "

    def check_street(match: re.Match) -> str:
        candidate = normalize_text(match.group())
        if not any(name in candidate or candidate in name for name in allowed if " " in name):
            offending.append(match.group())
        return " "

    cleaned = SECTOR_RE.sub(check_sector, text)
    cleaned = STREET_RE.sub(check_street, cleaned)
    normalized = normalize_text(text)
    for name in entity_names:
        key = normalize_text(name)
        if re.search(rf"\b{re.escape(key)}\b", normalized) and key not in allowed_text:
            offending.append(name)
    return offending, cleaned


def check_text(texts: list[str], facts: Facts, entity_names: tuple[str, ...] = ()) -> list[str]:
    """List every number or named entity in `texts` that the facts do not support."""
    known = numeric_facts(facts)
    offending: list[str] = []
    for text in texts:
        names, cleaned = _unknown_names(text, facts, entity_names)
        offending.extend(names)
        cleaned = POLLUTANT_RE.sub(" ", cleaned)
        for match in TIME_RE.finditer(cleaned):
            hour = float(match.group(1))
            if match.group(2) != "00" or not _matches(hour, 0, known):
                offending.append(match.group())
        cleaned = TIME_RE.sub(" ", cleaned)
        offending.extend(_unknown_numbers(cleaned, known))
    return list(dict.fromkeys(offending))
