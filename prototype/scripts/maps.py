# /// script
# requires-python = ">=3.12"
# ///
"""Cuts one map file around all places of the private content, and a world overview, into private/mockups/maps/.

  uv run scripts/maps.py            # says how big they would be
  uv run scripts/maps.py cut        # cuts them at the same time; needs `pmtiles`. With names after it, only those files

Areas without places of their own can be added in private/mockups/more-boxes.json: [[west, south, east, north], ...].

The boxes are worked out from data.json, so no place is named here. Protomaps removes old builds: pass BUILD=YYYYMMDD
when the one below is gone.
"""
import json, math, os, subprocess, sys
from pathlib import Path

PRIVATE = Path(__file__).resolve().parents[2] / "private/mockups"
OUT = PRIVATE / "maps"
WORLD = f"https://build.protomaps.com/{os.environ.get('BUILD', '20261223')}.pmtiles"
KM = float(os.environ.get("KM", 3))      # how far the map reaches around each place


def boxes():
    seen = set()
    for p in json.loads((PRIVATE / "data.json").read_text())["places"]:
        if p.get("countryCode"): continue
        for l in p.get("locations", []):
            if l.get("lat") is None or l.get("lon") is None: continue
            up = KM / 111; side = up / max(0.1, math.cos(math.radians(l["lat"])))
            seen.add(tuple(round(v, 3) for v in (l["lon"] - side, l["lat"] - up, l["lon"] + side, l["lat"] + up)))
    return sorted(seen)


def region(file, list):
    rings = [[[[w, s], [e, s], [e, n], [w, n], [w, s]]] for w, s, e, n in list]
    file.write_text(json.dumps({"type": "Feature", "properties": {}, "geometry": {"type": "MultiPolygon", "coordinates": rings}}))
    return len(rings)


def main():
    cut, only = sys.argv[1:2] == ["cut"], sys.argv[2:]
    OUT.mkdir(parents=True, exist_ok=True)
    wanted = {"around-places": boxes(), "world": None}
    more = PRIVATE / "more-boxes.json"
    if more.exists(): wanted["more"] = json.loads(more.read_text())
    jobs = []
    for name, list in wanted.items():
        if only and name not in only: continue
        shape = PRIVATE / f"{name}.geojson"
        if list: print(name, region(shape, list), "boxes", flush=True)
        how = [f"--region={shape}", "--maxzoom=14"] if list else ["--maxzoom=7"]
        new = OUT / f"{name}.new"; new.unlink(missing_ok=True)
        jobs.append((name, new, subprocess.Popen(["pmtiles", "extract", WORLD, str(new), *how, "--download-threads=4", *(["-q"] if cut else ["--dry-run"])])))
    for name, new, job in jobs:
        if job.wait(): sys.exit(f"{name}: pmtiles stopped with {job.returncode}")
        if cut: new.replace(OUT / f"{name}.pmtiles"); print(name, (OUT / f"{name}.pmtiles").stat().st_size >> 20, "MB")


main()
