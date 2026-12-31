"""Reads Markdown notes about places: a note with properties, and a bullet in a longer note. Nothing is guessed that
isn't written there; what a line says goes into a name, a text, a detail or a link."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

URL = r"https?://[^\s\])>]+"
MD_LINK = re.compile(r"\[((?:[^\[\]]|\\\|)+)\]\((" + URL + r")\)")
IMAGE = re.compile(r"!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]")
HEADINGS = {"references", "resources", "see also", "source", "visited", "didn't visit yet"}
GEO = re.compile(r"\[([^\[\]]+)\]\(geo:([\d.,\s-]*)\)")  # a point of the Map View plugin; it may be empty
UNUSED = {"locations", "draft"}  # they switch the map on, or say that a note isn't finished
PROPERTIES = {"location", "country", "visited", "rating", "review", "distance"}
MILE = 1.609344


@dataclass
class Found:
    """What some lines say about one place."""

    name: str | None = None
    place: str | None = None  # where it is, in words: "(Soho)"
    text: list[str] = field(default_factory=list)
    links: list[dict] = field(default_factory=list)
    pictures: list[str] = field(default_factory=list)
    facts: dict[str, str] = field(default_factory=dict)
    fields: dict = field(default_factory=dict)
    others: list[str] = field(default_factory=list)  # its name in the local script, or as letters: (MALBA)
    visited: bool = False
    review: str | None = None


def clean(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("\\|", "|")).strip()


def title_of(s: str) -> str:
    s = re.sub(r"^oai_citation:\d+‡", "", clean(s))
    return "" if s.startswith("Title Unavailable") else s  # saved while the page didn't answer


def links_in(line: str) -> tuple[str, list[dict]]:
    """The line without its links, and the links."""
    out = [(m.start(), {"url": m[2], "title": title_of(m[1])}) for m in MD_LINK.finditer(line)]
    rest = MD_LINK.sub(lambda m: " " * len(m[0]), line)
    out += [(m.start(), {"url": m[0].rstrip(",.;")}) for m in re.finditer(URL, rest)]
    return re.sub(URL + r",?", "", rest), [x for _, x in sorted(out, key=lambda x: x[0])]


def details(text: str) -> tuple[str, dict[str, str]]:
    """"Open: …", "Admission: …" and "Around 2 h drive." out of a text, as details of the place."""
    facts = {}
    for name, pattern in (("opening", r"\bOpen: (.+?)\.(?=\s|$)"), ("price", r"\bAdmission: (.+?)\.(?=\s|$)"),
                          ("transport", r"\b(Around [\d.\-–]+ ?(?:h|min)\b[^.]*)\.(?=\s|$)")):
        if m := re.search(pattern, text):
            facts[name] = m[1]
            text = text[:m.start()] + text[m.end():]
    return clean(text), facts


OTHER_SCRIPT = re.compile(r"[\u0400-\u04ff\u0e00-\u0e7f\u10a0-\u10ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]")
MEASURE = re.compile(r"\d ?(km|m|miles?|hours?|h|min|days?|nights?)\b", re.I)


def _aside(found: Found, s: str, dashes: bool) -> str | None:
    """What stands in brackets after a name: where it is, unless it is another name for it or says how long it takes."""
    if dashes and (s == "UNESCO" or (OTHER_SCRIPT.search(s) and s[:1].islower())):
        found.text.append(s)
    elif dashes and (OTHER_SCRIPT.search(s) or re.fullmatch(r"[A-Z][A-Za-z]?[A-Z]{1,6}", s)):
        found.others += [x.strip() for x in s.split(",")]
    elif dashes and (MEASURE.search(s) or not s[:1].isupper() or len(s.split()) > 4 or "/" in s):
        found.text.append(s)  # what it is, not where
    else:
        return s
    return None


def points(line: str) -> list[dict]:
    """The points of `[Name](geo:59.9,10.7)`."""
    return [{"lat": float(a), "lon": float(b)} for m in GEO.finditer(line) if m[2].strip() for a, b in [m[2].split(",")]]


def bullet(lines: list[str], dashes: bool = False) -> Found:
    """`- **Name** (where) – text https://…`, `- Name: text`, `- [Name](https://…)`, and the lines indented below.

    With `dashes` also `- [x] *Name (名字)* – text` and `- Name - text`, as in the notes on countries."""
    out = Found()
    for i, raw in enumerate(lines):
        line = re.sub(r"^\s*[-*•] ", "", raw).strip()
        if dashes and (m := re.match(r"\[([ xX])\] ", line)):
            out.visited, line = out.visited or m[1] != " ", line[m.end():]
        line = re.sub(r"\[\[([^\]|]+)(?:\|[^\]]*)?\]\]", r"\1", line)
        if at := points(line):
            out.fields.setdefault("locations", at)
        line = GEO.sub(r"\1", line)
        if i == 0 and (m := MD_LINK.match(line)):
            out.name = title_of(m[1])
        line, links = links_in(line)
        out.links += links
        line = clean(re.sub(r"[⭐☆]+\.?", " ", line))
        line = re.sub(r"^(?:[-–—]\s*)+|(?:\s*[-–—])+$", "", line).strip()
        if i or out.name:
            if line:
                out.text.append(line)
            continue
        if m := re.match(r"\*\*(.+?)\*\*(.*)$", line) or (dashes and re.match(r"\*(.+?)\*(.*)$", line)):
            name, rest = m[1], m[2]
        elif dashes and (m := re.match(r"(.+?) [-–—] (.*)$", line)) and ": " not in m[1]:
            name, rest = m[1], m[2]
        else:
            name, sep, rest = line.partition(": ")
            if not sep:
                m = re.match(r"(.+?)(\s*\([^)]*\).*)$", line)
                name, rest = (m[1], m[2]) if m else (line, "")
        if m := re.match(r"(.+?)\s*\(([^)]*)\)$", name):
            name, out.place = m[1], _aside(out, m[2], dashes)
        elif m := re.match(r"\s*\(([^)]*)\)", rest):
            out.place, rest = _aside(out, m[1], dashes), rest[m.end():]
        out.name = name.rstrip(":").strip()
        rest = re.sub(r"^[\s:.–—-]+", "", rest)
        if rest:
            out.text.append(rest)
    text = []
    for t in out.text:
        t, facts = details(t)
        out.facts.update(facts)
        # What an emptied line leaves behind: dashes and stops between things that were taken out.
        t = re.sub(r"^[\s.–—-]+", "", t)
        if t:
            text.append(t)
    out.text = text
    return out


def distance_km(s: str) -> float:
    m = re.fullmatch(r"([\d.]+)\s*(km|miles?|mi)", s)
    if not m:
        raise ValueError(f"a distance that isn't understood: {s!r}")
    return round(float(m[1]) * (1 if m[2] == "km" else MILE), 1)


def properties(lines: list[str]) -> tuple[dict[str, str], int]:
    """The properties at the top of a note that aren't empty, and the number of lines they take."""
    if not lines or lines[0] != "---":
        return {}, 0
    end = lines.index("---", 1)
    out = {}
    for line in lines[1:end]:
        k, sep, v = line.partition(":")
        if k in UNUSED:
            continue
        if not sep or k not in PROPERTIES:
            raise ValueError(f"a property that isn't known: {line!r}")
        v = v.strip()
        if len(v) > 1 and v[0] == v[-1] == '"':
            v = v[1:-1].replace('\\"', '"')
        if v:
            out[k] = v
    return out, end + 1


def place_note(lines: list[str], without: set[int] = frozenset()) -> Found:
    """A note about one place. `without` are line numbers, from 1, that belong to something else."""
    props, start = properties(lines)
    out = Found()
    if "location" in props:
        lat, lon = (float(x) for x in props["location"].split(","))
        out.fields["locations"] = [{"lat": lat, "lon": lon}]
    if "rating" in props:
        out.fields["rating"] = int(props["rating"])
    if "distance" in props:
        out.fields["distanceKm"] = distance_km(props["distance"])
    out.visited, out.review = props.get("visited") == "true", props.get("review")
    if out.review and not out.visited:
        raise ValueError("a review without a visit")
    for n, raw in enumerate(lines[start:], start + 1):
        if n in without or not raw.strip() or raw.strip().rstrip(":").lower() in HEADINGS:
            continue
        out.pictures += IMAGE.findall(raw)
        line, links = links_in(IMAGE.sub("", raw))
        out.links += links
        if re.sub(r"[\s\-*]", "", line):
            out.text.append(line.strip())
    return out


class Notes:
    """The copied notes of one folder. Lines are named as `Note.md:3` or `Note.md:3-5`."""

    def __init__(self, folder: Path):
        self.lines = {f.name: f.read_text(encoding="utf-8").split("\n") for f in sorted(folder.glob("*.md"))}

    def at(self, spec: str) -> list[str]:
        file, a, b = where(spec)
        return self.lines[file][a - 1:b]


def where(spec: str) -> tuple[str, int, int]:
    file, _, r = spec.rpartition(":")
    a, _, b = r.partition("-")
    return file, int(a), int(b or a)
