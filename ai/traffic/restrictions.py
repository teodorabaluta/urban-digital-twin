"""Traffic restrictions (road closure, speed limit, area closure) and their effect.

A restriction acts on the road graph, not on the picture:

* **Road closure / area closure**: the directed edges are removed from the
  routing graph. The traffic that used them (a share of the way's load) is
  rerouted with A* over the remaining graph using the current congestion, in
  a few increments so that the detour roads slow down as they fill up
  (incremental assignment). Trips with no alternative route are reported.
* **Speed limit**: the way stays routable but its speed becomes
  `min(limit, congested speed)`; a binding limit also reduces capacity. A
  logit choice between the section and its best alternative route decides how
  much traffic leaves the section.

Full closures always win over speed limits where they overlap.
"""

import math
from collections import defaultdict
from dataclasses import dataclass, field
from typing import NamedTuple

from traffic.roadgraph import RoadGraph, SelectionError, Snap
from traffic.model import (
    CLOSED,
    FULLY_CLOSED_SHARE,
    Network,
    congested_speed,
    level_of,
)

LOCAL_SHARE = 0.15  # share of a blocked flow that stays local and needs no detour
CANCELLED_SHARE = 0.10  # through trips that are cancelled instead of rerouted
INCREMENT_FLOW_VPH = 600  # flow assigned per routing step
MAX_INCREMENTS = 4
MAX_DETOUR_S = 1800  # longer alternatives are not considered
LOGIT_SCALE = 0.25  # sensitivity of route choice to the relative time difference
DIRECTIONS = ("both", "ab", "ba")


@dataclass
class Restriction:
    id: str
    type: str  # "closure" | "speed" | "area"
    direction: str = "both"
    max_speed: int | None = None
    pieces: list = field(default_factory=list)  # (edge, from, to), A to B
    ways: list = field(default_factory=list)  # area closures


class Evaluation(NamedTuple):
    speed: float
    level: int
    congested_speed: float
    limited_speed: dict  # direction -> speed on the limited part


# Sections -------------------------------------------------------------------


def snap_point(graph: RoadGraph, point: dict) -> Snap:
    if point.get("edge") is not None:
        return graph.snap_from_edge(int(point["edge"]), float(point.get("t", 0)))
    snapped = graph.snap(point["lat"], point["lon"])
    if snapped is None:
        raise SelectionError("no_road")
    return snapped


def resolve_pieces(graph: RoadGraph, a: dict, b: dict):
    snap_a, snap_b = snap_point(graph, a), snap_point(graph, b)
    return snap_a, snap_b, graph.section(snap_a, snap_b)


def traversals(graph: RoadGraph, pieces, orientation: str) -> list[tuple[int, float]]:
    """Directed edges walked in `orientation` ("ab" or "ba") with the covered
    fraction of each edge."""
    walked = [
        (2 * edge + (0 if end >= start else 1), abs(end - start))
        for edge, start, end in pieces
    ]
    if orientation == "ab":
        return walked
    return [(directed ^ 1, fraction) for directed, fraction in reversed(walked)]


def describe_section(network: Network, snap_a: Snap, snap_b: Snap, pieces) -> dict:
    graph = network.graph
    coords: list[list[float]] = []
    for edge, start, end in pieces:
        for point in graph.piece_coords(edge, start, end):
            if not coords or coords[-1] != point:
                coords.append(point)

    lengths = [graph.piece_length(*piece) for piece in pieces]
    total = sum(lengths)

    ways: list[int] = []
    for edge, _, _ in pieces:
        way = graph.edge_way[edge]
        if way not in ways:
            ways.append(way)

    tagged: dict[int, float] = defaultdict(float)
    free = 0.0
    for (edge, _, _), length in zip(pieces, lengths):
        segment = network.segments[graph.edge_way[edge]]
        free += segment.free_speed * length
        if segment.maxspeed:
            tagged[segment.maxspeed] += length

    return {
        "name": graph.dominant_name(pieces),
        "lengthM": round(total),
        "coords": coords,
        "middle": _point_along(coords, total / 2),
        "a": _snap_json(snap_a),
        "b": _snap_json(snap_b),
        "osmIds": [network.segments[way].id for way in ways],
        "originalSpeedKmh": max(tagged, key=tagged.get) if tagged else None,
        "assumedSpeedKmh": round(free / total),
        "directions": {
            orientation: all(
                graph.exists(directed)
                for directed, _ in traversals(graph, pieces, orientation)
            )
            for orientation in ("ab", "ba")
        },
        "osmIds": [network.segments[way].id for way in ways],
    }


def _snap_json(snap: Snap) -> dict:
    return {
        "lat": round(snap.lat, 6),
        "lon": round(snap.lon, 6),
        "edge": snap.edge,
        "t": round(snap.t, 6),
    }


def _point_along(coords: list[list[float]], target_m: float) -> dict:
    from traffic.roadgraph import distance_m

    walked = 0.0
    for a, b in zip(coords, coords[1:]):
        length = distance_m(a[0], a[1], b[0], b[1])
        if walked + length >= target_m and length > 0:
            ratio = (target_m - walked) / length
            return {
                "lat": round(a[0] + (b[0] - a[0]) * ratio, 6),
                "lon": round(a[1] + (b[1] - a[1]) * ratio, 6),
            }
        walked += length
    return {"lat": coords[-1][0], "lon": coords[-1][1]}


def parse_restrictions(network: Network, raw_items: list[dict]):
    """Turns API restrictions into `Restriction`s. Invalid ones are skipped and
    reported as `{id, code}` errors."""
    from traffic.model import ROAD_CLASSES  # noqa: F401  (kept for clarity)

    restrictions, errors = [], []
    for raw in raw_items:
        if raw.get("type") not in {"closure", "speed", "area"}:
            errors.append({"id": str(raw.get("id", "")), "code": "invalid_type"})
            continue
        if raw.get("direction", "both") not in DIRECTIONS:
            errors.append({"id": str(raw.get("id", "")), "code": "invalid_direction"})
            continue
        if raw["type"] == "speed" and (not isinstance(raw.get("max_speed"), int) or not 10 <= raw["max_speed"] <= 130):
            errors.append({"id": str(raw.get("id", "")), "code": "invalid_speed"})
            continue
        item = Restriction(
            id=str(raw.get("id", len(restrictions))),
            type=raw["type"],
            direction=raw.get("direction", "both"),
            max_speed=raw.get("max_speed"),
        )
        try:
            if item.type == "area":
                if not 0 < raw["radius_m"] <= 5000:
                    raise SelectionError("invalid_radius")
                item.ways = sorted(
                    network.ways_inside(raw["lat"], raw["lon"], raw["radius_m"])
                )
            else:
                _, _, item.pieces = resolve_pieces(network.graph, raw["a"], raw["b"])
            restrictions.append(item)
        except SelectionError as error:
            errors.append({"id": item.id, "code": error.code})
    return restrictions, errors


# Simulation -----------------------------------------------------------------


class Simulation:
    def __init__(self, network: Network, hour: int, restrictions: list[Restriction]):
        self.network = network
        self.graph = network.graph
        self.segments = network.segments
        self.base = network.baseline(hour)
        self.restrictions = restrictions

        self.load = list(self.base["load"])
        self.speed = list(self.base["speed"])
        self.fx: dict[int, list] = {}  # directed edge -> [closed, limit, limit_share]
        self.way_fx: dict[int, dict] = {}
        self.blocked: set[int] = set()
        self.shed: set[tuple[int, int]] = set()
        self.info = {
            r.id: {"flow": 0.0, "diverted": 0.0, "detour": None, "no_route": False}
            for r in restrictions
        }

        self._apply_effects()
        self._divert_closures()
        self._divert_speed_limits()

    # Effects on the graph

    def _orientations(self, restriction: Restriction) -> list[str]:
        return ["ab", "ba"] if restriction.direction == "both" else [restriction.direction]

    def _apply_effects(self) -> None:
        for r in self.restrictions:
            if r.type == "area":
                for way in r.ways:
                    for edge in self.graph.way_edges[way]:
                        for direction in (0, 1):
                            if self.graph.exists(2 * edge + direction):
                                self._fx(2 * edge + direction)[0] = 1.0
                continue
            for orientation in self._orientations(r):
                for directed, fraction in traversals(self.graph, r.pieces, orientation):
                    if not self.graph.exists(directed):
                        continue
                    effect = self._fx(directed)
                    if r.type == "closure":
                        effect[0] = max(effect[0], fraction)
                    else:
                        effect[1] = (
                            r.max_speed if effect[1] is None else min(effect[1], r.max_speed)
                        )
                        effect[2] = max(effect[2], fraction)

        self.blocked = {directed for directed, effect in self.fx.items() if effect[0] > 0}

        for directed, (closed, limit, limit_share) in self.fx.items():
            edge, direction = divmod(directed, 2)
            way = self.graph.edge_way[edge]
            length = self.graph.edge_len[edge]
            entry = self.way_fx.setdefault(way, {}).setdefault(direction, [0.0, None, 0.0])
            entry[0] += closed * length
            if limit is not None:
                # Closures win: the limited part can only use what is not closed
                share = limit_share if limit_share + closed <= 1 else 1 - closed
                entry[1] = limit if entry[1] is None else min(entry[1], limit)
                entry[2] += max(0.0, share) * length

        for way in self.way_fx:
            self.speed[way] = self.evaluate(way).speed

    def _fx(self, directed: int) -> list:
        return self.fx.setdefault(directed, [0.0, None, 0.0])

    # Per-way state

    def evaluate(self, way: int) -> Evaluation:
        segment = self.segments[way]
        free, capacity, load = segment.free_speed, segment.capacity, self.load[way]
        length = segment.length_m
        effect = self.way_fx.get(way, {})
        directions = [d for d in (0, 1) if d == 0 or not segment.oneway]

        if effect and all(
            effect.get(d, [0.0])[0] >= FULLY_CLOSED_SHARE * length for d in directions
        ):
            return Evaluation(0.0, CLOSED, 0.0, {})

        free_flow, ratio = congested_speed(free, load, capacity)
        binding = {
            d: (effect[d][1], min(effect[d][2], length))
            for d in directions
            if d in effect and effect[d][1] is not None and effect[d][1] < free_flow
            and effect[d][2] > 0
        }
        if not binding:
            return Evaluation(free_flow, level_of(ratio), free_flow, {})

        reduction = sum(
            (limited / length) / segment.directions * (1 - (0.5 + 0.5 * limit / free))
            for limit, limited in binding.values()
        )
        congested, ratio = congested_speed(free, load, capacity * (1 - reduction))

        limited_speed, direction_speeds = {}, []
        for d in directions:
            if d in binding:
                limit, limited = binding[d]
                on_limit = min(limit, congested)
                limited_speed[d] = on_limit
                time = limited / on_limit + (length - limited) / congested
                direction_speeds.append(length / time)
            else:
                direction_speeds.append(congested)
        return Evaluation(
            sum(direction_speeds) / len(direction_speeds),
            level_of(ratio),
            congested,
            limited_speed,
        )

    def seconds(self, walked, speed_of) -> float:
        total = 0.0
        for directed, fraction in walked:
            edge = directed >> 1
            way = self.graph.edge_way[edge]
            total += self.graph.edge_len[edge] * fraction / (max(speed_of(way, directed & 1), 1) / 3.6)
        return total

    # Flows

    def _flow(self, walked) -> float:
        """Length-weighted directional flow along `walked`, ignoring flow
        that was already taken away by a previous restriction."""
        weighted = length_sum = 0.0
        for directed, fraction in walked:
            edge, direction = divmod(directed, 2)
            way = self.graph.edge_way[edge]
            if (way, direction) in self.shed:
                continue
            length = self.graph.edge_len[edge] * fraction
            weighted += self.base["load"][way] / self.segments[way].directions * length
            length_sum += length
        return weighted / length_sum if length_sum else 0.0

    def _shed(self, walked, share: float) -> None:
        for directed, _ in walked:
            edge, direction = divmod(directed, 2)
            way = self.graph.edge_way[edge]
            if (way, direction) in self.shed:
                continue
            self.shed.add((way, direction))
            self.load[way] -= share * self.base["load"][way] / self.segments[way].directions

    def _ends(self, first: int, last: int):
        entry = self.graph.open_node(self.graph.tail(first), self.blocked, outgoing=True)
        exit_ = self.graph.open_node(self.graph.head(last), self.blocked, outgoing=False)
        return entry, exit_

    def _assign(self, pairs: dict) -> None:
        for (entry, exit_), pair in sorted(pairs.items(), key=lambda item: -item[1]["flow"]):
            steps = min(MAX_INCREMENTS, max(1, math.ceil(pair["flow"] / INCREMENT_FLOW_VPH)))
            routed = 0.0
            for step in range(steps):
                found = self.graph.shortest_path(
                    entry, exit_, self.speed, self.blocked, MAX_DETOUR_S
                )
                if found is None:
                    break
                seconds, path = found
                if step == 0:
                    pair["detour"] = seconds
                routed += pair["flow"] / steps
                self._load_path(path, pair["flow"] / steps)
            pair["routed"] = routed

    def _load_path(self, path: list[int], flow: float) -> None:
        for directed in path:
            edge = directed >> 1
            way = self.graph.edge_way[edge]
            self.load[way] += flow * self.graph.edge_len[edge] / self.segments[way].length_m
        for way in {self.graph.edge_way[d >> 1] for d in path}:
            self.speed[way] = self.evaluate(way).speed

    def _finish_pairs(self, pairs: dict, members: dict) -> None:
        self._assign(pairs)
        for key, pair in pairs.items():
            for rid, flow in members[key].items():
                info = self.info[rid]
                info["diverted"] += flow * pair["routed"] / pair["flow"] if pair["flow"] else 0
                if pair["detour"] is not None:
                    previous = info["detour"]
                    info["detour"] = pair["detour"] if previous is None else min(previous, pair["detour"])
                if pair["routed"] == 0:
                    info["no_route"] = True

    # Closures

    def _divert_closures(self) -> None:
        through = 1 - LOCAL_SHARE
        pairs: dict = {}
        members: dict = defaultdict(lambda: defaultdict(float))

        def add(key, flow, rid):
            pair = pairs.setdefault(key, {"flow": 0.0, "detour": None, "routed": 0.0})
            pair["flow"] += flow
            members[key][rid] += flow

        for r in self.restrictions:
            if r.type == "area":
                self._area_pairs(r, through, add)
            elif r.type == "closure":
                for orientation in self._orientations(r):
                    walked = traversals(self.graph, r.pieces, orientation)
                    if not all(self.graph.exists(d) for d, _ in walked):
                        continue
                    flow = self._flow(walked)
                    self._shed(walked, through)
                    self.info[r.id]["flow"] += flow
                    diverted = flow * through * (1 - CANCELLED_SHARE)
                    entry, exit_ = self._ends(walked[0][0], walked[-1][0])
                    if flow <= 0:
                        continue
                    if entry is None or exit_ is None:
                        self.info[r.id]["no_route"] = True
                    elif entry != exit_:
                        add((entry, exit_), diverted, r.id)

        for way in self.way_fx:
            self.speed[way] = self.evaluate(way).speed
        self._finish_pairs(pairs, members)

    def _area_pairs(self, r: Restriction, through: float, add) -> None:
        for way in r.ways:
            first, last = self.graph.way_nodes(way)
            for direction in (0, 1):
                if direction == 1 and self.segments[way].oneway:
                    continue
                if (way, direction) in self.shed:
                    continue
                self.shed.add((way, direction))
                flow = self.base["load"][way] / self.segments[way].directions
                self.info[r.id]["flow"] += flow
                source, target = (first, last) if direction == 0 else (last, first)
                entry = self.graph.open_node(source, self.blocked, outgoing=True)
                exit_ = self.graph.open_node(target, self.blocked, outgoing=False)
                if entry is None or exit_ is None:
                    self.info[r.id]["no_route"] = True
                elif entry != exit_:
                    add((entry, exit_), flow * through * (1 - CANCELLED_SHARE), r.id)
        for way in r.ways:
            self.load[way] = 0.0

    # Speed limits

    def _piece_speed(self, way: int, direction: int) -> float:
        evaluation = self.evaluate(way)
        return evaluation.limited_speed.get(direction, evaluation.congested_speed)

    def _divert_speed_limits(self) -> None:
        for r in self.restrictions:
            if r.type != "speed":
                continue
            for orientation in self._orientations(r):
                walked = traversals(self.graph, r.pieces, orientation)
                if not all(self.graph.exists(d) for d, _ in walked):
                    continue
                flow = self._flow(walked)
                if flow <= 0:
                    continue
                self.info[r.id]["flow"] += flow
                before = self.seconds(walked, lambda way, d: self.base["speed"][way])
                after = self.seconds(walked, self._piece_speed)
                entry, exit_ = self._ends(walked[0][0], walked[-1][0])
                if entry is None or exit_ is None or entry == exit_:
                    continue

                section = self.blocked | {d for d, _ in walked}
                alternative = self.graph.shortest_path(
                    entry, exit_, self.speed, section, MAX_DETOUR_S
                )
                if alternative is None:
                    continue

                def choice(seconds: float) -> float:
                    return 1 / (1 + math.exp((alternative[0] - seconds) / -(LOGIT_SCALE * seconds) * -1))

                share = max(0.0, choice_share(alternative[0], after) - choice_share(alternative[0], before))
                if share <= 0:
                    continue
                self._shed(walked, share)
                key = (entry, exit_)
                pair = {"flow": flow * share, "detour": None, "routed": 0.0}
                self._finish_pairs({key: pair}, {key: {r.id: flow * share}})

    # Result

    def result(self) -> dict:
        speed, level = [], []
        for way in range(len(self.segments)):
            evaluation = self.evaluate(way)
            speed.append(evaluation.speed)
            level.append(evaluation.level)

        restricted_m = 0.0
        by_edge: dict[int, float] = defaultdict(float)
        for directed, (closed, limit, limit_share) in self.fx.items():
            covered = max(closed, limit_share if limit is not None else 0.0)
            by_edge[directed >> 1] = max(by_edge[directed >> 1], covered)
        for edge, covered in by_edge.items():
            restricted_m += covered * self.graph.edge_len[edge]

        return {
            "speed": speed,
            "level": level,
            "restrictedLengthM": round(restricted_m),
            "restrictedWays": set(self.way_fx),
            "impacts": [self._impact(r) for r in self.restrictions],
            "load": self.load,
        }

    def _impact(self, r: Restriction) -> dict:
        info = self.info[r.id]
        impact = {"id": r.id, "type": r.type, "flowVph": round(info["flow"]),
                  "divertedVph": round(info["diverted"]),
                  "noAlternative": info["no_route"] and info["diverted"] == 0,
                  "detourSeconds": None if info["detour"] is None else round(info["detour"]),
                  "travelTimeBeforeS": None, "travelTimeAfterS": None}
        if r.type == "area":
            impact["lengthM"] = round(sum(self.segments[way].length_m for way in r.ways))
            return impact
        orientations = [o for o in self._orientations(r)
                        if all(self.graph.exists(d) for d, _ in traversals(self.graph, r.pieces, o))]
        if orientations:
            walks = [traversals(self.graph, r.pieces, o) for o in orientations]
            impact["travelTimeBeforeS"] = round(sum(self.seconds(w, lambda way, d: self.base["speed"][way]) for w in walks) / len(walks))
            if r.type == "speed":
                impact["travelTimeAfterS"] = round(sum(self.seconds(w, self._piece_speed) for w in walks) / len(walks))
        impact["lengthM"] = round(sum(self.graph.piece_length(*p) for p in r.pieces))
        return impact


def select_section(network: Network, a: dict, b: dict) -> dict:
    snap_a, snap_b, pieces = resolve_pieces(network.graph, a, b)
    return describe_section(network, snap_a, snap_b, pieces)


def run_simulation(network: Network, hour: int, raw_items: list[dict]) -> tuple[dict, list[dict]]:
    restrictions, errors = parse_restrictions(network, raw_items)
    simulation = Simulation(network, hour, restrictions)
    return simulation.result(), errors

def choice_share(alternative_s: float, section_s: float) -> float:
    """Logit probability of choosing the alternative over the section."""
    exponent = (alternative_s - section_s) / (LOGIT_SCALE * section_s)
    return 1 / (1 + math.exp(min(exponent, 50)))
