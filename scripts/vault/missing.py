"""Looks up places that have no coordinates yet, in OpenStreetMap (Nominatim, Photon) and Wikipedia, and sorts what was found.

    bin/mirador export > FOLDER/export.json
    uv run python scripts/vault/missing.py ask FOLDER        writes FOLDER/missing.json; can be stopped and resumed
    uv run python scripts/vault/missing.py sort FOLDER       writes FOLDER/found.json (clear), FOLDER/doubtful.json,
                                                             and both to read in FOLDER/candidates.txt
    uv run python scripts/vault/missing.py write FOLDER      writes FOLDER/locations-change.json for `bin/mirador apply`, and
                                                             FOLDER/locations-review.md, what is left for the owner

It changes no record. Only the place's name, its area, label or address, and the country are sent, about one request a
second to each service, the three at the same time; Wikipedia gets 50 names in one request.

Clear is what two services have within 300 m of each other, under the same name, and where the place is said to be: in its
area, or near the label it has. Large things, such as a moor or a river, may differ by more, and are approximate.
Clear isn't certain: Nominatim and Photon read the same data, so their agreement says only that the search was. A chain, a
street named after a ship, or a branch far from the address on record all look clear. So somebody reads both lists, and
FOLDER/picks.yaml says what is taken instead: a candidate (n0, p1, w0, v0, with ~ for approximate), [lat, lon], or why nothing is.

FOLDER/look.yaml says what to look for instead of a name that nobody knows, `Mint House: "Casa de la Moneda, Potosí"`; the
next `ask` looks for it, and what it finds is always read by somebody.

With `--mine` after FOLDER only the places of its import.json are looked at, for a collection with many countries. Names in the
local script are looked for as well. `ask --mine --minutes 25` stops after that time and says whether something is left.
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

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))
from mirador.importing import record_id

PAUSE = 1.1
SERVICES = {"n": "nominatim", "p": "photon", "w": "wikipedia", "v": "wikivoyage", "o": "overture", "g": "google"}
WIDE_METRES = 3000  # for what is large itself
WIDE = re.compile(r"natural|landscape|walk|cycling|beach|swimming|wildlife", re.IGNORECASE)
SMALL_WORDS = {"the", "and", "of", "in", "at", "st", "saint", "london", "cafe", "museum", "castle", "garden", "gardens", "park", "zoo"}


def words(name: str) -> set[str]:
    flat = "".join(c for c in unicodedata.normalize("NFKD", name.lower()) if not unicodedata.combining(c))
    return set(re.findall(r"\w+", re.sub(r"['’`]", "", flat)))


def same_name(mine: str, theirs: str) -> bool:
    """Every telling word of the shorter name is in the longer one."""
    a, b = words(mine), words(theirs)
    a, b = (a - SMALL_WORDS or a), (b - SMALL_WORDS or b)
    return bool(a and b) and (a <= b or b <= a)


def inside(spot, box, margin_km: float) -> bool:
    south, north, west, east = box
    up, aside = margin_km / 111.2, margin_km / 65
    return south - up <= spot[0] <= north + up and west - aside <= spot[1] <= east + aside


def decide(name: str, wide: bool, found: dict[str, list], box=None, others=(), country=None) -> dict | None:
    """The spot that two services agree on. `found` has a list of (lat, lon, name) for each service; `box` is where it should be."""
    reach = WIDE_METRES if wide else AGREE_METRES
    fits = {s: [c for c in list_ if any(same_name(n, c[2]) for n in (name, *others)) and (box is None or inside(c, box, 3))] for s, list_ in found.items()}
    best = None
    names = list(fits)
    for i, s in enumerate(names):
        for t in names[i + 1:]:
            for m, a in enumerate(fits[s]):
                for n, b in enumerate(fits[t]):
                    d = metres(a[:2], b[:2])
                    if d <= reach and (best is None or m + n < best["rank"]):
                        best = {"lat": a[0], "lon": a[1], "by": [s, t], "metres": round(d), "rank": m + n, "called": a[2]}
    if best and best["rank"] == 0 and country:  # the first answer of both, and in the right country
        return best if inside((best["lat"], best["lon"]), country, 3) else None
    if best and any(metres((best["lat"], best["lon"]), c[:2]) > 3 * WIDE_METRES for list_ in fits.values() for c in list_) and box is None:
        return None  # there are several of that name in the country, and nothing says which
    return best


# ---- what is asked


def mine(folder: Path) -> set[str] | None:
    """The ids that the folder brought in, if `--mine` asks for that."""
    if "--mine" not in sys.argv:
        return None
    file = json.loads((folder / "import.json").read_text(encoding="utf-8"))
    return {record_id(file["source"], r["key"]) for r in file["records"] if r["collection"] == "places"}


def instead(folder: Path) -> dict[str, str]:
    file = folder / "look.yaml"
    return (yaml.safe_load(file.read_text(encoding="utf-8")) or {}) if file.exists() else {}


def tasks(export: dict, only: set[str] | None = None, look: dict | None = None, where: dict | None = None) -> list[dict]:
    """One for each place without coordinates, and one for each label where it has several."""
    places = {p["id"]: p for p in export["places"] if not p.get("deleted")}
    categories = {c["id"]: c for c in export["categories"]}
    kind = lambda p: categories.get((p.get("categoryIds") or [None])[0], {})
    out = []
    for p in places.values():
        if p.get("state") or kind(p).get("builtIn") or (only is not None and p["id"] not in only):
            continue
        path, up = [], places.get(p.get("parentId"))
        while up:
            path.append(up)
            up = places.get(up.get("parentId"))
        country, code = next(((x["name"], x["countryCode"].lower()) for x in path if x.get("countryCode")), ("", ""))
        area = next((x["name"] for x in path if kind(x).get("builtIn") in ("city", "region")), None)
        centre = next((where[x["id"]] for x in path if x["id"] in where and not x.get("countryCode")), None) if where else None
        for i, l in enumerate(p.get("locations") or [{}]):
            if l.get("lat") is None:
                out.append({"key": f"{p['id']}|{i}", "id": p["id"], "index": i, "name": p["name"], "others": p.get("otherNames") or [], "area": area, "country": country, "code": code,
                            "label": l.get("label"), "address": l.get("address"), "wide": bool(WIDE.search(kind(p).get("name", ""))),
                            "category": kind(p).get("name"), "look": (look or {}).get(p["name"]), "centre": centre})
    return out


def hint(t: dict) -> str | None:
    """Where it should be, in words: the label within the area, or the area."""
    parts = [x for x in (t["label"], t["area"]) if x]
    return ", ".join([*parts, t["country"]]) if parts else None


def queries(t: dict) -> list[str]:
    if t.get("look"):
        return [f"{t['look']}, {t['country']}"]
    said = [", ".join(x for x in (t["name"], near, t["country"]) if x) for near in (t["label"], t["area"], None)]
    return list(dict.fromkeys([*said[:2], *(f"{o}, {t['country']}" for o in t.get("others", [])[:2]), said[2]]))


def nominatim(http, q, code="", box=None):
    d = get(http, "https://nominatim.openstreetmap.org/search", {"q": q, "format": "json", "limit": 4, "accept-language": "en"} | ({"countrycodes": code} if code else {}))
    return [(float(x["lat"]), float(x["lon"]), x.get("name") or x["display_name"].split(",")[0]) for x in d]


def photon(http, q, code="", box=None):
    only = {"bbox": f"{box[2]},{box[0]},{box[3]},{box[1]}"} if box else {}
    d = get(http, "https://photon.komoot.io/api/", {"q": q, "limit": 5, "lang": "en"} | only)
    return [(f["geometry"]["coordinates"][1], f["geometry"]["coordinates"][0], f["properties"].get("name") or "") for f in d.get("features", [])]


def wikipedia(http, todo: list[dict]) -> dict[str, list]:
    """By title, 50 in one request: searching for each place alone is refused after a few dozen."""
    titles = {t["key"]: list(dict.fromkeys(x for x in (t["name"], *t.get("others", []), *(f"{t['name']}, {w}" for w in (t["area"], t["label"]) if w)))) for t in todo}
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
    todo, lock = tasks(export, mine(folder), instead(folder)), threading.Lock()
    looked = done.setdefault("looked", {})
    for t in todo:
        if t["look"] and looked.get(t["key"]) != t["look"]:
            done["nominatim"].pop(t["key"], None), done["photon"].pop(t["key"], None)
            looked[t["key"]] = t["look"]
    minutes = float(sys.argv[sys.argv.index("--minutes") + 1]) if "--minutes" in sys.argv else 1e6
    until = time.monotonic() + 60 * minutes

    def keep(part, key, value):
        with lock:
            done[part][key] = value

    def slowly(jobs, one):
        with httpx.Client(timeout=15, headers={"User-Agent": "places-check/1.0"}) as http:
            failed = 0
            for job in jobs:
                if time.monotonic() > until:
                    return
                began = time.monotonic()
                try:
                    one(http, job)
                    failed = 0
                except (httpx.HTTPError, ValueError, KeyError) as e:  # asked again the next time
                    failed += 1
                    if failed == 5:
                        print(f"{getattr(one, 'part', one.__name__)}: {type(e).__name__}, five times in a row, so it is left alone", file=sys.stderr)
                        return
                time.sleep(max(0, PAUSE - (time.monotonic() - began)))

    def service(part, fn):
        def every(http, t):
            found = []
            for i, q in enumerate(queries(t)):
                if i:
                    time.sleep(PAUSE)
                found += [c for c in fn(http, q, t["code"], done["hints"].get(t["code"])) if c not in found]
                if any(same_name(n, c[2]) for n in (t["name"], *t["others"]) for c in found):
                    break
            keep(part, t["key"], found)
        every.part = part
        slowly([t for t in todo if t["key"] not in done[part]], every)

    codes = {h: t["code"] for t in todo for h in (hint(t), t["code"])}

    def hints(countries: bool):
        def where(http, h):
            code = codes.get(h)  # a country is asked for by its code: Georgia is a state as well
            q = {"country": code, "countrycodes": code} if code == h else {"q": h} | ({"countrycodes": code} if code else {})
            d = get(http, "https://nominatim.openstreetmap.org/search", q | {"format": "json", "limit": 1})
            keep("hints", h, [float(x) for x in d[0]["boundingbox"]] if d else None)
        slowly(sorted(h for h in codes if h and h not in done["hints"] and (h == codes[h]) == countries), where)

    def with_hints():
        hints(countries=False)
        service("nominatim", nominatim)

    def with_titles():
        if left := [t for t in todo if t["key"] not in done["wikipedia"]]:
            with httpx.Client(timeout=15, headers={"User-Agent": "places-check/1.0"}) as http:
                for key, found in wikipedia(http, left).items():
                    keep("wikipedia", key, found)

    hints(countries=True)  # first, because Photon needs the box
    threads = [threading.Thread(target=with_hints), threading.Thread(target=service, args=("photon", photon)), threading.Thread(target=with_titles)]
    for x in threads:
        x.start()
    while any(x.is_alive() for x in threads):
        time.sleep(5)
        with lock:
            file.write_text(json.dumps(done, ensure_ascii=False, indent=1), encoding="utf-8")
    file.write_text(json.dumps(done, ensure_ascii=False, indent=1), encoding="utf-8")
    left = max(sum(t["key"] not in done[p] for t in todo) for p in ("nominatim", "photon", "wikipedia"))
    print(f"{len(todo)} looked for:", {p: len(done[p]) for p in done}, f"{left} left" if left else "all done")


def kept(folder: Path) -> dict:
    """What `ask` found, if it ran at all: overture.py and facts.py may have been enough."""
    file, boxes = folder / "missing.json", folder.parent / "boxes.json"
    done = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}
    if boxes.exists():
        done["hints"] = {k.lower(): v for k, v in json.loads(boxes.read_text(encoding="utf-8")).items()} | done.get("hints", {})
    return {"hints": {}} | done


def candidates_for(folder: Path, done: dict, t: dict) -> dict[str, list]:
    """What each service has. facts.py may have found it as well: other articles of Wikipedia, and Wikivoyage."""
    file = folder / "facts.json"
    said = json.loads(file.read_text(encoding="utf-8")).get(t["id"], {}) if file.exists() else {}
    out = {s: [tuple(c) for c in done.get(s, {}).get(t["key"], [])] for s in ("nominatim", "photon", "wikipedia")} | {"wikivoyage": []}
    for a in said.get("wikipedia", []):
        if a.get("lat") is not None and not any(metres(c[:2], (a["lat"], a["lon"])) < 50 for c in out["wikipedia"]):
            out["wikipedia"].append((a["lat"], a["lon"], a["title"]))
    for a in said.get("wikivoyage", []):
        try:
            out["wikivoyage"].append((float(a["lat"]), float(a["long"]), f"{a['name']} ({a['page']})" if not a["near"] else a["name"]))
        except (KeyError, ValueError):
            pass
    file = folder / "overture.json"
    said = json.loads(file.read_text(encoding="utf-8")).get(t["id"], []) if file.exists() else []
    out["overture"] = [(a["lat"], a["lon"], a["name"], " ".join(x for x in (a["kind"], a["address"], "CLOSED" if a.get("closed") else "") if x)) for a in said]
    file = folder / "google.json"
    said = json.loads(file.read_text(encoding="utf-8")).get(t["id"], {}).get("places", []) if file.exists() else []
    out["google"] = [(a["location"]["latitude"], a["location"]["longitude"], a.get("displayName", {}).get("text", ""),
                      a.get("formattedAddress", "") + (" CLOSED FOR GOOD" if a.get("businessStatus") == "CLOSED_PERMANENTLY" else "")) for a in said if a.get("location")]
    if centre := t.get("centre"):  # the nearer ones first; nearly equal ones keep their order
        out["overture"].sort(key=lambda c: round(metres(centre, c[:2]) / 20000))
    return out


def centres(folder: Path, export: dict) -> dict[str, tuple]:
    """Where the towns and regions are: of record, or by Wikipedia."""
    file = folder / "facts.json"
    said = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}
    out = {}
    for p in export["places"]:
        at = [l for l in p.get("locations") or [] if l.get("lat") is not None] or [a for a in said.get(p["id"], {}).get("wikipedia", []) if a.get("lat") is not None]
        if at:
            out[p["id"]] = (at[0]["lat"], at[0]["lon"])
    return out


def sort(folder: Path) -> None:
    export = json.loads((folder / "export.json").read_text(encoding="utf-8"))["records"]
    done = kept(folder)
    found, doubtful = [], []
    for t in tasks(export, mine(folder), instead(folder), centres(folder, export)):
        candidates = candidates_for(folder, done, t)
        if t["look"]:
            doubtful.append({**t, "found": candidates})
            continue
        h = hint(t)
        best = decide(t["name"], t["wide"], candidates, done["hints"].get(h) if h else None, t["others"], done["hints"].get(t["code"]))
        (found if best else doubtful).append({**t, "found": candidates, **({"spot": best} if best else {})})
    lines, letter = [], {s: k for k, s in SERVICES.items()}
    far = lambda t, x: f" {metres(t['centre'], x[:2]) / 1000:.0f}km" if t.get("centre") else ""
    for t in sorted([*found, *doubtful], key=lambda t: (t["area"] or "", t["name"])):
        has = " ".join(f"{letter[s]}{i} {x[0]:.4f},{x[1]:.4f}{far(t, x)} {x[2][:50]}{' (' + x[3][:90] + ')' if len(x) > 3 else ''};"
                       for s, list_ in t["found"].items() for i, x in enumerate(list_[:4]))
        clear = f"CLEAR {t['spot']['lat']:.4f},{t['spot']['lon']:.4f} by {'+'.join(t['spot']['by'])}. " if "spot" in t else ""
        others = f" ({'; '.join(t['others'][:3])})" if t["others"] else ""
        lines.append(f"{t['name']}{others} [{t['category']}] in {t['area'] or t['country']}{', ' + t['label'] if t['label'] else ''}"
                     f"{', looked for as ' + t['look'] if t['look'] else ''}: {clear}{has or 'nothing found'}")
    (folder / "candidates.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
    for name, rows in (("found", found), ("doubtful", doubtful)):
        (folder / f"{name}.json").write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"{len(found)} clear, {len(doubtful)} doubtful")




def pick(choice, candidates: dict[str, list]) -> dict | None:
    """The location that a line of picks.yaml stands for; None when it gives a reason instead."""
    if isinstance(choice, list):
        return {"lat": choice[0], "lon": choice[1], "precision": "approximate" if "~" in choice else "exact", "source": "OpenStreetMap"}
    if m := re.fullmatch(r"([npwvog])(\d)(~?)", choice):
        lat, lon = candidates[SERVICES[m[1]]][int(m[2])][:2]
        return {"lat": round(lat, 6), "lon": round(lon, 6), "precision": "approximate" if m[3] else "exact",
                "source": {"w": "Wikipedia", "v": "Wikivoyage", "o": "Overture Maps", "g": "Google"}.get(m[1], "OpenStreetMap")}
    return None


def write(folder: Path) -> None:
    export = json.loads((folder / "export.json").read_text(encoding="utf-8"))
    done = kept(folder)
    picks = yaml.safe_load((folder / "picks.yaml").read_text(encoding="utf-8"))
    clear = {t["key"]: t["spot"] for t in json.loads((folder / "found.json").read_text(encoding="utf-8"))}
    places, new, left, used = {p["id"]: p for p in export["records"]["places"]}, {}, [], set()
    for t in tasks(export["records"], mine(folder), None, centres(folder, export["records"])):
        name = next((n for n in (f"{t['name']}|{t['label']}", f"{t['name']}|{t['area']}", t["name"]) if n in picks), None)
        candidates = candidates_for(folder, done, t)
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
