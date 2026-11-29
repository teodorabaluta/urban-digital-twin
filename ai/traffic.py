"""Traffic model for Bucharest's main road network.

There is no open real-time traffic feed for Bucharest, so the state is
*modelled*: road geometry and attributes come from OpenStreetMap
(`data/roads.json`, see `scripts/fetch_roads.py`) and the demand follows a
typical weekday profile, higher towards the city center. Speeds come from a
volume/capacity relation. Restrictions (closures, speed limits) redistribute
the diverted traffic to nearby roads, which is what creates new congestion.
"""

import json
import math
import os
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

ROADS_PATH = Path(os.environ.get("ROADS_PATH", "/data/roads.json"))

CENTER = (44.4268, 26.1025)
EARTH_RADIUS_M = 6_371_000

# class -> (default free-flow km/h, default lanes per direction, peak volume/capacity)
ROAD_CLASSES = {
    "motorway": (90, 3, 0.70),
    "trunk": (70, 2, 0.75),
    "primary": (50, 2, 0.80),
    "secondary": (50, 1, 0.70),
    "tertiary": (40, 1, 0.50),
}
LANE_CAPACITY_VPH = 1800
DEMAND_SCALE = 1.3  # calibrates the model so rush hour shows realistic congestion

# Typical weekday demand relative to the peak, per hour of day
HOURLY_PROFILE = [
    0.12, 0.08, 0.06, 0.06, 0.10, 0.25, 0.55, 0.90, 0.95, 0.85, 0.70, 0.70,
    0.75, 0.75, 0.75, 0.85, 0.95, 1.05, 1.00, 0.80, 0.60, 0.45, 0.30, 0.20,
]

LEVELS = ["free", "moderate", "heavy", "severe"]
CLOSED = 4

DIVERSION_RADIUS_M = 1500
DIVERTED_SHARE = 0.9  # the rest of the trips is dropped, cancelled or postponed
GRID_DEG = 0.01
HOTSPOT_DEG = 0.005


def distance_m(lat1, lon1, lat2, lon2) -> float:
    # Equirectangular approximation: accurate enough at city scale and much cheaper
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return EARTH_RADIUS_M * math.hypot(x, y)


def jitter(segment_id: int) -> float:
    # Stable pseudo-random factor in [0.85, 1.15] so neighbouring roads differ
    return 0.85 + ((segment_id * 2654435761) % 1000) / 1000 * 0.30


def speed_ratio(volume_capacity: float) -> float:
    return 1 / (1 + 0.8 * volume_capacity**5)


def level_of(ratio: float) -> int:
    if ratio >= 0.75:
        return 0
    if ratio >= 0.55:
        return 1
    if ratio >= 0.35:
        return 2
    return 3


class Segment:
    __slots__ = (
        "id", "name", "highway", "coords", "length_m", "mid", "free_speed",
        "capacity", "base_vc",
    )

    def __init__(self, raw: dict):
        free_speed, lanes_default, peak_vc = ROAD_CLASSES[raw["highway"]]
        lanes = raw.get("lanes") or lanes_default * (1 if raw.get("oneway") else 2)

        self.id = raw["id"]
        self.name = raw.get("name") or ""
        self.highway = raw["highway"]
        self.coords = raw["coords"]
        self.length_m = sum(
            distance_m(a[0], a[1], b[0], b[1])
            for a, b in zip(self.coords, self.coords[1:])
        )
        middle = self.coords[len(self.coords) // 2]
        self.mid = (middle[0], middle[1])
        self.free_speed = raw.get("maxspeed") or free_speed
        self.capacity = LANE_CAPACITY_VPH * lanes

        # Demand is higher in the center and fades towards the outskirts
        from_center_km = distance_m(*CENTER, *self.mid) / 1000
        centrality = max(0.75, 1.3 - from_center_km * 0.06)
        self.base_vc = peak_vc * centrality * jitter(self.id) * DEMAND_SCALE


class Network:
    def __init__(self, raw_segments: list[dict]):
        self.segments = [
            Segment(raw) for raw in raw_segments if raw["highway"] in ROAD_CLASSES
        ]
        self.grid: dict[tuple[int, int], list[int]] = defaultdict(list)
        for index, segment in enumerate(self.segments):
            self.grid[self._cell(*segment.mid)].append(index)

    @staticmethod
    def _cell(lat: float, lon: float) -> tuple[int, int]:
        return (math.floor(lat / GRID_DEG), math.floor(lon / GRID_DEG))

    def near(self, lat: float, lon: float, radius_m: float) -> list[int]:
        reach = math.ceil(radius_m / 80_000 / GRID_DEG) + 1
        row, col = self._cell(lat, lon)
        found = []
        for d_row in range(-reach, reach + 1):
            for d_col in range(-reach, reach + 1):
                for index in self.grid.get((row + d_row, col + d_col), ()):
                    mid = self.segments[index].mid
                    if distance_m(lat, lon, mid[0], mid[1]) <= radius_m:
                        found.append(index)
        return found

    def inside(self, lat: float, lon: float, radius_m: float) -> set[int]:
        """Segments with at least one vertex inside the circle."""
        margin = radius_m + 2000
        return {
            index
            for index in self.near(lat, lon, margin)
            if any(
                distance_m(lat, lon, point[0], point[1]) <= radius_m
                for point in self.segments[index].coords
            )
        }


@lru_cache(maxsize=1)
def get_network() -> Network:
    if not ROADS_PATH.exists():
        raise FileNotFoundError(
            f"{ROADS_PATH} not found. Run `python ai/scripts/fetch_roads.py`."
        )
    return Network(json.loads(ROADS_PATH.read_text(encoding="utf-8")))


def list_roads() -> list[dict]:
    return [
        {"id": s.id, "name": s.name, "highway": s.highway, "coords": s.coords}
        for s in get_network().segments
    ]


def compute_state(network: Network, hour: int, closures=(), speed_zones=()) -> dict:
    """Returns per-segment volume/capacity, speed and level for one hour."""
    segments = network.segments
    profile = HOURLY_PROFILE[hour % 24]

    free_speed = [s.free_speed for s in segments]
    capacity = [s.capacity for s in segments]
    load = [s.base_vc * profile * s.capacity for s in segments]

    for zone in speed_zones:
        for index in network.inside(zone["lat"], zone["lon"], zone["radius_m"]):
            limited = min(free_speed[index], zone["max_speed"])
            capacity[index] *= 0.5 + 0.5 * limited / free_speed[index]
            free_speed[index] = limited

    closed: set[int] = set()
    for zone in closures:
        closed |= network.inside(zone["lat"], zone["lon"], zone["radius_m"])

    for index in closed:
        diverted = load[index] * DIVERTED_SHARE
        load[index] = 0
        mid = segments[index].mid
        targets = [
            t for t in network.near(mid[0], mid[1], DIVERSION_RADIUS_M) if t not in closed
        ]
        total_capacity = sum(capacity[t] for t in targets)
        if total_capacity:
            for target in targets:
                load[target] += diverted * capacity[target] / total_capacity

    volume_capacity, speed, level = [], [], []
    for index, segment in enumerate(segments):
        if index in closed:
            volume_capacity.append(0)
            speed.append(0)
            level.append(CLOSED)
            continue
        vc = load[index] / capacity[index]
        ratio = speed_ratio(vc)
        volume_capacity.append(round(vc, 2))
        speed.append(round(free_speed[index] * ratio))
        level.append(level_of(ratio))

    return {
        "vc": volume_capacity,
        "speed": speed,
        "level": level,
        "closed": len(closed),
    }


def summarize(network: Network, state: dict) -> dict:
    km = [0.0] * 5
    weighted_speed = 0.0
    open_km = 0.0
    for segment, speed, level in zip(network.segments, state["speed"], state["level"]):
        length_km = segment.length_m / 1000
        km[level] += length_km
        if level != CLOSED:
            weighted_speed += speed * length_km
            open_km += length_km

    congested_km = km[2] + km[3]
    return {
        "averageSpeedKmh": round(weighted_speed / open_km, 1) if open_km else 0,
        "kmByLevel": {
            **{name: round(km[i], 1) for i, name in enumerate(LEVELS)},
            "closed": round(km[CLOSED], 1),
        },
        "congestedKm": round(congested_km, 1),
        "congestedShare": round(congested_km / open_km * 100, 1) if open_km else 0,
        "closedSegments": state["closed"],
    }


def find_hotspots(network: Network, state: dict, limit: int = 10) -> list[dict]:
    cells: dict[tuple[int, int], dict] = defaultdict(
        lambda: {"km": 0.0, "congested_km": 0.0, "slowdown": 0.0, "names": Counter(), "lat": 0.0, "lon": 0.0}
    )

    for segment, speed, level in zip(network.segments, state["speed"], state["level"]):
        if level == CLOSED:
            continue
        key = (
            math.floor(segment.mid[0] / HOTSPOT_DEG),
            math.floor(segment.mid[1] / HOTSPOT_DEG),
        )
        cell = cells[key]
        length_km = segment.length_m / 1000
        cell["km"] += length_km
        cell["slowdown"] += (1 - speed / segment.free_speed) * length_km
        cell["lat"] += segment.mid[0] * length_km
        cell["lon"] += segment.mid[1] * length_km
        if level >= 2:
            cell["congested_km"] += length_km
            if segment.name:
                cell["names"][segment.name] += length_km

    hotspots = [
        {
            "lat": round(cell["lat"] / cell["km"], 5),
            "lon": round(cell["lon"] / cell["km"], 5),
            "congestionScore": round(cell["slowdown"] / cell["km"] * 100),
            "congestedKm": round(cell["congested_km"], 1),
            "streets": [name for name, _ in cell["names"].most_common(3)],
        }
        for cell in cells.values()
        if cell["km"] >= 1.0 and cell["congested_km"] > 0
    ]
    hotspots.sort(key=lambda item: (item["congestionScore"], item["congestedKm"]), reverse=True)
    return hotspots[:limit]


def simulate_traffic(hour: int, closures=(), speed_zones=()) -> dict:
    network = get_network()
    baseline = compute_state(network, hour)
    state = compute_state(network, hour, closures, speed_zones)
    has_restrictions = bool(closures or speed_zones)

    return {
        "hour": hour,
        "speed": state["speed"],
        "level": state["level"],
        "delta": [
            0 if after == 0 else after - before
            for before, after in zip(baseline["speed"], state["speed"])
        ]
        if has_restrictions
        else None,
        "summary": summarize(network, state),
        "baseline": summarize(network, baseline) if has_restrictions else None,
        "hotspots": find_hotspots(network, state),
    }
