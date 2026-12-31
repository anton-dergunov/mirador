"""Makes the file for `bin/mirador import` out of copied notes and a short description of what is what.

    uv run python scripts/vault/records.py FOLDER          writes FOLDER/import.json, and checks it (check.py)

FOLDER holds `notes/`, `pictures/`, `import.yaml` (source, version, main: the note that bare line numbers mean, hosts:
the kind of link by address, categories: short names) and `records/*.yaml`. A document there is:

    in: KEY              the area everything goes into; none = top level
    places: [...]        see below
    trips: [...]
    links: [{of: KEY, at: LINES, c: CATEGORY}]       lines with links, for an area or one category in it

A place says where it is written, and what that doesn't say by itself:

    note: NAME           it has a note of its own
    at: 12 | 12-14 | "Other.md:3" | [...]            bullets about it; several are joined
    c: KEY or [KEYS]     categories
    k                    its key, if the name alone isn't enough
    n, s, own, loc, facts, u        name, summary, my own words, location, details and links, instead of what was read
    mine: true           the text of its note is in the owner's own words
    kids, kc             what is inside it, and their category
    called               its name, where the notes have none that is good: what they say becomes another name
    is                   the id of a record that is there already: nothing is written about it, only what is inside or belongs to it
    kind                 the kind of its links
    v: true              visited, where a list says so
    given: true          an area that isn't written anywhere
    under: bath          is in that area, and only keeps its place in this list
    pages: {TITLE: LINES}
    texts: {TITLE: {at: LINES, body: TEXT}}          a page that was tidied up; every line has to be in one line of it, or in a place
    geo: false           the note's point is wrong; its line needs `words: [geo]` in leftovers.yaml
    pics: [FILE]         pictures that a longer note shows beside it; those of its own note come by themselves
    other names of the model (alsoIn, season, duration, otherNames, distanceKm, countryCode) as they are

Lines taken by a place inside a note are left out of the note's own text.

What several folders share stands in `common.yaml` beside them. More in import.yaml: `dashes: true` reads `- [x] Name - text`
as well, a link of a place is `official` only where the description says so, and a line that ends with a colon is a heading;
`only: {NOTE: "5-20, 31"}` says which lines of a note are this folder's; `trips: [NOTE]`: a tick there is no visit yet.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
import textwrap
import unicodedata
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))
from mirador.importing import record_id

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from notes import Found, Notes, bullet, links_in, place_note, where

PLACE = {"note", "at", "c", "k", "n", "s", "own", "loc", "facts", "u", "mine", "kids", "kc", "kind", "v", "given", "under", "pages", "called", "is", "texts", "pics", "geo",
         "alsoIn", "season", "duration", "otherNames", "distanceKm", "countryCode"}
KINDS = ("option", "stop", "day", "heading", "item", "todo")


class Wrong(Exception):
    pass


def slug(s: str) -> str:
    s = unicodedata.normalize("NFKD", s.replace("’", "'")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s.replace("'", "")).strip("-")


def full(value, at: str):
    """Refuses a value that got lost, as when a comma in {a: one, two} makes `two` a name of its own."""
    if isinstance(value, dict):
        for k, v in value.items():
            if v is None:
                raise Wrong(f"{at}: {k!r} has no value; a comma may need quotes")
            full(v, at)
    elif isinstance(value, list):
        for v in value:
            full(v, at)
    return value


class Builder:
    def __init__(self, folder: Path):
        self.folder = folder
        common = folder.parent / "common.yaml"
        self.cfg = {**(yaml.safe_load(common.read_text(encoding="utf-8")) if common.exists() else {}),
                    **yaml.safe_load((folder / "import.yaml").read_text(encoding="utf-8"))}
        self.dashes = bool(self.cfg.get("dashes"))
        self.source, self.main = self.cfg["source"], self.cfg["main"]
        self.notes = Notes(folder / "notes")
        self.records: list[dict] = []
        self.keys: dict[str, str] = {}  # the short key of a place -> its import key
        self.there: dict[str, str] = {}  # the short key of a place that isn't imported -> its id
        self.seen: set[str] = set()
        self.files: dict[str, str] = {}
        self.refs: list[tuple[str, str]] = []

    # --- small things

    def specs(self, at) -> list[str]:
        return [f"{self.main}:{x}" if re.fullmatch(r"[\d-]+", str(x)) else str(x)
                for x in (at if isinstance(at, list) else [] if at is None else [at])]

    def add(self, key: str, collection: str, came_from: list[str], fields: dict, given: bool = False) -> str:
        if key in self.seen:
            raise Wrong(f"{key}: there twice")
        self.seen.add(key)
        fields = {k: v for k, v in fields.items() if v is not None and v != [] and v != {}}
        self.records.append({"key": key, "collection": collection, "from": came_from, "fields": fields,
                             **({"given": True} if given else {})})
        return record_id(self.source, key)

    def id(self, short: str) -> str:
        return self.there.get(short) or record_id(self.source, self.keys[short])

    def category(self, short: str) -> str:
        names = self.cfg["categories"]
        return names.get("ids", {}).get(short) or record_id(names["source"], names["names"][short])  # one made in the app has an id of its own

    def ref(self, key: str, at: str) -> str:
        """The id of a place by its short key, which may be described further down."""
        self.refs.append((key, at))
        return "@" + key

    def mentions(self, s: str | None, at: str) -> str | None:
        return s and re.sub(r"\(place:([a-z0-9-]+)\)", lambda m: f"(place:{self.ref(m[1], at)})", s)

    def kind(self, url: str) -> str | None:
        host = re.sub(r"^https?://(www\.)?", "", url)
        return next((k for k, hosts in self.cfg.get("hosts", {}).items() if any(host.startswith(h) for h in hosts)), None)

    def links(self, owner: dict, of: str, links: list[dict], came_from: list[str], category=None, kind=None,
              fallback=None):
        n = sum(1 for r in self.records if r["collection"] == "links" and r["key"].startswith(f"{of}/link/"))
        for x in links:
            key = f"{of}/link/{category + '/' if category else ''}{x['url']}"
            if len(key) > 300:  # a key can't be longer
                key = f"{key[:250]}#{hashlib.sha256(x['url'].encode()).hexdigest()[:12]}"
            if key in self.seen:  # the same address twice in one list
                old = next(r for r in self.records if r["key"] == key)
                old["from"] = [*dict.fromkeys([*old["from"], *came_from])]
                if x.get("title") and not old["fields"].get("title"):
                    old["fields"]["title"] = x["title"]
                continue
            n += 1
            self.add(key, "links", came_from, {
                **owner, "url": x["url"], "title": x.get("title") or None, "note": x.get("note"), "position": n,
                "kind": x.get("kind") or kind or self.kind(x["url"]) or fallback,
                "categoryId": self.category(category) if category else None})

    # --- places

    def taken(self, kids: list, file: str) -> set[int]:
        """The lines of a note that belong to the places inside it."""
        out: set[int] = set()
        for k in kids:
            for s in self.specs(k.get("at")):
                f, a, b = where(s)
                if f == file:
                    out |= set(range(a, b + 1))
        return out

    def place(self, p: dict, parent: str | None, kc, n: int):
        label = str(p.get("n") or p.get("note") or p.get("at"))
        full(p, label)
        if odd := set(p) - PLACE:
            raise Wrong(f"{label}: unknown {sorted(odd)}")
        kids, specs, found = p.get("kids", []), self.specs(p.get("at")), Found()
        came_from, texts, own, links = list(specs), [], [], []
        if p.get("note"):
            file = p["note"] + ".md"
            lines = self.notes.lines[file]
            pages = {i for s in p.get("pages", {}).values() for x in self.specs(s) for f, a, b in [where(x)] if f == file
                     for i in range(a, b + 1)}
            found = place_note(lines, self.taken(kids, file) | pages)
            came_from.insert(0, f"{file}:1-{len(lines)}")
            found.name = p["note"]
            (own if p.get("mine") else texts).append("\n".join(found.text))
            links += [(x, [came_from[0]], None if self.dashes else "official") for x in found.links]
        for s in specs:
            b = bullet(self.notes.at(s), self.dashes)
            found.others += [x for x in b.others if x not in found.others]
            found.visited |= b.visited and where(s)[0] not in self.cfg.get("trips", [])
            found.name, found.place = found.name or b.name, found.place or b.place
            texts += ["\n".join(b.text)]
            found.fields = {**b.fields, **found.fields}
            found.facts.update({k: v for k, v in b.facts.items() if k not in found.facts})
            links += [(x, [s], None if self.dashes else "official") for x in b.links]
        name = p.get("called") or p.get("n") or found.name
        read = [] if p.get("otherNames") == [] else found.others  # an empty list: none of what was read is a name
        others = [*p.get("otherNames", []), *read, *([p.get("n") or found.name] if p.get("called") else [])]
        others = [x for x in dict.fromkeys(others) if x and x != name]
        if not name:
            raise Wrong(f"{label}: no name on that line")
        short = p.get("k") or slug(name)
        if short in self.keys:
            raise Wrong(f"{label}: the key {short!r} is there twice")
        key = p["note"] if p.get("note") else (f"{where(specs[0])[0].removesuffix('.md')}/" if specs else "") + short
        self.keys[short] = key
        if p.get("is"):
            self.there[short] = p["is"]
        cats = p.get("c", kc) or []
        places = p.get("loc", found.place)
        locations = [{"label": x} if isinstance(x, str) else x for x in
                     (places if isinstance(places, list) else [places] if places else [])]
        at = found.fields.pop("locations", None)
        if at and p.get("geo", True):
            locations = [{**(locations[0] if locations else {}), **at[0]}, *locations[1:]]
        summary = p["s"] if "s" in p else "\n".join(t for t in dict.fromkeys(texts) if t)
        summary = summary[:1].upper() + summary[1:]  # what followed "Name: " starts a line now
        note = p["own"] if "own" in p else "\n".join(own)
        facts = {**found.facts, **p.get("facts", {})}
        fields = {**found.fields, "name": name, "parentId": self.ref(p["under"], label) if "under" in p else parent, "position": n,
                  "categoryIds": [self.category(c) for c in ([cats] if isinstance(cats, str) else cats)],
                  "alsoIn": [self.ref(x, label) for x in p.get("alsoIn", [])],
                  "summary": self.mentions(summary, label) or None, "note": self.mentions(note, label) or None,
                  "locations": locations, "facts": {k: {"text": v} for k, v in facts.items()},
                  **{f: p[f] for f in ("season", "duration", "distanceKm", "countryCode") if f in p},
                  "otherNames": others}
        id = p.get("is") or self.add(key, "places", came_from, fields, bool(p.get("given")))
        if p.get("called") and not p.get("is"):
            self.records[-1]["called"] = p["called"]
        me = {"placeId": id}
        if "u" in p:
            links = [(x if isinstance(x, dict) else {"url": x}, came_from, None) for x in p["u"]]
        for x, origin, fallback in links:
            self.links(me, key, [x], origin, kind=p.get("kind"), fallback=fallback)
        if found.visited or p.get("v"):
            self.add(f"{key}/visit", "visits", came_from, {**me, "note": found.review})
        for i, f in enumerate([*found.pictures, *p.get("pics", [])], 1):
            data = (self.folder / "pictures" / f).read_bytes()
            sum_ = hashlib.sha256(data).hexdigest()
            self.files[sum_] = f"pictures/{f}"
            self.add(f"{key}/picture/{f}", "pictures", came_from[:1], {**me, "file": sum_, "position": i})
        for i, (title, at) in enumerate(p.get("pages", {}).items(), 1):
            s = self.specs(at)
            body = "\n".join(line for x in s for line in self.notes.at(x)).strip()
            self.add(f"{key}/page/{title}", "pages", s, {**me, "title": title, "body": body, "position": i})
        for i, (title, t) in enumerate(p.get("texts", {}).items(), len(p.get("pages", {})) + 1):
            self.add(f"{key}/page/{title}", "pages", self.specs(t["at"]), {**me, "title": title, "body": t["body"].strip(), "position": i})
            self.records[-1]["tidy"] = True
        for i, k in enumerate(kids, 501 if p.get("is") else 1):  # after what is there already
            self.place(k, id, p.get("kc"), i)

    # --- trips

    def trip(self, t: dict, n: int):
        full(t, t["n"])
        came_from, key = self.specs(t["at"]), f"trip/{t['n']}"
        id = self.add(key, "trips", came_from, {"name": t["n"], "areaIds": [self.ref(a, t["n"]) for a in t.get("areas", [])],
                                                "note": self.mentions(t.get("note"), t["n"]), "date": t.get("date")})
        self.links({"tripId": id}, key, [x if isinstance(x, dict) else {"url": x} for x in t.get("u", [])], came_from)
        for i, (title, at) in enumerate(t.get("pages", {}).items(), 1):
            s = self.specs(at)
            self.add(f"{key}/page/{title}", "pages", [*s, *came_from], {
                "tripId": id, "title": title, "body": textwrap.dedent("\n".join(x for y in s for x in self.notes.at(y))).strip(), "position": i})
        self.items(t.get("items", []), id, None, key, came_from, t.get("when") or t.get("date"))

    def items(self, items: list, trip: str, parent: str | None, above: str, came_from: list[str],
              when_above: str | None = None):
        """"text" | "@place" | "+@place" (ticked) | {option | stop | day | heading | item | todo: …, items: […], note,
        ifTime, time, timeEnd, and for a stop nights, date, arrival, skipped, and `when`, the date of its ticks}"""
        for i, x in enumerate(items, 1):
            x = dict(x) if isinstance(x, dict) else {"item": x}
            kind = next(k for k in KINDS if k in x)
            value, kids = str(x.pop(kind)), x.pop("items", [])
            ticked, when = value.startswith("+@"), x.pop("when", None) or when_above
            value = value.removeprefix("+")
            fields = {"tripId": trip, "parentId": parent, "kind": kind, "position": i, **x}
            fields["note"] = self.mentions(x.get("note"), above)
            if kind == "day":
                a, _, b = value.partition("-")
                fields |= {"day": int(a), "days": int(b) - int(a) + 1 if b and b != a else None}
            elif value.startswith("@"):
                fields["placeId"] = self.ref(value[1:], above)
            else:
                fields["text"] = value
            key = f"{above}/{kind} {value.removeprefix('@')}"
            if ticked:
                self.tick(value[1:], trip, when, came_from)
            self.items(kids, trip, self.add(key, "tripItems", came_from, fields), key, came_from, when)

    def tick(self, short: str, trip: str, when: str | None, came_from: list[str]):
        """A place that was ticked in a trip has a visit. If its own note already says "visited", that is the same one."""
        place = self.keys.get(short)
        if place is None:
            raise Wrong(f"no place {short!r}, which a trip ticks")
        bare = next((r for r in self.records if r["key"] == f"{place}/visit"), None)
        if bare and not bare["fields"].get("tripId"):
            bare["fields"] |= {"tripId": trip, **({"date": when} if when else {})}
            bare["from"] = [*dict.fromkeys([*bare["from"], *came_from])]
        else:
            self.add(f"{place}/visit/{trip}", "visits", came_from,
                     {"placeId": self.ref(short, place), "tripId": trip, "date": when})

    # --- all of it

    def run(self) -> Builder:
        counts: dict[str | None, int] = {}
        for f in sorted((self.folder / "records").glob("*.yaml")):
            for doc in yaml.safe_load_all(f.read_text(encoding="utf-8")):
                area = doc.get("in")
                if area and area not in self.keys:
                    raise Wrong(f"{f.name}: no area {area!r} above it")
                parent = self.id(area) if area else None
                for p in doc.get("places", []):
                    counts[area] = counts.get(area, 0) + 1
                    self.place(p, parent, doc.get("kc"), 100 * bool(area) + counts[area])
                for x in doc.get("links", []):
                    full(x, str(x))
                    for s in self.specs(x["at"]):
                        file, a, b = where(s)
                        for i in range(a, b + 1):
                            rest, links = links_in(self.notes.lines[file][i - 1])
                            title = x.get("t") or re.sub(r"^\s*[-*]\s*", "", rest).strip(" :,–—") or None
                            for link in links:
                                link.setdefault("title", title)
                            of = self.keys[x["of"]]
                            self.links({"placeId": self.id(x["of"])}, of, links, [s if x.get("t") else f"{file}:{i}"],
                                       x.get("c"), x.get("kind"))
                for i, t in enumerate(doc.get("trips", []), 1):
                    self.trip(t, i)
        for key, at in self.refs:
            if key not in self.keys:
                raise Wrong(f"{at}: no place {key!r}")
        ids = {"@" + k: self.id(k) for k in self.keys}
        for r in self.records:
            r["fields"] = _with_ids(r["fields"], ids)
        return self

    def file(self) -> dict:
        records = [{k: v for k, v in r.items() if k not in ("given", "called", "tidy")} for r in self.records]
        return {"source": self.source, "version": self.cfg["version"], "message": self.cfg.get("message"),
                "records": records, "files": dict(sorted(self.files.items()))}


def _with_ids(x, ids: dict[str, str]):
    if isinstance(x, dict):
        return {k: _with_ids(v, ids) for k, v in x.items()}
    if isinstance(x, list):
        return [_with_ids(v, ids) for v in x]
    if isinstance(x, str) and "@" in x:
        return ids.get(x) or re.sub(r"\(place:(@[a-z0-9-]+)\)", lambda m: f"(place:{ids[m[1]]})", x)
    return x


def main():
    from check import report
    folder = Path(sys.argv[1])
    try:
        b = Builder(folder).run()
    except Wrong as e:
        sys.exit(str(e))
    (folder / "import.json").write_text(json.dumps(b.file(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    sys.exit(report(b))


if __name__ == "__main__":
    main()
