"""Traffic API facade. Demand and graph logic live in dedicated modules."""

import math
from collections import Counter, defaultdict
from functools import lru_cache

from traffic.model import CLOSED, HOURLY_PROFILE, Network, get_network as load_network, level_of, speed_ratio
from traffic.restrictions import run_simulation

LEVELS = ["free", "moderate", "heavy", "severe"]


@lru_cache(maxsize=1)
def get_network():
    return load_network()


def list_roads():
    return [
        {"id": s.id, "name": s.name, "highway": s.highway, "coords": s.coords,
         "oneway": s.oneway, "maxspeed": s.maxspeed}
        for s in get_network().segments
    ]


def summarize(network, speed, level):
    total = opened = speed_weight = congestion_length = 0.0
    for segment, kmh, category in zip(network.segments, speed, level):
        length = segment.length_m / 1000
        total += length
        if category != CLOSED:
            opened += length
            speed_weight += kmh * length
        if category in (2, 3):
            congestion_length += length
    return {
        "averageSpeedKmh": round(speed_weight / opened, 1) if opened else 0,
        "congestedKm": round(congestion_length, 1),
        "congestedShare": round(congestion_length / opened * 100, 1) if opened else 0,
        "closedSegments": sum(value == CLOSED for value in level),
        "estimatedTravelTimeHours": round(sum(s.length_m / 1000 / max(v, 1) for s, v, l in zip(network.segments, speed, level) if l != CLOSED), 1),
        "networkKm": round(total, 1),
    }


def find_hotspots(network, speed, level):
    cells = defaultdict(lambda: {"km": 0.0, "slow": 0.0, "lat": 0.0, "lon": 0.0, "names": Counter()})
    for segment, kmh, category in zip(network.segments, speed, level):
        if category == CLOSED:
            continue
        key = (math.floor(segment.mid[0] / .005), math.floor(segment.mid[1] / .005))
        cell = cells[key]; length = segment.length_m / 1000
        cell["km"] += length; cell["slow"] += (1 - kmh / segment.free_speed) * length
        cell["lat"] += segment.mid[0] * length; cell["lon"] += segment.mid[1] * length
        if category >= 2 and segment.name: cell["names"][segment.name] += length
    result = [{"lat": round(c["lat"] / c["km"], 5), "lon": round(c["lon"] / c["km"], 5),
               "congestionScore": round(c["slow"] / c["km"] * 100), "congestedKm": round(sum(network.segments[i].length_m / 1000 for i, x in enumerate(level) if x >= 2 and math.floor(network.segments[i].mid[0]/.005)==k[0] and math.floor(network.segments[i].mid[1]/.005)==k[1]),1),
               "streets": [name for name, _ in c["names"].most_common(3)]} for k,c in cells.items() if c["km"] >= 1 and c["names"]]
    return sorted(result, key=lambda x: (x["congestionScore"], x["congestedKm"]), reverse=True)[:10]


def simulate_traffic(hour: int, restrictions=(), closures=(), speed_zones=()):
    network = get_network()
    raw = list(restrictions)
    # Preserve the legacy area payload while new clients use one restrictions list.
    raw += [{"id": f"area-{i}", "type": "area", **zone} for i, zone in enumerate(closures)]
    raw += [{"id": f"speed-{i}", "type": "speed", **zone} for i, zone in enumerate(speed_zones)]
    baseline = network.baseline(hour)
    result, errors = run_simulation(network, hour, raw)
    speed, level = result["speed"], result["level"]
    return {
        "hour": hour, "speed": speed, "level": level,
        "delta": [round(after-before) for before, after in zip(baseline["speed"], speed)] if raw else None,
        "summary": summarize(network, speed, level),
        "baseline": summarize(network, baseline["speed"], baseline["level"]) if raw else None,
        "hotspots": find_hotspots(network, speed, level),
        "impacts": result["impacts"], "errors": errors,
        "restrictedLengthM": result["restrictedLengthM"],
        "affectedRoadSegments": len(result["restrictedWays"]),
        "newlyCongestedSegments": sum(1 for before, after in zip(baseline["level"], level) if before < 2 and after >= 2),
    }
