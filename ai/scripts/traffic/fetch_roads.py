"""Downloads the Bucharest main road network from OpenStreetMap (Overpass API)
and stores a compact version in data/roads.json.

Usage: python ai/scripts/fetch_roads.py [output_path]
"""

import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

# south, west, north, east
BBOX = (44.36, 25.99, 44.52, 26.22)
ROAD_CLASSES = "motorway|trunk|primary|secondary|tertiary"
ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


def fetch_overpass() -> list[dict]:
    south, west, north, east = BBOX
    query = (
        "[out:json][timeout:120];"
        f'way["highway"~"^({ROAD_CLASSES})$"]({south},{west},{north},{east});'
        "out geom tags;"
    )
    body = urllib.parse.urlencode({"data": query}).encode()

    last_error = None
    for url in ENDPOINTS:
        try:
            request = urllib.request.Request(
                url, data=body, headers={"User-Agent": "urban-digital-twin/1.0"}
            )
            with urllib.request.urlopen(request, timeout=150) as response:
                return json.load(response)["elements"]
        except Exception as error:  # try the next mirror
            last_error = error
            print(f"{url} failed: {error}", file=sys.stderr)
    raise SystemExit(f"Could not download roads: {last_error}")


def parse_int(value) -> int | None:
    try:
        return int(str(value).split()[0])
    except (ValueError, IndexError):
        return None


def to_segment(element: dict) -> dict:
    tags = element.get("tags", {})
    return {
        "id": element["id"],
        "name": tags.get("name") or tags.get("ref") or "",
        "highway": tags["highway"],
        "maxspeed": parse_int(tags.get("maxspeed")),
        "lanes": parse_int(tags.get("lanes")),
        "oneway": tags.get("oneway") == "yes",
        "coords": [[round(p["lat"], 5), round(p["lon"], 5)] for p in element["geometry"]],
    }


def main() -> None:
    output = Path(sys.argv[1] if len(sys.argv) > 1 else "data/roads.json")
    segments = [to_segment(e) for e in fetch_overpass() if e.get("geometry")]
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(
        json.dumps(segments, separators=(",", ":"), ensure_ascii=False), encoding="utf-8"
    )
    print(f"Saved {len(segments)} road segments to {output}")


if __name__ == "__main__":
    main()
