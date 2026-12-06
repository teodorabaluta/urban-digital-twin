"""Extract exact-address candidates locally from a Geofabrik OSM PBF using pyosmium."""

import argparse
import json
from datetime import datetime
from pathlib import Path

import osmium


def point(locations):
    valid = [location for location in locations if location.valid()]
    if not valid or len(valid) != len(locations):
        return None
    lat = (min(loc.lat for loc in valid) + max(loc.lat for loc in valid)) / 2
    lon = (min(loc.lon for loc in valid) + max(loc.lon for loc in valid)) / 2
    return (lat, lon) if 44.31 < lat < 44.58 and 25.88 < lon < 26.34 else None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extract", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with osmium.io.Reader(str(args.extract)) as reader:
        source_date = reader.header().get("osmosis_replication_timestamp")
    if not source_date or datetime.fromisoformat(source_date).tzinfo is None:
        parser.error("The extract must include a source timestamp")

    records = []
    objects = osmium.FileProcessor(str(args.extract)).with_locations().with_filter(
        osmium.filter.KeyFilter("addr:housenumber"),
    )
    for obj in objects:
        street, number = obj.tags.get("addr:street"), obj.tags.get("addr:housenumber")
        if not street or not number:
            continue
        if isinstance(obj, osmium.osm.Node):
            coordinates = point([obj.location])
        elif isinstance(obj, osmium.osm.Way) and obj.is_closed():
            coordinates = point([node.location for node in obj.nodes])
        else:
            continue
        if coordinates:
            lat, lon = coordinates
            records.append({"lat": lat, "lon": lon, "street": street, "number": number})

    with args.output.open("x", encoding="utf-8") as output:
        json.dump({"sourceDate": source_date, "records": records}, output, ensure_ascii=False)
    print(f"Extracted {len(records)} OSM addresses from {source_date}")


if __name__ == "__main__":
    main()
