"""Demand and speed model for Bucharest's main road network.

There is no open real-time traffic feed for Bucharest, so the state is
*modelled*: road geometry and attributes come from OpenStreetMap
(`data/roads.json`, see `scripts/fetch_roads.py`) and the demand follows a
typical weekday profile, higher towards the city center. Speeds come from a
volume/capacity relation.
"""

import json
import math
import os
from functools import lru_cache
from pathlib import Path

from traffic.roadgraph import RoadGraph, distance_m

ROADS_PATH = Path(os.environ.get("ROADS_PATH", "/data/roads.json"))

CENTER = (44.4268, 26.1025)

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
FULLY_CLOSED_SHARE = 0.95  # a way counts as closed when this much of it is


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
    """One OSM way."""

    __slots__ = (
        "id", "name", "highway", "coords", "oneway", "maxspeed", "length_m",
        "mid", "free_speed", "capacity", "base_vc", "directions",
    )

    def __init__(self, raw: dict):
        free_speed, lanes_default, peak_vc = ROAD_CLASSES[raw["highway"]]
        self.oneway = bool(raw.get("oneway"))
        self.directions = 1 if self.oneway else 2
        lanes = raw.get("lanes") or lanes_default * self.directions

        self.id = raw["id"]
        self.name = raw.get("name") or ""
        self.highway = raw["highway"]
        self.coords = raw["coords"]
        self.maxspeed = raw.get("maxspeed")
        self.length_m = sum(
            distance_m(a[0], a[1], b[0], b[1])
            for a, b in zip(self.coords, self.coords[1:])
        )
        middle = self.coords[len(self.coords) // 2]
        self.mid = (middle[0], middle[1])
        self.free_speed = self.maxspeed or free_speed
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
        self.graph = RoadGraph(self.segments)
        self._baselines: dict[int, dict] = {}

    def baseline(self, hour: int) -> dict:
        """Unrestricted state for an hour (cached)."""
        hour %= 24
        if hour not in self._baselines:
            self._baselines[hour] = compute_baseline(self, hour)
        return self._baselines[hour]

    def ways_inside(self, lat: float, lon: float, radius_m: float) -> set[int]:
        """Road ways whose geometry intersects a circular area."""
        return {
            index for index, segment in enumerate(self.segments)
            if any(distance_m(lat, lon, point[0], point[1]) <= radius_m for point in segment.coords)
        }


def congested_speed(free_speed: float, load: float, capacity: float) -> tuple[float, float]:
    """Returns (speed km/h, congestion-only speed ratio)."""
    ratio = speed_ratio(load / capacity)
    return free_speed * ratio, ratio


def compute_baseline(network: Network, hour: int) -> dict:
    profile = HOURLY_PROFILE[hour]
    load, speed, level = [], [], []
    for segment in network.segments:
        demand = segment.base_vc * profile * segment.capacity
        km_h, ratio = congested_speed(segment.free_speed, demand, segment.capacity)
        load.append(demand)
        speed.append(km_h)
        level.append(level_of(ratio))
    return {"load": load, "speed": speed, "level": level}


@lru_cache(maxsize=1)
def get_network() -> Network:
    if not ROADS_PATH.exists():
        raise FileNotFoundError(
            f"{ROADS_PATH} not found. Run `python ai/scripts/traffic/fetch_roads.py`."
        )
    return Network(json.loads(ROADS_PATH.read_text(encoding="utf-8")))


def list_roads() -> list[dict]:
    return [
        {"id": s.id, "name": s.name, "highway": s.highway, "coords": s.coords}
        for s in get_network().segments
    ]
