"""Directed road graph built from the OSM way geometries.

Every consecutive pair of vertices of an OSM way becomes an *edge*; vertices
shared by several ways (same coordinates) are the junctions. A directed edge
id is `2 * edge + direction` (0 = along the way's coordinate order, 1 = against
it); the reverse direction does not exist on one-way streets.

The module offers what the traffic restrictions need and nothing about demand:
snapping a point to the nearest road, selecting the connected road section
between two points (following the real geometry) and routing with A*.
"""

import heapq
import math
from collections import Counter, defaultdict

EARTH_RADIUS_M = 6_371_000
SNAP_RADIUS_M = 150
MAX_SECTION_M = 5000
MIN_SECTION_M = 10
MIN_PIECE_M = 0.5
MIN_ROUTE_SPEED_KMH = 5
MAX_ROUTE_SPEED_KMH = 130
GRID_DEG = 0.005
CITY_LATITUDE = 44.43


class SelectionError(Exception):
    """A road section could not be selected; `code` is a stable identifier."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class Snap:
    __slots__ = ("edge", "t", "lat", "lon", "distance_m")

    def __init__(self, edge: int, t: float, lat: float, lon: float, distance_m: float):
        self.edge = edge
        self.t = t
        self.lat = lat
        self.lon = lon
        self.distance_m = distance_m


def _to_meters(lat: float, lon: float) -> tuple[float, float]:
    # One projection for the whole city keeps distances consistent and cheap
    x = math.radians(lon) * math.cos(math.radians(CITY_LATITUDE)) * EARTH_RADIUS_M
    y = math.radians(lat) * EARTH_RADIUS_M
    return x, y


def distance_m(lat1, lon1, lat2, lon2) -> float:
    x1, y1 = _to_meters(lat1, lon1)
    x2, y2 = _to_meters(lat2, lon2)
    return math.hypot(x2 - x1, y2 - y1)


class RoadGraph:
    def __init__(self, ways):
        """`ways`: objects with `coords` ([[lat, lon], ...]), `oneway` and `name`."""
        self.node_index: dict[tuple[float, float], int] = {}
        self.node_xy: list[tuple[float, float]] = []

        self.edge_way: list[int] = []
        self.edge_u: list[int] = []
        self.edge_v: list[int] = []
        self.edge_len: list[float] = []
        self.edge_a: list[tuple[float, float]] = []
        self.edge_b: list[tuple[float, float]] = []
        self.way_edges: list[list[int]] = [[] for _ in ways]
        self.way_oneway = [bool(way.oneway) for way in ways]
        self.way_name = [way.name or "" for way in ways]

        for way_index, way in enumerate(ways):
            for a, b in zip(way.coords, way.coords[1:]):
                length = distance_m(a[0], a[1], b[0], b[1])
                if length < 0.01:
                    continue
                edge = len(self.edge_way)
                self.edge_way.append(way_index)
                self.edge_u.append(self._node(a))
                self.edge_v.append(self._node(b))
                self.edge_len.append(length)
                self.edge_a.append((a[0], a[1]))
                self.edge_b.append((b[0], b[1]))
                self.way_edges[way_index].append(edge)

        self.out_edges: list[list[int]] = [[] for _ in self.node_xy]
        self.undirected: list[list[tuple[int, int]]] = [[] for _ in self.node_xy]
        for edge in range(len(self.edge_way)):
            u, v = self.edge_u[edge], self.edge_v[edge]
            self.out_edges[u].append(2 * edge)
            if not self.way_oneway[self.edge_way[edge]]:
                self.out_edges[v].append(2 * edge + 1)
            self.undirected[u].append((edge, v))
            self.undirected[v].append((edge, u))

        self.grid: dict[tuple[int, int], set[int]] = defaultdict(set)
        for edge in range(len(self.edge_way)):
            for point in (self.edge_a[edge], self.edge_b[edge]):
                self.grid[self._cell(*point)].add(edge)

    def _node(self, point) -> int:
        key = (point[0], point[1])
        index = self.node_index.get(key)
        if index is None:
            index = len(self.node_xy)
            self.node_index[key] = index
            self.node_xy.append(_to_meters(*key))
        return index

    @staticmethod
    def _cell(lat: float, lon: float) -> tuple[int, int]:
        return (math.floor(lat / GRID_DEG), math.floor(lon / GRID_DEG))

    # Directed edges ------------------------------------------------------

    def exists(self, directed: int) -> bool:
        edge, direction = divmod(directed, 2)
        return direction == 0 or not self.way_oneway[self.edge_way[edge]]

    def tail(self, directed: int) -> int:
        edge, direction = divmod(directed, 2)
        return self.edge_u[edge] if direction == 0 else self.edge_v[edge]

    def head(self, directed: int) -> int:
        edge, direction = divmod(directed, 2)
        return self.edge_v[edge] if direction == 0 else self.edge_u[edge]

    def way_nodes(self, way: int) -> tuple[int, int]:
        """First and last node of a way, in coordinate order."""
        edges = self.way_edges[way]
        return self.edge_u[edges[0]], self.edge_v[edges[-1]]

    # Snapping ------------------------------------------------------------

    def point_on_edge(self, edge: int, t: float) -> tuple[float, float]:
        a, b = self.edge_a[edge], self.edge_b[edge]
        return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t

    def snap_from_edge(self, edge: int, t: float) -> Snap:
        if not 0 <= edge < len(self.edge_way) or not 0 <= t <= 1:
            raise SelectionError("invalid_point")
        lat, lon = self.point_on_edge(edge, t)
        return Snap(edge, t, lat, lon, 0.0)

    def snap(self, lat: float, lon: float, max_m: float = SNAP_RADIUS_M) -> Snap | None:
        px, py = _to_meters(lat, lon)
        reach = math.ceil(max_m / (111_000 * GRID_DEG)) + 1
        row, col = self._cell(lat, lon)
        candidates: set[int] = set()
        for d_row in range(-reach, reach + 1):
            for d_col in range(-reach, reach + 1):
                candidates |= self.grid.get((row + d_row, col + d_col), set())

        best: Snap | None = None
        for edge in candidates:
            ax, ay = self.node_xy[self.edge_u[edge]]
            bx, by = self.node_xy[self.edge_v[edge]]
            dx, dy = bx - ax, by - ay
            length_sq = dx * dx + dy * dy
            t = 0.0 if length_sq == 0 else ((px - ax) * dx + (py - ay) * dy) / length_sq
            t = min(1.0, max(0.0, t))
            distance = math.hypot(px - (ax + dx * t), py - (ay + dy * t))
            if distance <= max_m and (best is None or distance < best.distance_m):
                point = self.point_on_edge(edge, t)
                best = Snap(edge, t, point[0], point[1], distance)
        return best

    # Section selection ---------------------------------------------------

    def piece_length(self, edge: int, start: float, end: float) -> float:
        return abs(end - start) * self.edge_len[edge]

    def piece_coords(self, edge: int, start: float, end: float) -> list[list[float]]:
        a = self.point_on_edge(edge, start)
        b = self.point_on_edge(edge, end)
        return [[a[0], a[1]], [b[0], b[1]]]

    def section(self, a: Snap, b: Snap) -> list[tuple[int, float, float]]:
        """Pieces `(edge, from, to)` walked from A to B along one street.

        `from` and `to` are fractions along the edge (u to v); the first and
        last piece are only partially covered when the points fall inside an
        edge. Raises `SelectionError` for invalid or disconnected selections.
        """
        if a.edge == b.edge:
            pieces = [(a.edge, a.t, b.t)]
        else:
            pieces = self._connect(a, b)

        pieces = [p for p in pieces if self.piece_length(*p) >= MIN_PIECE_M]
        total = sum(self.piece_length(*p) for p in pieces)
        if total < MIN_SECTION_M:
            raise SelectionError("too_short")
        if total > MAX_SECTION_M:
            raise SelectionError("too_long")
        return pieces

    def _connect(self, a: Snap, b: Snap) -> list[tuple[int, float, float]]:
        names = {self.way_name[self.edge_way[a.edge]], self.way_name[self.edge_way[b.edge]]}
        starts = {
            self.edge_u[a.edge]: a.t * self.edge_len[a.edge],
            self.edge_v[a.edge]: (1 - a.t) * self.edge_len[a.edge],
        }
        ends = {
            self.edge_u[b.edge]: b.t * self.edge_len[b.edge],
            self.edge_v[b.edge]: (1 - b.t) * self.edge_len[b.edge],
        }

        best_total, best_node = math.inf, None
        cost = dict(starts)
        previous: dict[int, tuple[int, int] | None] = {node: None for node in starts}
        heap = [(c, node) for node, c in starts.items()]
        heapq.heapify(heap)
        limit = MAX_SECTION_M * 1.5

        while heap:
            current, node = heapq.heappop(heap)
            if current >= best_total or current > limit:
                break
            if current > cost.get(node, math.inf):
                continue
            if node in ends and current + ends[node] < best_total:
                best_total, best_node = current + ends[node], node
            for edge, other in self.undirected[node]:
                if edge in (a.edge, b.edge) or self.way_name[self.edge_way[edge]] not in names:
                    continue
                candidate = current + self.edge_len[edge]
                if candidate < cost.get(other, math.inf):
                    cost[other] = candidate
                    previous[other] = (node, edge)
                    heapq.heappush(heap, (candidate, other))

        if best_node is None:
            raise SelectionError("no_path")

        steps: list[tuple[int, int]] = []
        node = best_node
        while previous[node] is not None:
            origin, edge = previous[node]
            steps.append((origin, edge))
            node = origin
        steps.reverse()
        entry = node

        pieces = [(a.edge, a.t, 0.0 if entry == self.edge_u[a.edge] else 1.0)]
        for origin, edge in steps:
            pieces.append((edge, 0.0, 1.0) if self.edge_u[edge] == origin else (edge, 1.0, 0.0))
        pieces.append((b.edge, 0.0 if best_node == self.edge_u[b.edge] else 1.0, b.t))
        return pieces

    def dominant_name(self, pieces) -> str:
        lengths: Counter[str] = Counter()
        for edge, start, end in pieces:
            lengths[self.way_name[self.edge_way[edge]]] += self.piece_length(edge, start, end)
        named = [(name, length) for name, length in lengths.items() if name]
        return max(named, key=lambda item: item[1])[0] if named else ""

    # Routing -------------------------------------------------------------

    def shortest_path(
        self,
        source: int,
        target: int,
        way_speed_kmh,
        blocked: set[int] | frozenset[int] = frozenset(),
        max_seconds: float = math.inf,
    ) -> tuple[float, list[int]] | None:
        """A* by travel time; `way_speed_kmh[way]` is the current speed."""
        if source == target:
            return 0.0, []

        tx, ty = self.node_xy[target]
        fastest = MAX_ROUTE_SPEED_KMH / 3.6

        def heuristic(node: int) -> float:
            x, y = self.node_xy[node]
            return math.hypot(tx - x, ty - y) / fastest

        cost = {source: 0.0}
        previous: dict[int, int] = {}
        heap = [(heuristic(source), source)]
        done: set[int] = set()

        while heap:
            _, node = heapq.heappop(heap)
            if node in done:
                continue
            if node == target:
                path = []
                while node != source:
                    directed = previous[node]
                    path.append(directed)
                    node = self.tail(directed)
                path.reverse()
                return cost[target], path
            done.add(node)

            for directed in self.out_edges[node]:
                if directed in blocked:
                    continue
                edge = directed >> 1
                speed = max(MIN_ROUTE_SPEED_KMH, way_speed_kmh[self.edge_way[edge]])
                seconds = self.edge_len[edge] / (speed / 3.6)
                head = self.head(directed)
                candidate = cost[node] + seconds
                if candidate < cost.get(head, math.inf) and candidate <= max_seconds:
                    cost[head] = candidate
                    previous[head] = directed
                    heapq.heappush(heap, (candidate + heuristic(head), head))
        return None

    def open_node(self, node: int, closed: set[int], outgoing: bool, max_hops: int = 60) -> int | None:
        """Nearest node (through closed edges) that still has an open way out
        (`outgoing`) or in, so traffic can be routed from/to it."""

        def is_open(candidate: int) -> bool:
            if outgoing:
                return any(d not in closed for d in self.out_edges[candidate])
            return any(
                (2 * edge + (0 if self.edge_v[edge] == candidate else 1)) not in closed
                and self.exists(2 * edge + (0 if self.edge_v[edge] == candidate else 1))
                for edge, _ in self.undirected[candidate]
            )

        seen = {node}
        frontier = [node]
        for _ in range(max_hops + 1):
            for candidate in frontier:
                if is_open(candidate):
                    return candidate
            following = []
            for candidate in frontier:
                for _, other in self.undirected[candidate]:
                    if other not in seen:
                        seen.add(other)
                        following.append(other)
            frontier = following
            if not frontier:
                break
        return None
