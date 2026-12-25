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


def bullet(lines: list[str]) -> Found:
    """`- **Name** (where) – text https://…`, `- Name: text`, `- [Name](https://…)`, and the lines indented below."""
    out = Found()
    for i, raw in enumerate(lines):
        line = re.sub(r"^\s*[-*] ", "", raw).strip()
        line = re.sub(r"\[\[([^\]|]+)(?:\|[^\]]*)?\]\]", r"\1", line)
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
        if m := re.match(r"\*\*(.+?)\*\*(.*)$", line):
            name, rest = m[1], m[2]
        else:
            name, sep, rest = line.partition(": ")
            if not sep:
                m = re.match(r"(.+?)(\s*\([^)]*\).*)$", line)
                name, rest = (m[1], m[2]) if m else (line, "")
        if m := re.match(r"(.+?)\s*\(([^)]*)\)$", name):
            name, out.place = m[1], m[2]
        elif m := re.match(r"\s*\(([^)]*)\)", rest):
            out.place, rest = m[1], rest[m.end():]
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
