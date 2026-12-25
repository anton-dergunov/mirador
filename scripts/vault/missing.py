"""Looks up places that have no coordinates yet, in OpenStreetMap (Nominatim, Photon) and Wikipedia, and sorts what was found.

    bin/mirador export > FOLDER/export.json
    uv run python scripts/vault/missing.py ask FOLDER        writes FOLDER/missing.json; can be stopped and resumed
    uv run python scripts/vault/missing.py sort FOLDER       writes FOLDER/found.json (clear) and FOLDER/doubtful.json
    uv run python scripts/vault/missing.py write FOLDER      writes FOLDER/locations-change.json for `bin/mirador apply`, and
                                                             FOLDER/locations-review.md, what is left for the owner

It changes no record. Only the place's name, its area, label or address, and the country are sent, about one request a
second to each service, the three at the same time; Wikipedia gets 50 names in one request.

Clear is what two services have within 300 m of each other, under the same name, and where the place is said to be: in its
area, or near the label it has. Large things, such as a moor or a river, may differ by more, and are approximate.
Clear isn't certain: Nominatim and Photon read the same data, so their agreement says only that the search was. A chain, a
street named after a ship, or a branch far from the address on record all look clear. So somebody reads both lists, and
FOLDER/picks.yaml says what is taken instead: a candidate (n0, p1, w0, with ~ for approximate), [lat, lon], or why nothing is.
"""

from __future__ import annotations

import json
import re
import sys
import threading
import time
import unicodedata
from pathlib import Path

import httpx
import yaml
from locate import AGREE_METRES, get, metres

PAUSE = 1.1
WIDE_METRES = 3000  # for what is large itself
WIDE = re.compile(r"natural|landscape|walk|cycling|beach|swimming|wildlife", re.I)
SMALL_WORDS = {"the", "and", "of", "in", "at", "st", "saint", "london", "cafe", "museum", "castle", "garden", "gardens", "park", "zoo"}


def words(name: str) -> set[str]:
    flat = "".join(c for c in unicodedata.normalize("NFKD", name.lower()) if not unicodedata.combining(c))
    return set(re.findall(r"[a-z0-9]+", re.sub(r"['’`]", "", flat)))


def same_name(mine: str, theirs: str) -> bool:
    """Every telling word of the shorter name is in the longer one."""
    a, b = words(mine), words(theirs)
    a, b = (a - SMALL_WORDS or a), (b - SMALL_WORDS or b)
    return bool(a and b) and (a <= b or b <= a)


def inside(spot, box, margin_km: float) -> bool:
    south, north, west, east = box
    up, aside = margin_km / 111.2, margin_km / 65
    return south - up <= spot[0] <= north + up and west - aside <= spot[1] <= east + aside


def decide(name: str, wide: bool, found: dict[str, list], box=None) -> dict | None:
    """The spot that two services agree on. `found` has a list of (lat, lon, name) for each service; `box` is where it should be."""
    reach = WIDE_METRES if wide else AGREE_METRES
    fits = {s: [c for c in list_ if same_name(name, c[2]) and (box is None or inside(c, box, 3))] for s, list_ in found.items()}
    best = None
    names = list(fits)
    for i, s in enumerate(names):
        for t in names[i + 1:]:
            for m, a in enumerate(fits[s]):
                for n, b in enumerate(fits[t]):
                    d = metres(a[:2], b[:2])
                    if d <= reach and (best is None or m + n < best["rank"]):
                        best = {"lat": a[0], "lon": a[1], "by": [s, t], "metres": round(d), "rank": m + n, "called": a[2]}
    if best and any(metres((best["lat"], best["lon"]), c[:2]) > 3 * WIDE_METRES for list_ in fits.values() for c in list_) and box is None:
        return None  # there are several of that name in the country, and nothing says which
    return best


# ---- what is asked


def tasks(export: dict) -> list[dict]:
    """One for each place without coordinates, and one for each label where it has several."""
    places = {p["id"]: p for p in export["places"] if not p.get("deleted")}
    categories = {c["id"]: c for c in export["categories"]}
    kind = lambda p: categories.get((p.get("categoryIds") or [None])[0], {})
    out = []
    for p in places.values():
        if p.get("state") or kind(p).get("builtIn"):
            continue
        path, up = [], places.get(p.get("parentId"))
        while up:
            path.append(up)
            up = places.get(up.get("parentId"))
        country = next((x["name"] for x in path if x.get("countryCode")), "")
        area = next((x["name"] for x in path if kind(x).get("builtIn") in ("city", "region")), None)
        for i, l in enumerate(p.get("locations") or [{}]):
            if l.get("lat") is None:
                out.append({"key": f"{p['id']}|{i}", "id": p["id"], "index": i, "name": p["name"], "area": area, "country": country,
                            "label": l.get("label"), "address": l.get("address"), "wide": bool(WIDE.search(kind(p).get("name", ""))),
                            "category": kind(p).get("name")})
    return out


def hint(t: dict) -> str | None:
    """Where it should be, in words: the label within the area, or the area."""
    parts = [x for x in (t["label"], t["area"]) if x]
    return ", ".join([*parts, t["country"]]) if parts else None


def queries(t: dict) -> list[str]:
    return list(dict.fromkeys(", ".join(x for x in (t["name"], near, t["country"]) if x) for near in (t["label"], t["area"], None)))


def nominatim(http, q):
    d = get(http, "https://nominatim.openstreetmap.org/search", {"q": q, "format": "json", "limit": 4})
    return [(float(x["lat"]), float(x["lon"]), x.get("name") or x["display_name"].split(",")[0]) for x in d]


def photon(http, q):
    d = get(http, "https://photon.komoot.io/api/", {"q": q, "limit": 5, "lang": "en"})
    return [(f["geometry"]["coordinates"][1], f["geometry"]["coordinates"][0], f["properties"].get("name") or "") for f in d.get("features", [])]


def wikipedia(http, todo: list[dict]) -> dict[str, list]:
    """By title, 50 in one request: searching for each place alone is refused after a few dozen."""
    titles = {t["key"]: list(dict.fromkeys(x for x in (t["name"], *(f"{t['name']}, {w}" for w in (t["area"], t["label"]) if w)))) for t in todo}
    every, spots = sorted({x for list_ in titles.values() for x in list_}), {}
    for i in range(0, len(every), 50):
        d = get(http, "https://en.wikipedia.org/w/api.php", {"action": "query", "titles": "|".join(every[i:i + 50]), "redirects": 1, "prop": "coordinates", "colimit": "max", "format": "json", "formatversion": 2})["query"]
        at = {x["title"]: (x["coordinates"][0]["lat"], x["coordinates"][0]["lon"]) for x in d.get("pages", []) if x.get("coordinates")}
        called = {x: x for x in every[i:i + 50]}
        for step in (*d.get("normalized", []), *d.get("redirects", [])):
            called = {k: step["to"] if v == step["from"] else v for k, v in called.items()}
        spots |= {k: at[v] for k, v in called.items() if v in at}
        time.sleep(5)
    # The title was asked for by my name, so that is its name here, wherever it leads.
    return {t["key"]: [(*spots[x], t["name"]) for x in titles[t["key"]] if x in spots] for t in todo}


def ask(folder: Path) -> None:
    export, file = json.loads((folder / "export.json").read_text(encoding="utf-8"))["records"], folder / "missing.json"
    done = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}
    for part in ("hints", "nominatim", "photon", "wikipedia"):
        done.setdefault(part, {})
    todo, lock = tasks(export), threading.Lock()

    def keep(part, key, value):
        with lock:
            done[part][key] = value

    def slowly(jobs, one):
        with httpx.Client(timeout=15, headers={"User-Agent": "places-check/1.0"}) as http:
            for job in jobs:
                began = time.monotonic()
                try:
                    one(http, job)
                except (httpx.HTTPError, ValueError, KeyError) as e:
                    print(f"{one.__name__}: {type(e).__name__}", file=sys.stderr)  # asked again the next time
                time.sleep(max(0, PAUSE - (time.monotonic() - began)))

    def service(part, fn):
        def every(http, t):
            found = []
            for i, q in enumerate(queries(t)):
                if i:
                    time.sleep(PAUSE)
                found += [c for c in fn(http, q) if c not in found]
                if any(same_name(t["name"], c[2]) for c in found):
                    break
            keep(part, t["key"], found)
        slowly([t for t in todo if t["key"] not in done[part]], every)

    def with_hints():
        def where(http, h):
            d = get(http, "https://nominatim.openstreetmap.org/search", {"q": h, "format": "json", "limit": 1})
            keep("hints", h, [float(x) for x in d[0]["boundingbox"]] if d else None)
        slowly(sorted({h for t in todo if (h := hint(t)) and h not in done["hints"]}), where)
        service("nominatim", nominatim)

    def with_titles():
        if left := [t for t in todo if t["key"] not in done["wikipedia"]]:
            with httpx.Client(timeout=15, headers={"User-Agent": "places-check/1.0"}) as http:
                for key, found in wikipedia(http, left).items():
                    keep("wikipedia", key, found)

    threads = [threading.Thread(target=with_hints), threading.Thread(target=service, args=("photon", photon)), threading.Thread(target=with_titles)]
    for x in threads:
        x.start()
    while any(x.is_alive() for x in threads):
        time.sleep(5)
        with lock:
            file.write_text(json.dumps(done, ensure_ascii=False, indent=1), encoding="utf-8")
    file.write_text(json.dumps(done, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(todo)} looked for:", {p: len(done[p]) for p in done})


def sort(folder: Path) -> None:
    export = json.loads((folder / "export.json").read_text(encoding="utf-8"))["records"]
    done = json.loads((folder / "missing.json").read_text(encoding="utf-8"))
    found, doubtful = [], []
    for t in tasks(export):
        candidates = {s: done[s].get(t["key"], []) for s in ("nominatim", "photon", "wikipedia")}
        h = hint(t)
        best = decide(t["name"], t["wide"], candidates, done["hints"].get(h) if h else None)
        (found if best else doubtful).append({**t, **({"spot": best} if best else {"found": candidates})})
    for name, rows in (("found", found), ("doubtful", doubtful)):
        (folder / f"{name}.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(found)} clear, {len(doubtful)} doubtful")


SERVICES = {"n": "nominatim", "p": "photon", "w": "wikipedia"}


def pick(choice, candidates: dict[str, list]) -> dict | None:
    """The location that a line of picks.yaml stands for; None when it gives a reason instead."""
    if isinstance(choice, list):
        return {"lat": choice[0], "lon": choice[1], "precision": "approximate" if "~" in choice else "exact", "source": "OpenStreetMap"}
    if m := re.fullmatch(r"([npw])(\d)(~?)", choice):
        lat, lon = candidates[SERVICES[m[1]]][int(m[2])][:2]
        return {"lat": round(lat, 6), "lon": round(lon, 6), "precision": "approximate" if m[3] else "exact",
                "source": "Wikipedia" if m[1] == "w" else "OpenStreetMap"}
    return None


def write(folder: Path) -> None:
    export = json.loads((folder / "export.json").read_text(encoding="utf-8"))
    done = json.loads((folder / "missing.json").read_text(encoding="utf-8"))
    picks = yaml.safe_load((folder / "picks.yaml").read_text(encoding="utf-8"))
    clear = {t["key"]: t["spot"] for t in json.loads((folder / "found.json").read_text(encoding="utf-8"))}
    places, new, left, used = {p["id"]: p for p in export["records"]["places"]}, {}, [], set()
    for t in tasks(export["records"]):
        name = next((n for n in (f"{t['name']}|{t['label']}", f"{t['name']}|{t['area']}", t["name"]) if n in picks), None)
        candidates = {s: done[s].get(t["key"], []) for s in SERVICES.values()}
        used.add(name)
        if name:
            spot = pick(picks[name], candidates)
        elif c := clear.get(t["key"]):
            spot = {"lat": round(c["lat"], 6), "lon": round(c["lon"], 6), "precision": "exact", "source": "OpenStreetMap" if "photon" in c["by"] or "nominatim" in c["by"] else "Wikipedia"}
        else:
            spot = None
        if spot:
            list_ = new.setdefault(t["id"], [dict(l) for l in places[t["id"]].get("locations") or [{}]])
            list_[t["index"]] |= spot
        else:
            left.append((t, picks[name] if name else "not found"))
    if odd := picks.keys() - used:
        sys.exit(f"picks.yaml names what isn't missing: {sorted(odd)}")
    ops = [{"op": "update", "collection": "places", "id": i, "fields": {"locations": l}, "seen": export["revision"]} for i, l in new.items()]
    (folder / "locations-change.json").write_text(json.dumps(ops, ensure_ascii=False, indent=1), encoding="utf-8")
    lines = ["# Places that still have no location", "", f"{len(left)} of them. Set one in the app, on the place's page, or say where it is.", ""]
    lines += [f"- **{t['name']}**{f' ({t['label']})' if t['label'] else ''}, {t['area'] or t['country']}: {why}" for t, why in sorted(left, key=lambda x: (x[0]["area"] or "~", x[0]["name"]))]
    (folder / "locations-review.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"{len(ops)} places get a location, {len(left)} entries are left")

if __name__ == "__main__":
    {"ask": ask, "sort": sort, "write": write}[sys.argv[1]](Path(sys.argv[2]))
