"""Whether anything got lost or was made up between the notes and the records.

Each line is compared with the records made from it, and not with all words of the collection, where a common word would
always stand somewhere. The other way round, a record may only say what its own lines say. What is left out on purpose
stands in FOLDER/leftovers.yaml: {"Note.md:12": reason}, or {"Note.md:12": {words: [..], why: reason}} for a part of it.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter

import yaml
from notes import GEO, HEADINGS, URL, distance_km, links_in, points, properties, where

GLUE = set("a an and are as at by for from in into is it its near of on or town city the this to via with".split())  # no loss by themselves
MARKS = {"more", "ideas", "not", "found"}  # what a tidied page may say by itself

# What a line is made of besides its words, and what `details` turns into the name of a detail.
LABELS = re.compile(r"\b(Open|Admission): |oai_citation:\d+")


def plain(s: str) -> str:
    return unicodedata.normalize("NFKC", s).replace("’", "'").lower()


def words(s: str) -> set[str]:
    return set(re.findall(r"\w+", plain(re.sub(URL, " ", s))))


def urls(s: str) -> set[str]:
    return {x["url"] for x in links_in(s)[1]}


def says(r: dict) -> str:
    """Everything a record says in words."""
    f, out = r["fields"], []
    for k in ("name", "summary", "note", "title", "body", "text", "url"):
        out.append(re.sub(r"\(place:[a-z0-9]+\)", "", f.get(k) or ""))
    out += f.get("otherNames", [])
    for x in f.get("locations", []):
        out += [x.get("label") or "", x.get("address") or ""]
    out += [x["text"] for x in f.get("facts", {}).values()]
    out.append((f.get("season") or {}).get("text") or "")
    return "\n".join(out)


def _more(r: dict) -> set[str]:
    """What a record says in numbers."""
    f, out = r["fields"], set()
    if f.get("day"):
        out |= {"day", str(f["day"]), str(f["day"] + (f.get("days") or 1) - 1)}
    if d := f.get("duration"):
        out |= {w for k in ("min", "max") if d.get(k) for w in words(f"{d[k]:g}")} | {"days" if d["unit"] == "d" else "hours"}
    if km := f.get("distanceKm"):
        out |= words(f"{km:g}km") | words(f"{km:g} km")
    for k in ("time", "timeEnd"):  # 06:55 is written 6:55 in a note
        if t := f.get(k):
            out |= words(t) | {str(int(x)) for x in t.split(":")}
    return out


def _tidy(r: dict, line: set[str]) -> set[str]:
    """The words of the one line of a tidied page that says most of this line. All words of a long page would hide a loss."""
    return max((words(x) for x in r["fields"]["body"].split("\n")), key=lambda w: len(w & line), default=set())


def lines_of(spec: str) -> set[int]:
    """"5-20, 31" as numbers."""
    return {i for x in str(spec).split(",") for a, _, b in [x.strip().partition("-")] for i in range(int(a), int(b or a) + 1)}


def leftovers(folder) -> dict[tuple[str, int], dict]:
    file, out = folder / "leftovers.yaml", {}
    for spec, x in (yaml.safe_load(file.read_text(encoding="utf-8")) or {}).items() if file.exists() else []:
        if isinstance(x, dict) and set(x) != {"words", "why"}:
            raise ValueError(f"leftovers.yaml: {spec} needs words and why, and nothing else; a comma may need quotes")
        name, a, b = where(spec)
        for i in range(a, b + 1):
            out[name, i] = x if isinstance(x, dict) else {"words": None, "why": x}
    return out


def lost(b) -> list[str]:
    """Lines, or words of them, that no record made from them holds."""
    by_line: dict[tuple[str, int], list[dict]] = {}
    for r in b.records:
        for s in r["from"]:
            file, a, z = where(s)
            for i in range(a, z + 1):
                by_line.setdefault((file, i), []).append(r)
    left, out, only = leftovers(b.folder), [], b.cfg.get("only", {})
    for file, lines in b.notes.lines.items():
        props, start = properties(lines)
        if props:
            out += [f"{file}: {x}" for x in _lost_properties(props, by_line.get((file, 1), []))]
        mine = lines_of(only[file.removesuffix(".md")]) if file.removesuffix(".md") in only else None
        for i, line in enumerate(lines[start:], start + 1):
            if mine is not None and i not in mine:
                continue
            text = GEO.sub(r"\1", re.sub(r"!\[\[.*?\]\]", "", line))
            for at in points(line) if "geo" not in ((left.get((file, i)) or {}).get("words") or []) else []:  # the note's point is wrong
                if not any((x.get("lat"), x.get("lon")) == (at["lat"], at["lon"]) for r in by_line.get((file, i), [])
                           for x in r["fields"].get("locations", [])):
                    out.append(f"{file}:{i} point {at['lat']},{at['lon']}")
            if b.dashes:
                text = re.sub(r"^(\s*[-*•] )\[[ xX]\] ", r"\1", re.sub(r"^\s*\d+[.)] ", "", text))
                if re.fullmatch(r"\s*([-*•] )?(TBD|TODO|[^:]{1,60}:)\s*", text) and not urls(text):
                    continue  # a heading
            if not text.strip() or re.match(r"\s*(#|---$|\*[^*]+\*$)", text) or \
                    text.strip().strip("*:").lower() in HEADINGS:
                continue
            rs, x = by_line.get((file, i), []), left.get((file, i))
            if x and x["words"] is None:
                continue
            its = words(LABELS.sub(" ", text))
            have = set().union(*(_tidy(r, its) if r.get("tidy") else words(says(r)) | _more(r) for r in rs)) if rs else set()
            mw = its - have - {plain(w) for w in (x or {}).get("words", [])} - (GLUE if b.dashes else set())
            mu = urls(text) - {r["fields"].get("url") for r in rs} - {u for r in rs for u in urls(says(r))}
            if mw or mu:
                out.append(f"{file}:{i} {sorted(mw)} {sorted(mu) or ''}".rstrip())
        pictures = set(re.findall(r"!\[\[([^\]|]+)", "\n".join(x for i, x in enumerate(lines, 1) if mine is None or i in mine)))
        if missing := pictures - {x.removeprefix("pictures/") for x in b.files.values()}:
            out.append(f"{file}: pictures {sorted(missing)}")
    return out


def _lost_properties(props: dict, rs: list[dict]) -> list[str]:
    p = next((r["fields"] for r in rs if r["collection"] == "places"), {})
    visits = [r["fields"] for r in rs if r["collection"] == "visits"]
    at = (p.get("locations") or [{}])[0]
    out = []
    if "location" in props and [float(x) for x in props["location"].split(",")] != [at.get("lat"), at.get("lon")]:
        out.append("location")
    if "rating" in props and str(p.get("rating")) != props["rating"]:
        out.append("rating")
    if "distance" in props and p.get("distanceKm") != distance_km(props["distance"]):
        out.append("distance")
    if (props.get("visited") == "true") and not visits:
        out.append("visited")
    if "review" in props and props["review"] not in [v.get("note") for v in visits]:
        out.append("review")
    return out


def invented(b) -> list[str]:
    """What a record says that its lines don't."""
    out = []
    for r in b.records:
        if r.get("given"):
            continue
        source = "\n".join(line for s in r["from"] for line in b.notes.at(s))
        # The name of a note is a source too.
        source += "\n" + "\n".join(where(s)[0].removesuffix(".md") for s in r["from"])
        known = words(source) | words(r.get("called", "")) | (MARKS if r.get("tidy") else set())
        known |= GLUE if b.dashes else set()
        mw, mu = words(says(r)) - known, ({r["fields"]["url"]} if r["fields"].get("url") else set()) - urls(source)
        if mw or mu:
            out.append(f"{r['key']} {sorted(mw)} {sorted(mu) or ''}".rstrip())
    return out


def report(b) -> int:
    print(dict(Counter(r["collection"] for r in b.records)))
    a, z = lost(b), invented(b)
    print(f"{len(a)} lines with something that is in no record made from them")
    print(*(f"  {x}" for x in a), sep="\n")
    print(f"{len(z)} records that say something their lines don't")
    print(*(f"  {x}" for x in z), sep="\n")
    return 1 if a or z else 0
