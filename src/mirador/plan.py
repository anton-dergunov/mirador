"""Plan files: changes to places written for people to read, turned into operations for apply().

One command per line, with the fields of a place indented below it. A line that starts with # is a comment.
Places are named by path, "Norland/Lower Lakes/Old Mill", by a unique name, or by id.

    seen 412                                     the revision that the plan was written against (list, show print it)

    propose "Norland/Lower Lakes/Old Mill" [Museums & galleries | Landmarks & views]
        because: named in the article on mills
        summary: Working mill of 1780.
          A deeper line goes on with the text above it.
        at: 60.1, 5.2 (OpenStreetMap)
        link: https://example.org/mill Old Mill (official)
        fact opening: Tue to Sun, 10 to 17

    edit "Norland/Harbour Castle"                changes only the fields below it; an empty one is cleared
        season: 6-8; best in July

    move "Norland/The Tin Museum" "Norland/Lower Lakes"      "" is the top level
    add "Norland/Capital/Glass House" [Shops]                like propose, but at once: only if the owner asked
    {"op": "update", "collection": "links", …}               any operation of apply(), as JSON on one line

Fields:
    name, summary, note, address, because        text (because: why it is proposed)
    at: LAT, LON [approximate] [(SOURCE)]        its main location; `place label: Old Town` names it
    also called, also in, categories             lists, with | between the entries
    season: 6-8, 12; TEXT                        months, then words
    duration: 2-3 h      distance: 16 km      ascent: 300 m      country code: GB      rating: 4
    fact NAME: TEXT      source NAME: URL        a practical detail, and where it is from; today is noted with it
    link: URL [TITLE] [(KIND)]                   one line for each; kinds are those of the data model
    distinct: REASON                             proposes it although a place like it is there already

A plan is one change: it is applied whole or not at all, and undone with one `undo`. Every update carries the
values the plan was made from, so what somebody changed in the meantime is refused and not overwritten.
"""

from __future__ import annotations

import json
import math
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date
from typing import Any, get_args

from .db import new_id
from .models import Link

VERBS = ("propose", "add", "edit", "move", "seen")
TEXTS = {"name": "name", "summary": "summary", "note": "note"}
SPOTS = {"address": "address", "place label": "label"}
MEASURES = {"distance": ("distanceKm", "km"), "ascent": ("ascentM", "m")}
LINK_KINDS = {k for a in get_args(Link.model_fields["kind"].annotation) for k in get_args(a)}
FIELDS = ("name", "summary", "note", "address", "place label", "because", "at", "also called", "also in", "categories",
          "season", "duration", "distance", "ascent", "country code", "rating", "fact NAME", "source NAME", "link",
          "distinct")
NEAR_KM = 0.15


class PlanError(ValueError):
    """What is wrong with a plan, each with its line."""

    def __init__(self, problems: list[tuple[int, str]]):
        super().__init__("\n".join(f"line {n}: {msg}" for n, msg in problems))
        self.problems = problems


class _Wrong(ValueError):
    pass


@dataclass
class Item:
    line: int
    verb: str
    args: list[str]
    categories: list[str] = field(default_factory=list)
    fields: list[tuple[int, str, str]] = field(default_factory=list)  # line, name, value
    op: dict | None = None  # an operation given as JSON


@dataclass
class Built:
    ops: list[dict]
    lines: list[int]  # the line each operation came from


# --- reading the text ------------------------------------------------------------------------------------------


def _words(text: str) -> tuple[list[str], list[str]]:
    """The arguments of a command and its [categories]. Only double quotes quote, since names have apostrophes."""
    args, cats, i = [], [], 0
    while i < len(text):
        c = text[i]
        if c.isspace():
            i += 1
        elif c == "#":
            break
        elif c == '"':
            m = re.compile(r'"((?:[^"\\]|\\.)*)"').match(text, i)
            if not m:
                raise _Wrong("a quote isn't closed")
            args.append(re.sub(r"\\(.)", r"\1", m[1]))
            i = m.end()
        elif c == "[":
            end = text.find("]", i)
            if end < 0:
                raise _Wrong("a [ isn't closed")
            cats += _list(text[i + 1:end])
            i = end + 1
        else:
            m = re.compile(r'[^\s"\[]+').match(text, i)
            args.append(m[0])
            i = m.end()
    return args, cats


def _list(text: str) -> list[str]:
    return [x.strip() for x in text.split("|") if x.strip()]


def parse(text: str) -> tuple[int | None, list[Item]]:
    """The revision the plan was written against, and its commands."""
    seen, items, problems = None, [], []
    depth = blank = 0  # how far the last field was indented, and empty lines since the last text
    for n, raw in enumerate(text.splitlines(), 1):
        line, indent = raw.strip(), len(raw.expandtabs(4)) - len(raw.expandtabs(4).lstrip())
        item = items[-1] if items else None
        try:
            if not line:
                blank += 1
                continue
            gap, blank = "\n\n" if blank else "\n", 0
            if indent and item and item.fields and indent > depth:
                at, name, value = item.fields[-1]
                item.fields[-1] = (at, name, f"{value}{gap}{line}" if value else line)
            elif line.startswith("#"):
                continue
            elif indent:
                if item is None or item.op or item.verb == "move":
                    raise _Wrong("a field needs a propose, add or edit above it")
                name, colon, value = line.partition(":")
                if not colon:
                    raise _Wrong("expected `field: value`")
                item.fields.append((n, " ".join(name.split()), value.strip()))
                depth = indent
            elif line.startswith("{"):
                try:
                    op = json.loads(line)
                except ValueError as e:
                    raise _Wrong(f"this isn't JSON: {e}") from None
                items.append(Item(n, "json", [], op=op))
            else:
                verb, _, rest = line.partition(" ")
                if verb not in VERBS:
                    raise _Wrong(f"unknown command {verb!r}; use {', '.join(VERBS)}, or an operation as JSON")
                args, cats = _words(rest)
                want = 2 if verb == "move" else 1
                if len(args) != want:
                    raise _Wrong(f"{verb} takes {want} argument{'s' * (want > 1)}; put a path in double quotes")
                if cats and verb in ("move", "seen"):
                    raise _Wrong(f"{verb} takes no [categories]")
                if verb == "seen":
                    if not args[0].isdigit() or seen is not None or items:
                        raise _Wrong("`seen REVISION` stands once, before the first command")
                    seen = int(args[0])
                else:
                    items.append(Item(n, verb, args, cats))
        except _Wrong as e:
            problems.append((n, str(e)))
    if problems:
        raise PlanError(problems)
    return seen, items


# --- values ----------------------------------------------------------------------------------------------------


def _number(text: str, unit: str) -> float:
    m = re.fullmatch(rf"([\d.]+)\s*{unit}", text)
    if not m:
        raise _Wrong(f"expected a number and {unit}, such as 16 {unit}")
    return _plain(m[1])


def _plain(text: str) -> float:
    try:
        v = float(text)
    except ValueError:
        raise _Wrong(f"not a number: {text}") from None
    return int(v) if v == int(v) else v


def _season(text: str) -> dict:
    head, _, words = text.partition(";")
    months: list[int] = []
    for part in filter(None, (p.strip() for p in head.split(","))):
        m = re.fullmatch(r"(\d{1,2})(?:\s*-\s*(\d{1,2}))?", part)
        a, b = (int(m[1]), int(m[2] or m[1])) if m else (0, 0)
        if not (1 <= a <= 12 and 1 <= b <= 12):
            raise _Wrong("expected months and then words: `6-8, 12; best in July`")
        months += range(a, b + 1) if a <= b else [*range(a, 13), *range(1, b + 1)]
    out: dict[str, Any] = {"months": sorted(set(months))} if months else {}
    return {**out, **({"text": words.strip()} if words.strip() else {})}


def _duration(text: str) -> dict:
    m = re.fullmatch(r"([\d.]+)(?:\s*-\s*([\d.]+))?\s*(h|d)", text)
    if not m:
        raise _Wrong("expected hours or days, such as 2-3 h or 1 d")
    return {"min": _plain(m[1]), **({"max": _plain(m[2])} if m[2] else {}), "unit": m[3]}


def _position(text: str) -> dict:
    m = re.fullmatch(r"(-?[\d.]+)\s*,\s*(-?[\d.]+)(\s+approximate)?(?:\s*\((.+)\))?", text)
    if not m:
        raise _Wrong("expected `LAT, LON`, then optionally `approximate` and a (source)")
    return {"lat": _plain(m[1]), "lon": _plain(m[2]), "precision": "approximate" if m[3] else "exact",
            **({"source": m[4]} if m[4] else {})}


def _link(text: str) -> dict:
    url, _, title = text.partition(" ")
    if not re.match(r"https?://\S", url):
        raise _Wrong("a link starts with its address: `link: https://… Title (official)`")
    m = re.fullmatch(r"(.*?)\s*\((\w+)\)", title.strip())
    kind = m[2] if m and m[2] in LINK_KINDS else None
    title = m[1] if kind else title.strip()
    return {"url": url, **({"title": title} if title else {}), **({"kind": kind} if kind else {})}


def _folded(name: str) -> str:
    s = unicodedata.normalize("NFKD", name.casefold().replace("&", " and "))
    words = re.findall(r"\w+", "".join(c for c in s if not unicodedata.combining(c) and c not in "'’"))
    return " ".join(w for i, w in enumerate(words) if i or w != "the")


def _km(a: dict, b: dict) -> float:
    la, lb = math.radians(a["lat"]), math.radians(b["lat"])
    h = (math.sin((lb - la) / 2) ** 2
         + math.cos(la) * math.cos(lb) * math.sin(math.radians(b["lon"] - a["lon"]) / 2) ** 2)
    return 12742 * math.asin(math.sqrt(h))


# --- from commands to operations -------------------------------------------------------------------------------


class _Builder:
    """Works on the index of all places, and keeps it up to date, so that a line can use what one above it made."""

    def __init__(self, ix, seen: int | None):
        self.ix, self.seen = ix, seen
        self.ops: list[dict] = []
        self.lines: list[int] = []

    def emit(self, line: int, op: dict) -> None:
        self.ops.append(op)
        self.lines.append(line)

    def item(self, it: Item) -> None:
        if it.verb == "json":
            self.emit(it.line, it.op)
        elif it.verb == "move":
            place = self.find(it.args[0])
            parent = self.find(it.args[1])["id"] if it.args[1].strip("/") else None
            self.update(it.line, place, {"parentId": parent})
        else:
            self.place(it)

    def find(self, ref: str) -> dict:
        from .cli import Fail
        try:
            return self.ix.find(ref)
        except Fail as e:
            raise _Wrong(str(e)) from None

    def category(self, ref: str) -> str:
        from .cli import Fail
        try:
            return self.ix.category(ref)
        except Fail as e:
            raise _Wrong(str(e)) from None

    def home(self, path: str) -> tuple[str | None, str]:
        """Where a new place goes, and its name. An area's name may contain a slash, so the longest match counts."""
        parts = path.strip("/").split("/")
        name = parts[-1].strip()
        if not name:
            raise _Wrong("a place needs a name")
        if len(parts) == 1:
            return None, name
        area = "/".join(parts[:-1])
        try:
            return self.find(area)["id"], name
        except _Wrong as e:
            raise _Wrong(f"{e} (use its id: ID/{name})" if "several" in str(e) else
                         f"there is no area {area!r}; propose it first, on a line above") from None

    def update(self, line: int, place: dict, values: dict) -> None:
        values = {k: v for k, v in values.items() if (place.get(k) or None) != (v or None)}
        if not values:
            return
        op = {"op": "update", "collection": "places", "id": place["id"], "fields": values,
              "old": {k: place.get(k) for k in values}}
        if self.seen is not None:
            op["seen"] = self.seen
        self.emit(line, op)
        if "parentId" in values:
            self.ix.children[place.get("parentId")].remove(place)
            self.ix.children.setdefault(values["parentId"], []).append(place)
        place.update(values)

    def place(self, it: Item) -> None:
        new = it.verb != "edit"
        if new:
            parent, name = self.home(it.args[0])
            now: dict[str, Any] = {"id": new_id(), "name": name, **({"parentId": parent} if parent else {})}
            if it.verb == "propose":
                now["state"] = "proposed"
        else:
            now = self.find(it.args[0])
        values, links, distinct, wrong = self.values(it, now)
        if it.categories:
            try:
                values["categoryIds"] = [self.category(c) for c in it.categories]
            except _Wrong as e:
                wrong.append((it.line, str(e)))
        if wrong:
            raise PlanError(wrong)
        if new:
            rec = {**now, **{k: v for k, v in values.items() if v not in (None, "", [], {})}}
            if not distinct:
                self.known(rec)
            self.emit(it.line, {"op": "create", "collection": "places", "id": rec["id"],
                                "fields": {k: v for k, v in rec.items() if k != "id"}})
            self.ix.places[rec["id"]] = rec
            self.ix.children.setdefault(rec.get("parentId"), []).append(rec)
            now = rec
        elif values:
            self.update(it.line, now, values)
        for n, link in links:
            self.link(n, now["id"], link)

    def values(self, it: Item, now: dict) -> tuple[dict, list, bool, list]:
        values: dict[str, Any] = {}
        links, distinct, wrong = [], False, []
        facts, spot = dict(now.get("facts") or {}), dict((now.get("locations") or [{}])[0])
        for n, name, text in it.fields:
            word, _, rest = name.partition(" ")
            try:
                if name in TEXTS:
                    if name == "name" and not text:
                        raise _Wrong("a place needs a name")
                    values[TEXTS[name]] = text or None
                elif name == "because":
                    values["stateReason"] = text or None
                elif name == "at":
                    for k in ("lat", "lon", "precision", "source"):
                        spot.pop(k, None)
                    spot.update(_position(text) if text else {})
                    values["locations"] = spot
                elif name in SPOTS:
                    spot.pop(SPOTS[name], None)
                    spot.update({SPOTS[name]: text} if text else {})
                    values["locations"] = spot
                elif name == "categories":
                    values["categoryIds"] = [self.category(c) for c in _list(text)]
                elif name == "also called":
                    values["otherNames"] = _list(text)
                elif name == "also in":
                    values["alsoIn"] = [self.find(p)["id"] for p in _list(text)]
                elif name == "season":
                    values["season"] = _season(text) or None
                elif name == "duration":
                    values["duration"] = _duration(text) if text else None
                elif name in MEASURES:
                    key, unit = MEASURES[name]
                    values[key] = _number(text, unit) if text else None
                elif name == "country code":
                    values["countryCode"] = text or None
                elif name == "rating":
                    if text and text not in "12345":
                        raise _Wrong("a rating is 1 to 5")
                    values["rating"] = int(text) if text else None
                elif word == "fact" and rest:
                    facts = {k: v for k, v in facts.items() if k != rest}
                    if text:
                        facts[rest] = {"text": text, "checkedAt": date.today().isoformat()}
                    values["facts"] = facts
                elif word == "source" and rest:
                    if rest not in facts:
                        raise _Wrong(f"there is no fact {rest!r} above it")
                    facts = {**facts, rest: {**facts[rest], "source": text}}
                    values["facts"] = facts
                elif name == "link":
                    links.append((n, _link(text)))
                elif name == "distinct" and it.verb != "edit":
                    if not text:
                        raise _Wrong("say why it isn't the place that is there already")
                    distinct = True
                else:
                    raise _Wrong(f"unknown field {name!r}; use {', '.join(FIELDS)}")
            except _Wrong as e:
                wrong.append((n, str(e)))
        if "locations" in values:
            values["locations"] = [*([spot] if spot else []), *(now.get("locations") or [])[1:]]
        return values, links, distinct, wrong

    def known(self, rec: dict) -> None:
        """Refuses a new place that seems to be there already, in the collection, proposed or rejected."""
        names, at, root, above = self.names(rec), self.at(rec), self.root(rec), self.above(rec)
        for p in self.ix.places.values():
            same = names & self.names(p) and self.root(p) == root
            near = at and p["id"] not in above and self.at(p) and _km(at, self.at(p)) < NEAR_KM
            if same or near:
                state = {"proposed": ", proposed already", "rejected": ", which the owner rejected"}.get(p.get("state"), "")
                raise _Wrong(f"{'the same name as' if same else 'very close to'} {self.ix.path(p)} ({p['id']}){state}. "
                             "If it is another place, add `distinct: why`")

    @staticmethod
    def names(p: dict) -> set[str]:
        return {_folded(n) for n in [p["name"], *p.get("otherNames", [])]} - {""}

    @staticmethod
    def at(p: dict) -> dict | None:
        spot = (p.get("locations") or [{}])[0]
        return spot if spot.get("lat") is not None and spot.get("lon") is not None else None

    def above(self, p: dict) -> list[str]:
        """The areas that hold it, the nearest first."""
        out: list[str] = []
        while p.get("parentId") in self.ix.places and p["parentId"] not in out:
            p = self.ix.places[p["parentId"]]
            out.append(p["id"])
        return out

    def root(self, p: dict) -> str:
        return ([p["id"], *self.above(p)])[-1]

    def link(self, line: int, place: str, link: dict) -> None:
        mine = [x for x in self.ix.records.setdefault("links", []) if x.get("placeId") == place and not x.get("deleted")]
        if any(x["url"] == link["url"] for x in mine):
            raise PlanError([(line, "the place has this link already")])
        rec = {"id": new_id(), "placeId": place, **link,
               "position": max((x.get("position", 0) for x in mine), default=0) + 1}
        self.ix.records["links"].append(rec)
        self.emit(line, {"op": "create", "collection": "links", "id": rec["id"],
                         "fields": {k: v for k, v in rec.items() if k != "id"}})


def build(text: str, ix) -> Built:
    """The operations of a plan. `ix` is the command line's Index of all records; it is changed along the way."""
    seen, items = parse(text)
    b, problems = _Builder(ix, seen), []
    for it in items:
        try:
            b.item(it)
        except PlanError as e:
            problems += e.problems
        except _Wrong as e:
            problems.append((it.line, str(e)))
    if problems:
        raise PlanError(problems)
    if not b.ops:
        raise PlanError([(len(text.splitlines()) or 1, "the plan changes nothing")])
    return Built(b.ops, b.lines)
