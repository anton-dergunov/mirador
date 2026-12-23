# /// script
# requires-python = ">=3.12"
# dependencies = ["pyyaml", "pillow"]
# ///
"""Sample content for the mockups: records, pictures and coordinates, all written to private/mockups/.

  uv run prototype/scripts/content.py lookup    # pictures and coordinates; stop and start as you like
  uv run prototype/scripts/content.py build     # writes data.json from the records and what was found
  uv run prototype/scripts/content.py routes    # hiking routes from OpenStreetMap

Reads private/samples/ and the notes' own pictures and coordinates (VAULT, default ~/obsidian). Only a place's
name and its area are sent to Wikipedia, Commons and OpenStreetMap, with pauses in between.
private/mockups/overrides.json can correct a place: {"ID": {"q": "better search words", "skip": true}}.
"""
import glob, html, io, json, math, os, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "private/mockups"
VAULT = Path(os.environ.get("VAULT", Path.home() / "obsidian"))
UA = "travel-notes-mockup/0.1 (personal use, low volume)"
sys.dont_write_bytecode = True
sys.path.insert(0, str(ROOT / "private/samples"))

last: dict[str, float] = {}
def get(url, params=None, pause=1.2, data=None):
    if params: url += "?" + urllib.parse.urlencode(params)
    host = urllib.parse.urlparse(url).hostname
    for attempt in range(4):
        time.sleep(max(0, pause - (time.time() - last.get(host, 0))))
        last[host] = time.time()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=data, headers={"User-Agent": UA}), timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 502, 503, 504): raise
            wait = float(e.headers.get("Retry-After") or 0) or 10 * (attempt + 1)
            print(f"  {host} asks to wait {wait:.0f} s", flush=True)
            time.sleep(min(wait + 5, 1800))
    raise RuntimeError(f"{host} keeps refusing")

def norm(s): return re.sub(r"[^a-z0-9]+", " ", unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()).strip()
STOP = set("the a an and of in at de la el los las to with on for around by".split())
def words(s): return {w for w in norm(s).split() if w not in STOP}

def km(a, b):
    r = math.radians
    h = math.sin(r(b[0] - a[0]) / 2) ** 2 + math.cos(r(a[0])) * math.cos(r(b[0])) * math.sin(r(b[1] - a[1]) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))

class Samples:
    def __init__(self):
        from load import Loader
        self.r = Loader().run().r
        self.places, self.cats = self.r["places"], self.r["categories"]
        self.pictures = {norm(Path(f).stem): f for f in glob.glob(f"{VAULT}/90 Meta/Images/*") if not f.endswith(".svg")}
        self.spots = {}
        for f in glob.glob(f"{VAULT}/60 Travel/**/*.md", recursive=True):
            m = re.search(r'^location:\s*"?(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)', open(f).read(3000), re.M)
            if m: self.spots[norm(Path(f).stem)] = (float(m[1]), float(m[2]))
        p = OUT / "overrides.json"
        self.over = json.loads(p.read_text()) if p.exists() else {}

    def cat(self, p): return self.cats[p["categoryIds"][0]] if p.get("categoryIds") else {"name": "", "group": ""}
    def above(self, p):
        while p := self.places.get(p.get("parentId")): yield p
    def country(self, p): return next((x["countryCode"] for x in [p, *self.above(p)] if x.get("countryCode")), None)
    def area(self, p):
        """The nearest real area above a place; my own groups mean nothing to a search."""
        for x in self.above(p):
            if self.cat(x).get("builtIn") in ("city", "region", "country"): return x["name"]
            if x["name"].startswith("London"): return "London"
        return ""

BAD = re.compile(r"flag|coat of arms|logo|locator|location map|\bmap\b|seal of|emblem|icon|diagram|\.svg|\.pdf|\.tif", re.I)

def chunks(x, n): return [x[i:i + n] for i in range(0, len(x), n)]

def api(site, **params):
    d = json.loads(get(f"https://{site}.wikimedia.org/w/api.php" if site == "commons" else f"https://{site}.wikipedia.org/w/api.php",
                       {"action": "query", "format": "json", "formatversion": 2, "maxlag": 5, **params}, pause=4))
    return d.get("query", {})

def commons_info(titles):
    """File name -> address of a big version, credit and licence. Up to 50 files in one request."""
    out = {}
    for some in chunks(sorted(set(titles)), 50):
        q = api("commons", titles="|".join(some), prop="imageinfo", iiprop="url|size|extmetadata|mime", iiurlwidth=1280, iiextmetadatafilter="Artist|LicenseShortName")
        back = {n["to"]: n["from"] for n in q.get("normalized", [])}
        for page in q.get("pages", []):
            if not page.get("imageinfo"): continue
            i = page["imageinfo"][0]; m = i.get("extmetadata") or {}
            if i.get("mime") not in ("image/jpeg", "image/png", "image/webp") or i["width"] < 700: continue
            plain = lambda k: html.unescape(re.sub("<[^>]+>", "", str((m.get(k) or {}).get("value", "")))).strip()[:120]
            out[back.get(page["title"], page["title"])] = {"url": i.get("thumburl") or i["url"], "page": i["descriptionurl"],
                "credit": re.sub(r"\s+", " ", plain("Artist")), "licence": plain("LicenseShortName"), "wide": i["width"] >= i["height"]}
    return out

SMALL = ("Food & drink", "Shopping", "Staying")

def spot(s, p, q):
    if norm(p["name"]) in s.spots: return {"at": s.spots[norm(p["name"])], "source": "notes"}
    cc, area = s.country(p), s.area(p)
    for query in ([q] if q else [f"{p['name']}, {area}", p["name"]] if area else [p["name"]]):
        d = json.loads(get("https://nominatim.openstreetmap.org/search", {"q": query, "format": "jsonv2", "limit": 1, "accept-language": "en",
                                                                          **({"countrycodes": cc.lower()} if cc and cc not in ("HK", "MO") else {})}))
        if d: return {"at": (float(d[0]["lat"]), float(d[0]["lon"])), "source": "OpenStreetMap", "found": d[0]["display_name"][:120]}

def fits(s, p, page, at):
    """Is this Wikipedia page about the place? Its picture must be a photo, and it must lie where the place does."""
    if not page.get("pageimage") or BAD.search(page["pageimage"]): return False
    c = page.get("coordinates")
    return not (at and c and km(at, (c[0]["lat"], c[0]["lon"])) > (400 if s.cat(p).get("builtIn") else 60))

def save(raw, key):
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    size = im.size
    for suffix, side in (("", 1800), ("-s", 480)):
        x = im.copy(); x.thumbnail((side, side)); x.save(OUT / f"pictures/{key}{suffix}.webp", quality=80)
    return size

def note(p, **new):
    f = OUT / f"found/{p['id']}.json"
    rec = {"name": p["name"], **(json.loads(f.read_text()) if f.exists() else {}), **new}
    f.write_text(json.dumps(rec, ensure_ascii=False)); return rec

def lookup():
    s = Samples()
    (OUT / "found").mkdir(parents=True, exist_ok=True); (OUT / "pictures").mkdir(exist_ok=True)
    todo = [p for p in s.places.values() if s.cat(p).get("builtIn") != "group" and not s.over.get(p["id"], {}).get("skip")]
    recs = {p["id"]: note(p) for p in todo}
    q = lambda p: s.over.get(p["id"], {}).get("q")

    for n, p in enumerate(todo, 1):                                            # 1. where it is
        if "spot" in recs[p["id"]]: continue
        loc = next((x for x in p.get("locations", []) if "lat" in x), None)
        try: recs[p["id"]] = note(p, spot={"at": (loc["lat"], loc["lon"]), "source": "notes"} if loc else spot(s, p, q(p)))
        except Exception as e: print("spot failed", p["name"], e, flush=True)
        if n % 50 == 0: print(f"spots {n}/{len(todo)}", flush=True)
    at = lambda p: (recs[p["id"]].get("spot") or {}).get("at")
    waiting = lambda: [p for p in todo if "picture" not in recs[p["id"]] and not s.cat(p).get("builtIn") == "country"]

    def fetch(choice):
        """The chosen files, with credit and licence. Done in between, so that a stop loses nothing."""
        info = commons_info([f for _, f in choice.values()])
        for p in todo:
            if p["id"] not in choice: continue
            via, file = choice[p["id"]]
            if file not in info: recs[p["id"]] = note(p, searched=True); continue
            try: recs[p["id"]] = note(p, size=save(get(info[file]["url"], pause=8), p["id"]), picture={**info[file], "via": via})
            except Exception as e: print("download failed", p["name"], e, flush=True)
        choice.clear()
        build()                                                                # a reload of the mockup shows them

    choice = {}                                                                # 2. a Wikipedia page of the same name
    for some in chunks([p for p in waiting() if s.cat(p)["group"] not in SMALL], 50):
        names = {(q(p) or p["name"]).replace("|", " "): p for p in some}
        d = api("en", titles="|".join(names), redirects=1, prop="pageimages|coordinates", piprop="name", pilimit=50, colimit="max")
        to = {x["from"]: x["to"] for k in ("normalized", "redirects") for x in d.get(k, [])}
        pages = {x["title"]: x for x in d.get("pages", [])}
        for name, p in names.items():
            for _ in range(3): name = to.get(name, name)
            if name in pages and fits(s, p, pages[name], at(p)): choice[p["id"]] = [name, "File:" + pages[name]["pageimage"].replace("_", " ")]
    print("same name:", len(choice), flush=True)
    fetch(choice)
    print("pictures so far:", sum("picture" in r for r in recs.values()), flush=True)

    for n, p in enumerate([p for p in waiting() if p["id"] not in choice and "searched" not in recs[p["id"]]], 1):   # 3. a search for the rest
        want, area, small = words(q(p) or p["name"]), s.area(p), s.cat(p)["group"] in SMALL
        try:
            if not small:
                d = api("en", generator="search", gsrsearch=q(p) or f"{p['name']} {area}", gsrlimit=5, prop="pageimages|coordinates", piprop="name", colimit="max", pilimit=5)
                for page in sorted(d.get("pages", []), key=lambda x: x["index"]):
                    title = words(page["title"])
                    if len(want & title) >= 0.6 * min(len(want), len(title) or 9) and fits(s, p, page, at(p)):
                        choice[p["id"]] = [page["title"], "File:" + page["pageimage"].replace("_", " ")]; break
            if p["id"] not in choice:
                d = api("commons", list="search", srnamespace=6, srlimit=8,
                        srsearch="filetype:bitmap " + (q(p) or (f'"{p["name"]}" {area}' if small else f"{p['name']} {area}")))
                # A small place has to be named in the file's title, or a stranger's cafe would stand in for it.
                ok = [r["title"] for r in d.get("search", []) if not BAD.search(r["title"])
                      and (norm(p["name"]) in norm(r["title"]) if small else len(want & words(r["title"])) >= 0.6 * len(want))]
                if ok: choice[p["id"]] = [ok[0], ok[0]]
            if p["id"] not in choice: recs[p["id"]] = note(p, searched=True)
        except Exception as e: print("search failed", p["name"], e, flush=True)
        if len(choice) >= 10: fetch(choice)
        if n % 25 == 0: print(f"searched {n}, pictures {sum('picture' in r for r in recs.values())}", flush=True)

    fetch(choice)
    print("done:", sum("picture" in r for r in recs.values()), "pictures,", sum(bool(r.get("spot")) for r in recs.values()), "spots", flush=True)

def tidy(out):
    """What changed after the samples were made: there is no inbox, and "Doing" is called "Activities"."""
    for p in out["places"]:
        if p.get("state") == "inbox": del p["state"]
    for c in out["categories"]:
        if c.get("group") == "Doing": c["group"] = "Activities"

def build():
    s = Samples(); n = {"pictures": 0, "spots": 0}
    out = {k: list(v.values()) for k, v in s.r.items() if k != "pictures"}
    out["pictures"] = []
    for p in out["places"]:
        f = OUT / f"found/{p['id']}.json"
        rec = json.loads(f.read_text()) if f.exists() else {}
        o, mine = s.over.get(p["id"], {}), []
        own = s.pictures.get(norm(p["name"]))
        if own:
            w, h = save(Path(own).read_bytes(), p["id"] + "-own")
            mine.append({"file": p["id"] + "-own", "w": w, "h": h, "source": "notes"})
        if rec.get("picture") and not o.get("nopic"):
            x = rec["picture"]
            mine.append({"file": p["id"], "w": rec["size"][0], "h": rec["size"][1], "source": x["page"], "credit": x["credit"], "licence": x["licence"]})
        # A picture from the notes comes first, unless it is too small to be a cover and there is another.
        if len(mine) == 2 and max(mine[0]["w"], mine[0]["h"]) < 900: mine.reverse()
        for i, x in enumerate(mine): out["pictures"].append({"id": f"{p['id']}-{i}", "placeId": p["id"], "position": i, **x})
        n["pictures"] += bool(mine)
        spot = rec.get("spot") if not o.get("nospot") else None
        # A looked-up cafe or theatre far from its own city is another one of the same name.
        home = next((x for x in s.above(p) if s.cat(x).get("builtIn") in ("city", "region") or x["name"].startswith("London")), None)
        if spot and spot["source"] != "notes" and home and s.cat(p)["group"] in (*SMALL, "Going out"):
            f = OUT / f"found/{home['id']}.json"
            there = (51.507, -0.128) if home["name"].startswith("London") else ((json.loads(f.read_text()).get("spot") or {}).get("at") if f.exists() else None)
            if there and km(there, spot["at"]) > 60: spot = None
        if spot and not any("lat" in x for x in p.get("locations", [])):
            at = {"lat": spot["at"][0], "lon": spot["at"][1], "precision": "exact" if spot["source"] == "notes" else "approximate", "source": spot["source"]}
            p["locations"] = [{**(p.get("locations") or [{}])[0], **at}, *p.get("locations", [])[1:]]
        n["spots"] += any("lat" in x for x in p.get("locations", []))
    routes = OUT / "routes.json"
    out["routes"] = json.loads(routes.read_text()) if routes.exists() else []
    # An invented question about a real note, to try the conflict screen: one side gets a sentence, the other loses its end.
    noted = max((p for p in out["places"] if p.get("note") and p.get("rating")), key=lambda p: len(p["note"]), default=None)
    text = (noted or {}).get("note", "")
    out["conflicts"] = [{"id": "mockupconflict0", "placeId": noted["id"], "field": "note",
        "mine": {"text": text + "\nInvented example: go on a weekday.", "device": "iPad", "at": "today, 09:12"},
        "theirs": {"text": text.rsplit("\n", 1)[0] + "\nInvented example: bring lunch.", "device": "Android phone", "at": "yesterday, 21:40"}}] if noted else []
    tidy(out)
    (OUT / "data.json").write_text(json.dumps(out, ensure_ascii=False))
    print({k: len(v) for k, v in out.items()}, n)

def joined(ways):
    """Ways that share an end point become longer lines."""
    lines = [list(w) for w in ways if len(w) > 1]; go = True
    while go:
        go = False
        for i in range(len(lines)):
            for j in range(i + 1, len(lines)):
                a, b = lines[i], lines[j]
                if a[0] in (b[0], b[-1]): a = a[::-1]
                if a[-1] == b[-1]: b = b[::-1]
                if a[-1] != b[0]: continue
                lines[i] = a + b[1:]; del lines[j]; go = True; break
            if go: break
    return lines

def routes():
    s, out = Samples(), []
    wanted = json.loads((OUT / "routes-wanted.json").read_text())      # [{"place": name, "query": overpass filter}]
    for w in wanted:
        p = next(p for p in s.places.values() if p["name"] == w["place"])
        d = json.loads(get("https://overpass-api.de/api/interpreter", data=urllib.parse.urlencode({"data": f"[out:json][timeout:80];{w['query']};out geom;"}).encode()))
        rel = [e for e in d["elements"] if e["type"] == "relation"]
        print(w["place"], [(e["id"], e["tags"].get("name"), len(e["members"])) for e in rel])
        if not rel: continue
        seen, ways = set(), []
        for e in rel[: w.get("take", 1)]:
            for m in e["members"]:
                if m["type"] == "way" and m.get("geometry") and m["ref"] not in seen and m.get("role") not in w.get("without", []):
                    seen.add(m["ref"]); ways.append([[round(g["lon"], 5), round(g["lat"], 5)] for g in m["geometry"]])
        lines = joined(ways)
        length = sum(km(a[::-1], b[::-1]) for l in lines for a, b in zip(l, l[1:]))
        print("  lines", len(lines), "km", round(length, 1))
        out.append({"id": f"route-{p['id']}", "placeId": p["id"], "name": rel[0]["tags"].get("name"), "kind": "planned", "distanceKm": round(length, 1),
                    "lines": lines, "source": f"https://www.openstreetmap.org/relation/{rel[0]['id']}"})
    (OUT / "routes.json").write_text(json.dumps(out, ensure_ascii=False))

if __name__ == "__main__":
    {"lookup": lookup, "build": build, "routes": routes}[sys.argv[1]]()
