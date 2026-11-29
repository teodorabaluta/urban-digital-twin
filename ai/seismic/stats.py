from seismic.impact import js_round, normalize_text


def get_seismic_class(risk_class) -> str:
    """Maps a free-text risk classification to rsi / rsii / rsiii / other."""
    text = normalize_text(risk_class or "")

    # Order matters: "rsiii" and "rsiv" contain "rsii" / "rsi"
    if "rsiii" in text:
        return "rsiii"
    if "rsiv" in text:
        return "other"
    if "rsii" in text:
        return "rsii"
    if "rsi" in text:
        return "rsi"
    return "other"


def get_risk_distribution(risk_classes: list) -> dict:
    counts = {"rsi": 0, "rsii": 0, "rsiii": 0, "other": 0}
    for risk_class in risk_classes:
        counts[get_seismic_class(risk_class)] += 1

    total = len(risk_classes)

    def percent(value: int) -> int:
        return js_round(value / total * 100) if total else 0

    return {
        "total": total,
        "counts": counts,
        "percentages": {key: percent(counts[key]) for key in ("rsi", "rsii", "rsiii")},
    }
