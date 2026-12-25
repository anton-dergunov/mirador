"""Compares the locations in FOLDER/import.json with what OpenStreetMap (Nominatim, Photon) and Wikipedia say.

    uv run python scripts/vault/locate.py FOLDER [COUNTRY]        writes FOLDER/locations.json; can be stopped and resumed

It changes nothing. Only the place's name and the country are sent, about one place a second. A location that no source
has within 300 m is doubtful: the note is wrong, or the search found something else, or it is a large park or a walk.
"""

from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import httpx

AGREE_METRES = 300


def metres(a, b) -> float:
    (lat1, lon1), (lat2, lon2) = ([math.radians(x) for x in p] for p in (a, b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def verdict(here, found: dict) -> tuple[str, str | None, int | None]:
    """ok, doubtful or unknown (nobody answered), with the nearest source and its distance."""
    if not found:
        return "unknown", None, None
    source, d = min(((s, metres(here, p)) for s, p in found.items()), key=lambda x: x[1])
    return ("ok" if d <= AGREE_METRES else "doubtful"), source, round(d)


def get(http, url: str, params: dict):
    """The answer as JSON. A service that asks for a pause gets one, twice."""
    for pause in (10, 30, None):
        r = http.get(url, params=params)
        if r.status_code != 429 or pause is None:
            return r.raise_for_status().json()
        after = r.headers.get("retry-after", "")
        time.sleep(min(int(after), 60) if after.isdigit() else pause)


def nominatim(http, name, country):
    d = get(http, "https://nominatim.openstreetmap.org/search", {"q": f"{name}, {country}", "format": "json", "limit": 1})
    return (float(d[0]["lat"]), float(d[0]["lon"])) if d else None


def photon(http, name, country):
    d = get(http, "https://photon.komoot.io/api/", {"q": f"{name}, {country}", "limit": 1})
    if not d.get("features"):
        return None
    lon, lat = d["features"][0]["geometry"]["coordinates"]
    return lat, lon


def wikipedia(http, name, country):
    d = get(http, "https://en.wikipedia.org/w/api.php", {
        "action": "query", "generator": "search", "gsrsearch": name, "gsrlimit": 1, "prop": "coordinates", "format": "json"})
    for page in d.get("query", {}).get("pages", {}).values():
        if c := page.get("coordinates"):
            return c[0]["lat"], c[0]["lon"]
    return None


def main():
    folder, country = Path(sys.argv[1]), sys.argv[2] if len(sys.argv) > 2 else "United Kingdom"
    file = folder / "locations.json"
    done = json.loads(file.read_text()) if file.exists() else {}
    records = json.loads((folder / "import.json").read_text(encoding="utf-8"))["records"]
    # One that a source failed to answer about is asked again, unless another source has confirmed it.
    settled = {k for k, x in done.items() if x["verdict"] == "ok" or "failed" not in x}
    with httpx.Client(timeout=15, headers={"User-Agent": "places-check/1.0"}) as http:
        for r in records:
            at = (r["fields"].get("locations") or [{}])[0]
            if r["collection"] != "places" or at.get("lat") is None or r["key"] in settled:
                continue
            here, found, failed = (at["lat"], at["lon"]), {}, []
            for ask in (nominatim, photon, wikipedia):
                try:
                    if p := ask(http, r["fields"]["name"], country):
                        found[ask.__name__] = p
                except (httpx.HTTPError, ValueError) as e:
                    failed.append(f"{ask.__name__}: {type(e).__name__}")
            what, source, d = verdict(here, found)
            done[r["key"]] = {"name": r["fields"]["name"], "here": here, "verdict": what, "nearest": source, "metres": d,
                              "found": found, **({"failed": failed} if failed else {})}
            file.write_text(json.dumps(done, ensure_ascii=False, indent=1), encoding="utf-8")
            time.sleep(1.1)
    print({v: sum(x["verdict"] == v for x in done.values()) for v in ("ok", "doubtful", "unknown")},
          sum("failed" in x for x in done.values()), "with a source that failed")


if __name__ == "__main__":
    main()
