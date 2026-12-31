"""Collects what Wikivoyage, Wikipedia and Wikidata say about places, as reading for whoever writes their texts.

    bin/mirador export > FOLDER/export.json
    uv run --with mwparserfromhell python scripts/vault/facts.py guide DUMP FOLDER...     Wikivoyage, from its dump (dumps.wikimedia.org/enwikivoyage)
    uv run python scripts/vault/facts.py ask FOLDER... [--minutes N]                      Wikipedia and Wikidata; can be stopped and resumed
    uv run python scripts/vault/facts.py write FOLDER...                                  writes FOLDER/facts.json

It changes no record, and nothing here is taken over by itself. The folders stand beside each other; what was collected for
all of them is kept in their parent, as facts-guide.json and facts-wiki.json. Wikimedia lets a client that doesn't say who
it is ask about ten times a minute, all its sites together, so all folders go in one run and every request is full. Only
names of places and areas are sent.

An article counts if Wikidata has it in the country of the place, or if its text names the country or the area. A listing
of Wikivoyage counts if it is in the country (by the page it stands on) and has the name; `metres` says how far it is from
where the place is on record, `near` whether it stands on the page of the place's own area.

    {PLACE ID: {"name", "wikipedia": [{lang, title, url, about, text, lat, lon, metres}], "site": [...], "wikivoyage": [{page, url, name, ...}]}}
"""

from __future__ import annotations

import bz2
import json
import re
import sys
import time
from pathlib import Path
from urllib.parse import quote
from xml.etree import ElementTree

import httpx
from locate import metres
from missing import mine, same_name, words

LANGUAGES = {"ar": "es", "bo": "es", "cl": "es", "py": "es", "uy": "es", "pe": "es", "cu": "es", "mx": "es", "es": "es", "cr": "es", "ec": "es",
             "br": "pt", "pt": "pt", "cn": "zh", "tw": "zh", "hk": "zh", "mo": "zh", "jp": "ja", "tr": "tr", "vn": "vi", "th": "th", "id": "id",
             "it": "it", "de": "de", "at": "de", "ch": "de", "fr": "fr", "be": "fr", "ma": "fr", "no": "no", "se": "sv", "dk": "da", "nl": "nl",
             "cz": "cs", "hu": "hu", "ro": "ro", "hr": "hr", "ru": "ru", "uz": "uz", "ge": "ru", "my": "ms", "pl": "pl"}
LISTING = {"see", "do", "buy", "eat", "drink", "sleep", "listing"}
KEPT = ("alt", "url", "address", "directions", "phone", "hours", "price", "lat", "long", "lastedit", "content")
PAUSE = 6.2
ODD = re.compile(r"[|#<>\[\]{}]")


def titles(t: dict, longer: bool) -> list[str]:
    """Its names, or those with the area, for a name that is found nowhere or means several things."""
    out = [t["name"], *t["others"]] if not longer else [*(f"{t['name']}, {w}" for w in t["areas"]), *(f"{t['name']} ({w})" for w in t["areas"])]
    return [x for x in dict.fromkeys(re.sub(r"\s+", " ", x).strip() for x in out) if x and len(x) < 200 and not ODD.search(x)]


def tasks(export: dict, only: set[str]) -> list[dict]:
    places = {p["id"]: p for p in export["places"] if not p.get("deleted")}
    kinds = {c["id"]: c.get("builtIn") for c in export["categories"]}
    out = []
    for p in places.values():
        path, up = [], p
        while up:
            path.append(up)
            up = places.get(up.get("parentId"))
        country = next((x for x in path if x.get("countryCode")), None)
        kind = kinds.get((p.get("categoryIds") or [None])[0])
        if p["id"] not in only or not country or p is country or kind == "group":
            continue
        at = next(((l["lat"], l["lon"]) for l in p.get("locations") or [] if l.get("lat") is not None), None)
        labels = [l["label"] for l in p.get("locations") or [] if l.get("label")]
        out.append({"id": p["id"], "name": p["name"], "others": p.get("otherNames") or [], "at": at, "code": country["countryCode"].lower(),
                    "country": country["name"], "area": kind in ("city", "region"), "labels": labels,
                    "areas": [*dict.fromkeys([*labels, *(x["name"] for x in path[1:])])]})
    return out


def all_tasks(folders: list[Path]) -> list[dict]:
    sys.argv.append("--mine")  # only what the folders brought in
    exports, out = {}, []
    for f in folders:
        text = (f / "export.json").read_text(encoding="utf-8")
        exports.setdefault(text, json.loads(text)["records"] if text not in exports else None)
        out += [{**t, "folder": f.name} for t in tasks(exports[text], mine(f))]
    return out


# ---- Wikivoyage


def listings(text: str) -> list[dict]:
    import mwparserfromhell

    out = []
    for x in mwparserfromhell.parse(text).filter_templates():
        if (kind := str(x.name).strip().lower()) in LISTING and x.has("name"):
            said = {k: (str(x.get(k).value) if k == "url" else x.get(k).value.strip_code()).strip() for k in ("name", *KEPT) if x.has(k)}
            if said.get("name"):
                out.append({"kind": kind, **{k: v for k, v in said.items() if v}})
    return out


def guide(dump: Path, folders: list[Path]) -> None:
    """Keeps the listings of all pages below the countries that are asked for."""
    texts, part_of, to = {}, {}, {}
    with bz2.open(dump) as f:
        for _, e in ElementTree.iterparse(f):
            if not e.tag.endswith("}page"):
                continue
            ns = e.tag[:-4]
            if e.findtext(f"{ns}ns") == "0":
                title = e.findtext(f"{ns}title")
                if (r := e.find(f"{ns}redirect")) is not None:
                    to[title] = r.get("title")
                else:
                    text = e.findtext(f"{ns}revision/{ns}text") or ""
                    if m := re.search(r"\{\{\s*is ?part ?of\s*\|\s*([^}|]+)", text, re.IGNORECASE):
                        part_of[title] = m[1].strip().replace("_", " ")
                    if re.search(r"\{\{\s*(see|do|buy|eat|drink|sleep|listing)\b", text, re.IGNORECASE):
                        texts[title] = text
            e.clear()
    todo, pages = all_tasks(folders), {}
    lands = {to.get(n, n): t["code"] for t in todo for n in (t["country"],)} | {"Georgia (country)": "ge", "Czech Republic": "cz", "United States of America": "us"}
    for title, text in texts.items():
        path, up = [title], title
        while (up := part_of.get(up)) and up not in path:
            up = to.get(up, up)
            path.append(up)
        if code := next((lands[x] for x in path if x in lands), None):
            pages[title] = {"code": code, "path": path, "listings": listings(text)}
    names = {n for t in todo for n in t["areas"]}
    (folders[0].parent / "facts-guide.json").write_text(json.dumps({"to": {k: v for k, v in to.items() if k in names}, "pages": pages}, ensure_ascii=False), encoding="utf-8")
    print(f"{len(pages)} pages with {sum(len(p['listings']) for p in pages.values())} listings; none for {sorted({t['country'] for t in todo} - {p for x in pages.values() for p in x['path']})}")


# ---- Wikipedia and Wikidata


class Wiki:
    def __init__(self, minutes: float):
        self.http, self.until, self.last = httpx.Client(timeout=30, headers={"User-Agent": "places-check/1.0"}), time.monotonic() + 60 * minutes, 0.0

    def ask(self, host: str, **params) -> dict:
        for _ in range(6):
            time.sleep(max(0, self.last + PAUSE - time.monotonic()))
            if time.monotonic() > self.until:
                raise TimeoutError
            r = self.http.get(f"https://{host}/w/api.php", params={"action": "query", "format": "json", "formatversion": 2, **params})
            self.last = time.monotonic()
            if r.status_code != 429:
                return r.raise_for_status().json()
            time.sleep(min(int(r.headers.get("retry-after") or 30), 90))
        return r.raise_for_status().json()

    def pages(self, host: str, titles: list[str], **params) -> dict[str, dict]:
        """The page behind each title, through redirects; what an answer leaves out is asked for again."""
        more, pages, step = {}, {}, {}
        while more is not None:
            said = self.ask(host, titles="|".join(titles), redirects=1, **params, **more)
            q, more = said.get("query", {}), said.get("continue")
            for p in q.get("pages", []):
                pages.setdefault(p["title"], {}).update(p)
            step |= {x["from"]: x["to"] for x in (*q.get("normalized", []), *q.get("redirects", []))}
        out = {}
        for t in titles:
            to = t
            for _ in range(3):
                to = step.get(to, to)
            p = pages.get(to, {})
            out[t] = None if not p or p.get("missing") or p.get("invalid") else p
        return out


def usable(p: dict | None) -> bool:
    return bool(p and p["item"] and not p["several"])


def ask(folders: list[Path], minutes: float) -> bool:
    file = folders[0].parent / "facts-wiki.json"
    done = json.loads(file.read_text(encoding="utf-8")) if file.exists() else {}
    titled, items, texts = (done.setdefault(k, {}) for k in ("titles", "items", "texts"))
    todo, wiki = all_tasks(folders), Wiki(minutes)

    def parts(list_, size):
        return [list_[i:i + size] for i in range(0, len(list_), size)]

    def value(q, claim):
        return items.get(q, {}).get(claim, [])

    def look(lang: str, here: list[dict], longer: bool) -> None:
        known = titled.setdefault(lang, {})
        for part in parts(sorted({x for t in here for x in titles(t, longer)} - known.keys()), 50):
            for x, p in wiki.pages(f"{lang}.wikipedia.org", part, prop="coordinates|pageprops", colimit="max", ppprop="wikibase_item|disambiguation").items():
                at = ((p or {}).get("coordinates") or [None])[0]
                known[x] = p and {"title": p["title"], "item": p.get("pageprops", {}).get("wikibase_item"), "several": "disambiguation" in p.get("pageprops", {}),
                                  "at": at and [at["lat"], at["lon"]]}

    def claims(ids: list[str]) -> None:
        for part in parts(sorted(set(ids) - items.keys()), 50):
            for q, x in wiki.ask("www.wikidata.org", action="wbgetentities", ids="|".join(part), props="claims|descriptions", languages="en").get("entities", {}).items():
                said = {c: [v["id"] if isinstance(v, dict) and "id" in v else v for s in x.get("claims", {}).get(c, []) if s.get("rank") != "deprecated"
                            and (v := s.get("mainsnak", {}).get("datavalue", {}).get("value"))] for c in ("P17", "P297", "P856")}
                items[q] = {**said, "about": x.get("descriptions", {}).get("en", {}).get("value", "")}

    try:
        local = lambda lang: [t for t in todo if LANGUAGES.get(t["code"]) == lang]
        look("en", todo, longer=False)
        look("en", [t for t in todo if not any(usable(titled["en"].get(x)) for x in titles(t, False))], longer=True)
        for lang in sorted({LANGUAGES[t["code"]] for t in todo if t["code"] in LANGUAGES}):
            look(lang, local(lang), longer=False)
        claims([p["item"] for known in titled.values() for p in known.values() if usable(p)])
        claims([c for q in list(items) for c in value(q, "P17")])
        for lang in ("en", *sorted(titled.keys() - {"en"})):  # the local language only where there is nothing in English
            want = {a["title"] for t in todo for a in fitting(done, t) if a["lang"] == lang and (lang == "en" or not any(b["lang"] == "en" for b in fitting(done, t)))}
            for part in parts(sorted(want - texts.setdefault(lang, {}).keys()), 20):
                texts[lang] |= {x: (p or {}).get("extract", "")[:1500] for x, p in wiki.pages(f"{lang}.wikipedia.org", part, prop="extracts", exintro=1, explaintext=1, exlimit="max").items()}
        ended = True
    except TimeoutError:
        ended = False
    finally:
        file.write_text(json.dumps(done, ensure_ascii=False), encoding="utf-8")
    print({k: len(v) for k, v in titled.items()}, len(items), "items", sum(map(len, texts.values())), "texts;", "all done" if ended else "not finished, run it again")
    return ended


def fitting(done: dict, t: dict) -> list[dict]:
    """The articles that Wikidata has in the place's country, or that say no country."""
    out = []
    for lang in ("en", LANGUAGES.get(t["code"])):
        for x in (*titles(t, False), *titles(t, True)):
            p = done["titles"].get(lang, {}).get(x)
            if not usable(p) or any(a["title"] == p["title"] and a["lang"] == lang for a in out):
                continue
            about = done["items"].get(p["item"], {})
            theirs = {c.lower() for land in about.get("P17", []) for c in done["items"].get(land, {}).get("P297", [])}
            if theirs and t["code"] not in theirs and not (t["code"] in ("hk", "mo") and "cn" in theirs):
                continue
            out.append({"lang": lang, "title": p["title"], "about": about.get("about", ""), "at": p["at"], "sure": bool(theirs), "site": about.get("P856", [])})
    return out


# ---- both together


def write(folders: list[Path]) -> None:
    parent = folders[0].parent
    done, book = (json.loads((parent / f).read_text(encoding="utf-8")) for f in ("facts-wiki.json", "facts-guide.json"))
    by_word: dict[tuple[str, str], list] = {}
    for page, x in book["pages"].items():
        for row in x["listings"]:
            for w in words(f"{row['name']} {row.get('alt', '')}"):
                by_word.setdefault((x["code"], w), []).append((page, row))
    out: dict[str, dict] = {f.name: {} for f in folders}
    for t in all_tasks(folders):
        mine_ = out[t["folder"]][t["id"]] = {"name": t["name"], "wikipedia": [], "site": [], "wikivoyage": []}
        for a in fitting(done, t):
            text = done["texts"].get(a["lang"], {}).get(a["title"], "")
            if a["lang"] != "en" and not text or not a["sure"] and not any(w in text for w in (t["country"], *t["areas"])):
                continue
            row = {"lang": a["lang"], "title": a["title"], "url": f"https://{a['lang']}.wikipedia.org/wiki/{quote(a['title'].replace(' ', '_'))}", "about": a["about"], "text": text}
            if a["at"]:
                row |= {"lat": a["at"][0], "lon": a["at"][1], **({"metres": round(metres(t["at"], a["at"]))} if t["at"] else {})}
            mine_["wikipedia"].append(row)
            mine_["site"] = [*dict.fromkeys([*mine_["site"], *(v for v in a["site"] if isinstance(v, str))])]
        names, near = [t["name"], *t["others"]], {book["to"].get(a, a) for a in t["areas"][:-1]}
        rows, seen = [], set()
        for page, x in (y for w in {w for n in names for w in words(n)} for y in by_word.get((t["code"], w), [])):
            if (id(x) in seen) or not any(same_name(n, m) for n in names for m in (x["name"], x.get("alt", "")) if m):
                continue
            seen.add(id(x))
            row = {"page": page, "url": f"https://en.wikivoyage.org/wiki/{quote(page.replace(' ', '_'))}", **{("site" if k == "url" else k): v for k, v in x.items()}}
            row["near"] = bool(near & {*book["pages"][page]["path"], page.split("/")[0]})
            try:
                here = (float(x["lat"]), float(x["long"]))
                row["metres"] = round(metres(t["at"], here)) if t["at"] else None
            except (KeyError, ValueError):
                row["metres"] = None
            if row["metres"] is None or row["metres"] < 5000:
                rows.append(row)
        close = lambda r: (r["metres"] is None, r["metres"] or 0, not r["near"], len(words(r["name"]) ^ words(t["name"])))
        mine_["wikivoyage"] = sorted(rows, key=close)[:4]
    for f in folders:
        rows = out[f.name].values()
        (f / "facts.json").write_text(json.dumps(out[f.name], ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"{f.name}: {len(rows)} places, {sum(bool(x['wikipedia']) for x in rows)} with an article, {sum(bool(x['site']) for x in rows)} with a site, "
              f"{sum(bool(x['wikivoyage']) for x in rows)} in Wikivoyage")


if __name__ == "__main__":
    what, args = sys.argv[1], sys.argv[2:]
    minutes = float(args.pop(args.index("--minutes") + 1)) if "--minutes" in args else 1e6
    args = [a for a in args if a != "--minutes"]
    if what == "guide":
        guide(Path(args[0]), [*map(Path, args[1:])])
    elif what == "ask":
        ask([*map(Path, args)], minutes)
    else:
        write([*map(Path, args)])
