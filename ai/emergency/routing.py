"""Directed, modeled travel times from the existing OSM traffic graph."""

from collections import defaultdict
from heapq import heappop, heappush

from traffic.roadgraph import Snap


class Accessibility:
    def __init__(self, network, hour):
        self.graph = network.graph
        speeds = network.baseline(hour)["speed"]
        self.seconds = [
            metres * 3.6 / max(1, speeds[way])
            for metres, way in zip(self.graph.edge_len, self.graph.edge_way, strict=True)
        ]
        self.incoming = [[] for _ in self.graph.out_edges]
        for edges in self.graph.out_edges:
            for directed in edges:
                self.incoming[self.graph.head(directed)].append(directed ^ 1)

    def links(self, point: Snap, reverse: bool):
        """Legal partial-edge travel from a snapped position to its endpoints."""
        edge = point.edge
        for direction, fraction in [(0, 1 - point.t), (1, point.t)]:
            directed = 2 * edge + direction
            if fraction <= 1e-9 or self.graph.exists(directed ^ int(reverse)):
                yield (
                    self.graph.head(directed),
                    self.seconds[edge] * fraction,
                    self.graph.edge_len[edge] * fraction,
                )

    def search(self, facilities, kind, facility_id=None):
        selected = [
            facility for facility in facilities
            if facility["type"] == kind
            and (kind != "hospital" or facility.get("emergencyDepartment") is True)
            and (facility_id is None or facility["id"] == facility_id)
        ]
        return FacilityPaths(self, selected, reverse=kind == "hospital")


class FacilityPaths:
    def __init__(self, network, facilities, reverse):
        self.network = network
        self.reverse = reverse
        self.graph = graph = network.graph
        self.sources = {}
        self.by_edge = defaultdict(list)
        self.labels = {}
        self.previous = {}
        queue = []
        for facility in facilities:
            point = graph.snap(facility["lat"], facility["lon"])
            if point is None:
                continue
            facility_id = facility["id"]
            self.sources[facility_id] = point
            self.by_edge[point.edge].append(facility_id)
            for node, seconds, metres in network.links(point, reverse):
                self._offer(queue, node, (seconds, metres, facility_id), None)

        self.complete = bool(facilities) and len(self.sources) == len(facilities)
        adjacency = network.incoming if reverse else graph.out_edges
        while queue:
            label, node = heappop(queue)
            if label != self.labels[node]:
                continue
            seconds, metres, facility_id = label
            for directed in adjacency[node]:
                edge = directed // 2
                candidate = (seconds + network.seconds[edge], metres + graph.edge_len[edge], facility_id)
                self._offer(queue, graph.head(directed), candidate, (node, directed))

    def _offer(self, queue, node, label, previous):
        if node not in self.labels or label < self.labels[node]:
            self.labels[node] = label
            self.previous[node] = previous
            heappush(queue, (label, node))

    def find(self, point: Snap | None, geometry=False, include_edges=False):
        if point is None:
            return {"status": "missing"}
        matches = []
        for node, seconds, metres in self.network.links(point, not self.reverse):
            if node in self.labels:
                time, length, facility_id = self.labels[node]
                matches.append(((time + seconds, length + metres, facility_id), node))

        for facility_id in self.by_edge[point.edge]:
            start = self.sources[facility_id]
            fraction = point.t - start.t
            directed = 2 * point.edge + int(fraction < 0)
            if fraction == 0 or self.graph.exists(directed ^ int(self.reverse)):
                matches.append(((abs(fraction) * self.network.seconds[point.edge],
                                 abs(fraction) * self.graph.edge_len[point.edge], facility_id), None))

        if not matches:
            return {"status": "inaccessible" if self.complete else "missing"}
        (seconds, metres, facility_id), node = min(matches, key=lambda match: match[0])
        result = {
            "status": "available", "facilityId": facility_id,
            "seconds": seconds, "distanceM": round(metres),
        }
        if geometry or include_edges:
            pieces = list(self._pieces(point, node, self.sources[facility_id]))
            if include_edges:
                result["edges"] = {edge for edge, start, end in pieces if abs(start - end) > 1e-9}
            if geometry:
                coords = [(point.lat, point.lon)]
                coords.extend(self.graph.point_on_edge(edge, end) for edge, _, end in pieces)
                unique = [p for index, p in enumerate(coords) if index == 0 or p != coords[index - 1]]
                if len(unique) == 1:
                    unique.append(unique[0])
                result["coordinates"] = [[lon, lat] for lat, lon in (unique if self.reverse else unique[::-1])]
        return result

    def _pieces(self, point, node, source):
        if node is None:
            yield point.edge, point.t, source.t
            return
        yield point.edge, point.t, int(node == self.graph.edge_v[point.edge])
        tail = self.previous[node]
        while tail is not None:
            node, directed = tail
            edge, direction = divmod(directed, 2)
            yield edge, 1 - direction, direction
            tail = self.previous[node]
        yield source.edge, int(node == self.graph.edge_v[source.edge]), source.t


def intervention_routes(network, facilities, destination, hour, hospital_id, fire_station_id):
    access = Accessibility(network, hour)
    point = access.graph.snap(destination["lat"], destination["lon"])
    if point is None:
        return {"status": "missing", "hour": hour}
    return {
        "status": "available", "hour": hour,
        "hospital": access.search(facilities, "hospital", hospital_id).find(point, geometry=True),
        "fireStation": access.search(facilities, "fireStation", fire_station_id).find(point, geometry=True),
    }
