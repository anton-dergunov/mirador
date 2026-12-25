"""Borders and locations of areas (towns, regions) that have none, from OpenStreetMap through Nominatim.

    bin/mirador export > FOLDER/export.json
    uv run python scripts/vault/borders.py list FOLDER       what there is for each area; writes FOLDER/borders.json
    uv run python scripts/vault/borders.py write FOLDER      FOLDER/borders.yaml, what was chosen, as FOLDER/borders-change.json

The first result can be wrong: a town and a district much larger than it often share a name. So somebody reads the list and
writes FOLDER/borders.yaml, a line for each area by name: `R394037` takes that relation's border, `at: N8087537` only its
location, and a text says why there is neither. An area gets a location too, for what is near and for the search.
OpenStreetMap's data is under the ODbL; the map credits it.
"""

from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import httpx
import yaml
from locate import get

POINTS = 400
NOMINATIM = "https://nominatim.openstreetmap.org"


def areas(export: dict) -> list[dict]:
    """Regions and towns without a border, each with the names above it."""
    places = {p["id"]: p for p in export["places"] if not p.get("deleted")}
    kinds = {c["id"]: c.get("builtIn") for c in export["categories"]}
    out = []
    for p in places.values():
        if p.get("state") or p.get("border") or kinds.get((p.get("categoryIds") or [None])[0]) not in ("region", "city"):
            continue
        path, up = [], places.get(p.get("parentId"))
        while up:
            path.append(up)
            up = places.get(up.get("parentId"))
        out.append({"id": p["id"], "name": p["name"], "country": next((x["name"] for x in path if x.get("countryCode")), ""), "place": p})
    return sorted(out, key=lambda x: x["name"])


def thin(ring: list, tolerance: float) -> list:
    """Douglas and Peucker: leaves out points that are nearer than `tolerance` degrees to the line without them."""
    keep, parts = {0, len(ring) - 1}, [(0, len(ring) - 1)]
    k = math.cos(math.radians(ring[0][1]))
    if ring[0] == ring[-1]:  # a ring has no two ends: it is cut at the point farthest from its start
        far = max(range(len(ring)), key=lambda i: math.hypot((ring[i][0] - ring[0][0]) * k, ring[i][1] - ring[0][1]))
        keep.add(far)
        parts = [(0, far), (far, len(ring) - 1)]
    while parts:
        a, b = parts.pop()
        (x1, y1), (x2, y2) = ring[a], ring[b]
        dx, dy = (x2 - x1) * k, y2 - y1
        length, worst, at = math.hypot(dx, dy), 0.0, None
        for i in range(a + 1, b):
            px, py = (ring[i][0] - x1) * k, ring[i][1] - y1
            d = abs(dx * py - dy * px) / length if length else math.hypot(px, py)
            if d > worst:
                worst, at = d, i
        if at is not None and worst > tolerance:
            keep.add(at)
            parts += [(a, at), (at, b)]
    return [ring[i] for i in sorted(keep)]


def small(polygons: list) -> list:
    """At most POINTS points: coarser step by step, without what is too small to be seen beside the rest."""
    size = lambda r: max(max(p[i] for p in r) - min(p[i] for p in r) for i in (0, 1))
    whole, tolerance = max(size(p[0]) for p in polygons), 0.0001
    while True:
        out = [[thin(r, tolerance) for r in p if size(r) > whole / 100] for p in polygons if size(p[0]) > whole / 100]
        out = [p for p in ([r for r in p if len(r) >= 4] for p in out) if p]
        if sum(len(r) for p in out for r in p) <= POINTS:
            return [[[[round(x, 5), round(y, 5)] for x, y in r] for r in p] for p in out]
        tolerance *= 1.3


def list_(folder: Path) -> None:
    export = json.loads((folder / "export.json").read_text(encoding="utf-8"))["records"]
    found = {}
    with httpx.Client(timeout=30, headers={"User-Agent": "places-check/1.0"}) as http:
        for a in areas(export):
            rows = get(http, f"{NOMINATIM}/search", {"q": f"{a['name']}, {a['country']}", "format": "json", "limit": 5})
            found[a["name"]] = rows
            print(a["name"])
            for x in rows:
                s, n, w, e = map(float, x["boundingbox"])
                km = (round((e - w) * 111 * math.cos(math.radians(s))), round((n - s) * 111))
                print(f"    {x['osm_type'][0].upper()}{x['osm_id']}  {x['class']}:{x['type']} {x.get('addresstype')}  {km[0]} x {km[1]} km  {x['display_name'][:70]}")
            time.sleep(1.1)
    (folder / "borders.json").write_text(json.dumps(found, ensure_ascii=False, indent=1), encoding="utf-8")


def write(folder: Path) -> None:
    export = json.loads((folder / "export.json").read_text(encoding="utf-8"))
    chosen = yaml.safe_load((folder / "borders.yaml").read_text(encoding="utf-8"))
    all_, ops = areas(export["records"]), []
    if odd := chosen.keys() ^ {a["name"] for a in all_}:
        sys.exit(f"not in both borders.yaml and the collection: {sorted(odd)}")
    ref = lambda c: c["at"] if isinstance(c, dict) else c if c[1:].isdigit() else None
    refs = {a["name"]: r for a in all_ if (r := ref(chosen[a["name"]]))}
    with httpx.Client(timeout=30, headers={"User-Agent": "places-check/1.0"}) as http:
        rows = get(http, f"{NOMINATIM}/lookup", {"osm_ids": ",".join(refs.values()), "format": "json", "polygon_geojson": 1, "polygon_threshold": 0.0001})
    by_ref = {f"{x['osm_type'][0].upper()}{x['osm_id']}": x for x in rows}
    for a in all_:
        if not (r := refs.get(a["name"])):
            continue
        x, fields = by_ref[r], {}
        if not any(l.get("lat") is not None for l in a["place"].get("locations") or []):
            first, *rest = a["place"].get("locations") or [{}]
            fields["locations"] = [{**first, "lat": round(float(x["lat"]), 5), "lon": round(float(x["lon"]), 5), "precision": "approximate", "source": "OpenStreetMap"}, *rest]
        if not isinstance(chosen[a["name"]], dict):
            g = x["geojson"]
            polygons = small([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"])
            fields["border"] = {"polygons": polygons, "source": f"OpenStreetMap, relation {r[1:]}"}
        print(a["name"], r, sum(len(q) for p in fields.get("border", {}).get("polygons", []) for q in p), "points", [f for f in fields])
        ops.append({"op": "update", "collection": "places", "id": a["id"], "fields": fields, "seen": export["revision"]})
    (folder / "borders-change.json").write_text(json.dumps(ops, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    {"list": list_, "write": write}[sys.argv[1]](Path(sys.argv[2]))
