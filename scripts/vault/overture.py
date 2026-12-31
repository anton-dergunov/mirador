"""Finds places by name in the open data of Overture Maps, for whole countries at once.

    uv run --with duckdb python scripts/vault/overture.py FOLDER... [--minutes N]     writes FOLDER/overture.json; can be stopped and resumed

The public search services are for a question now and then: after some hundred names they close the door. This data (businesses
and sights, from Meta, Foursquare, Microsoft and others; CDLA-Permissive 2.0 and Apache 2.0) is published for use in bulk, and
has addresses and sites. Nothing about the places is sent anywhere: the script reads the parts of the files that cover a
country, and compares the names here. It looks for places without coordinates, or for all of them with `--all`.

    {PLACE ID: [{lat, lon, name, kind, address, site, sure, closed}]}, the most similar name first
"""

from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path

import httpx
from facts import all_tasks
from missing import same_name, words

BUCKET = "overturemaps-us-west-2"
PLAIN = {"museum", "temple", "castle", "garden", "gardens", "park", "national", "market", "street", "beach", "house", "coffee", "restaurant", "palace", "square",
         "church", "cathedral", "monastery", "museo", "parque", "casa", "plaza", "calle", "teatro", "theatre", "theater", "station", "island", "mountain", "village",
         "bridge", "tower", "center", "centre", "gallery", "vegan", "vegetarian", "traditional", "historic", "ancient", "city", "town", "lake", "river", "food",
         "road", "hotel", "tour", "tours", "shop", "store", "hall", "royal", "art", "arts", "show", "bar", "cafe", "tea"}
CJK = re.compile(r"[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]")


def token(name: str) -> str | None:
    """The most telling part of a name, to search the data for: a whole name in a script without spaces, else its longest rare word."""
    if CJK.search(name):
        return re.sub(r"\s+", "", name) if len(name) > 1 else None
    own = sorted((w for w in words(name) if len(w) > 3), key=lambda w: (w in PLAIN, -len(w)))
    return own[0] if own and own[0] not in PLAIN else " ".join(re.findall(r"\w+", name.lower())) or None


def latest() -> str:
    text = httpx.get(f"https://{BUCKET}.s3.amazonaws.com/", params={"prefix": "release/", "delimiter": "/"}, timeout=30).raise_for_status().text
    return max(re.findall(r"release/(\d[^/<]*)/", text))


def main() -> None:
    import duckdb

    args, minutes = sys.argv[1:], 1e6
    if "--minutes" in args:
        i = args.index("--minutes")
        minutes, args = float(args[i + 1]), args[:i] + args[i + 2:]
    everything = "--all" in args
    folders, until = [Path(a) for a in args if not a.startswith("--")], time.monotonic() + 60 * minutes
    kept = {f.name: json.loads((f / "overture.json").read_text(encoding="utf-8")) if (f / "overture.json").exists() else {} for f in folders}
    parent, by_land = {f.name: f for f in folders}, {}
    for t in all_tasks(folders):
        if not t["area"] and (everything or not t["at"]) and t["id"] not in kept[t["folder"]]:
            by_land.setdefault(t["code"].upper(), []).append(t)
    db = duckdb.connect()
    db.execute("SET memory_limit='2GB'; SET temp_directory='/tmp/overture-duckdb'; SET threads=4; INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2'; SET s3_access_key_id=''; SET s3_secret_access_key=''")
    release = latest()
    files = f"read_parquet('s3://{BUCKET}/release/{release}/theme=places/type=place/*')"
    file = folders[0].parent / "boxes.json"  # of each country: south, north, west, east
    if not file.exists():
        rows = db.execute(f"""SELECT country, min(bbox.ymin), max(bbox.ymax), min(bbox.xmin), max(bbox.xmax)
            FROM read_parquet('s3://{BUCKET}/release/{release}/theme=divisions/type=division_area/*') WHERE subtype = 'country' GROUP BY country""").fetchall()
        file.write_text(json.dumps({r[0]: r[1:] for r in rows}), encoding="utf-8")
    boxes = json.loads(file.read_text(encoding="utf-8"))
    for land, todo in sorted(by_land.items(), key=lambda x: len(x[1])):
        if time.monotonic() > until:
            print("time is up; run it again")
            return
        if land not in boxes:
            print(f"{land}: no box, left out", flush=True)
            continue
        began, (south, north, west, east) = time.monotonic(), boxes[land]
        wanted = sorted({k for t in todo for n in (t["name"], *t["others"]) if (k := token(n))})
        db.execute("CREATE OR REPLACE TABLE wanted (t VARCHAR)")
        db.executemany("INSERT INTO wanted VALUES (?)", [[w] for w in wanted])
        rows = db.execute(f"""
            WITH near AS (SELECT names, bbox, addresses, websites, confidence, operating_status, basic_category,
                                 lower(strip_accents(names."primary" || ' | ' || coalesce(array_to_string(map_values(names.common), ' | '), ''))) AS said
                          FROM {files}
                          WHERE bbox.ymin BETWEEN ? AND ? AND bbox.xmin BETWEEN ? AND ? AND addresses[1].country = ?)
            SELECT names."primary", map_values(names.common), bbox.ymin, bbox.xmin, addresses[1].freeform, addresses[1].locality, websites[1], confidence,
                   operating_status, basic_category
            FROM near WHERE EXISTS (SELECT 1 FROM wanted WHERE contains(near.said, wanted.t))""", [south, north, west, east, land]).fetchall()
        found = 0
        for t in todo:
            names, best = [t["name"], *t["others"]], []
            for primary, common, lat, lon, street, town, site, sure, status, kind in rows:
                its = [n for n in (primary, *(common or [])) if n]
                if not any(same_name(a, b) for a in names for b in its):
                    continue
                odd = min(len(words(a) ^ words(b)) for a in names for b in its)
                best.append((odd, -(sure or 0), {"lat": round(lat, 6), "lon": round(lon, 6), "name": primary if primary == its[-1] or CJK.search(names[0]) else f"{primary} / {its[-1]}",
                                                 "kind": kind, "address": ", ".join(x for x in (street, town) if x), "site": site, "sure": round(sure or 0, 2),
                                                 **({"closed": status} if status and status != "open" else {})}))
            kept[t["folder"]][t["id"]] = [x for *_, x in sorted(best, key=lambda x: x[:2])[:12]]
            found += bool(best)
        for name in {t["folder"] for t in todo}:
            (parent[name] / "overture.json").write_text(json.dumps(kept[name], ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"{land}: {found} of {len(todo)} found among {len(rows)} similar ones, {time.monotonic() - began:.0f} s", flush=True)
    print(f"all done, release {release}")


if __name__ == "__main__":
    main()
