"""Route files: GPX, KML and KMZ read into one form, and made light for the devices (docs/architecture.md, "Files").

The original stays as it came. From it comes the light copy that every device keeps: the lines with their heights, and
the named points, without times, heart rate or a point every metre (D98). Its heights are those of the terrain, whatever
the file says (D104), as long as they can be had. `arrange` proposes what several files are
together: the stages of one variant, or variants of their own (D97).

The files come from strangers, so they are read with defusedxml, as a stream, and with limits.
"""

from __future__ import annotations

import io
import json
import math
import re
import zipfile
import zlib
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass, field
from itertools import pairwise
from xml.etree.ElementTree import Element, ParseError

from defusedxml import DefusedXmlException
from defusedxml.ElementTree import iterparse

from .heights import HeightError, Heights

LIGHT = 2  # the form of the light copy. The app keeps its number in the cache's name (web/src/offline/routes.ts)
ASIDE, UPWARD = 3.0, 5.0  # metres that the light line may be off, sideways and in height
STEADY = 10.0  # metres of up or down that count as climb: less is mostly noise of the device
# On the terrain: metres between two looks at it, how far to each side they are averaged, and what counts as climb. With
# these, the climb of a walk recorded by a good device comes out the same (docs/references.md).
LOOK, EVEN, STEADY_GROUND = 20.0, 100.0, 5.0
MOST_LOOKS = 100_000
NEAR = 1.5  # km between the end of one stage and the start of the next
MAX_UNPACKED = 40 * 1024 * 1024
MAX_POINTS, MAX_NAMED = 300_000, 300
TYPES = {"gpx": "application/gpx+xml", "kml": "application/vnd.google-earth.kml+xml",
         "kmz": "application/vnd.google-earth.kmz"}
ONLY = "only GPX, KML and KMZ files are read as routes"

Point = tuple[float, float, float | None]  # longitude, latitude, height


class RouteError(Exception):
    """A file that can't be used as a route, and why."""


@dataclass
class Line:
    name: str | None = None
    segments: list[list[Point]] = field(default_factory=list)

    def points(self) -> list[Point]:
        return [p for s in self.segments for p in s]


@dataclass
class Read:
    """What a file holds. `linked` and `areas` explain a file without a line."""

    lines: list[Line] = field(default_factory=list)
    named: list[tuple[str, float, float]] = field(default_factory=list)
    source: str | None = None
    linked: bool = False
    areas: bool = False


# --- what it is ---------------------------------------------------------------------------------------------


def looks_like_one(data: bytes) -> bool:
    """Whether this could be a route file at all; everything else is taken for a picture."""
    start = data[:64].lstrip(b"\xef\xbb\xbf \t\r\n")
    return (start.startswith((b"PK\x03\x04", b"<", b"\xff\xfe<", b"\xfe\xff\x00<")) or data[8:12] == b".FIT")


def _local(tag: object) -> str:
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def _text(e: Element, name: str) -> str | None:
    for c in e:
        if _local(c.tag) == name:
            return " ".join((c.text or "").split()) or None
    return None


def _number(text: str | None) -> float | None:
    try:
        n = float(text or "")
    except ValueError:
        return None
    return n if math.isfinite(n) else None


def _point(lon: str | None, lat: str | None, height: str | None) -> Point | None:
    x, y, z = _number(lon), _number(lat), _number(height)
    if x is None or y is None or abs(x) > 180 or abs(y) > 90:
        return None
    return x, y, z if z is not None and -500 <= z <= 9000 else None


# --- reading ------------------------------------------------------------------------------------------------


def _elements(data: bytes) -> Iterator[tuple[str, Element]]:
    try:
        yield from iterparse(io.BytesIO(data), events=("start", "end"), forbid_dtd=False)
    except (ParseError, DefusedXmlException, ValueError, LookupError) as e:
        raise RouteError("the file is broken, or was cut off on the way") from e


def _gpx(events: Iterable[tuple[str, Element]], out: Read) -> None:
    line, segment, count = Line(), [], 0
    above: list[str] = []
    for event, e in events:
        tag = _local(e.tag)
        if event == "start":
            above.append(tag)
            if tag in ("trk", "rte"):
                line, segment = Line(), []
            continue
        above.pop()
        if tag in ("trkpt", "rtept"):
            count += 1
            if count > MAX_POINTS:
                raise RouteError(f"the file has more than {MAX_POINTS:,} points")
            if p := _point(e.get("lon"), e.get("lat"), _text(e, "ele")):
                segment.append(p)
            e.clear()
        elif tag == "wpt":
            name, p = _text(e, "name"), _point(e.get("lon"), e.get("lat"), None)
            if name and p:
                out.named.append((name, p[0], p[1]))
            e.clear()
        elif tag == "trkseg":
            line.segments.append(segment)
            segment = []
            e.clear()
        elif tag in ("trk", "rte"):
            line.name = _text(e, "name")
            line.segments.append(segment)  # of a route, whose points stand in no segment
            out.lines.append(line)
            line, segment = Line(), []
            e.clear()
        elif (tag == "link" and not out.source and not {"author", "copyright"} & set(above)
              and re.match(r"https?://[^/]+/[^/]", e.get("href") or "")):
            # The page about this route, and not the front page of the site or a way to write to somebody.
            out.source = e.get("href")


def _coordinates(text: str | None) -> list[Point]:
    found = (_point(*(t.split(",") + [None, None])[:3]) for t in (text or "").split())
    return [p for p in found if p]


def _kml(events: Iterable[tuple[str, Element]], out: Read) -> None:
    above: list[str] = []
    line, spot, count = Line(), None, 0
    track: list[Point] = []
    for event, e in events:
        tag = _local(e.tag)
        if event == "start":
            above.append(tag)
            if tag == "Placemark":
                line, spot = Line(), None
            elif tag == "Track":
                track = []
            continue
        above.pop()
        if tag == "coordinates":
            found = _coordinates(e.text)
            count += len(found)
            if above[-1:] == ["LineString"]:
                line.segments.append(found)
            elif above[-1:] == ["Point"] and found:
                spot = found[0]
            elif "Polygon" in above:
                out.areas = True
            e.clear()
        elif tag == "coord":  # gx:Track, a recording: "longitude latitude height"
            count += 1
            if p := _point(*((e.text or "").split() + [None, None, None])[:3]):
                track.append(p)
            e.clear()
        elif tag == "Track":
            line.segments.append(track)
        elif tag == "Placemark":
            name = _text(e, "name")
            if any(line.segments):
                line.name = name
                out.lines.append(line)
            elif spot and name:
                out.named.append((name, spot[0], spot[1]))
            line, spot = Line(), None
            e.clear()
        elif tag == "NetworkLink":
            out.linked = True
        if count > MAX_POINTS:
            raise RouteError(f"the file has more than {MAX_POINTS:,} points")


def _unpacked(data: bytes) -> list[bytes]:
    """The KML files in a KMZ, the main one first."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            inside = [i for i in z.infolist() if i.filename.lower().endswith(".kml") and not i.is_dir()]
            if not inside:
                raise RouteError(f"there is no KML in this archive; {ONLY}")
            out, left = [], MAX_UNPACKED
            for i in inside:
                with z.open(i) as f:
                    part = f.read(left + 1)  # what the archive says about its size isn't to be trusted
                left -= len(part)
                if left < 0:
                    raise RouteError(f"unpacked, the file has more than {MAX_UNPACKED // 1024 // 1024} MB")
                out.append(part)
            return out
    except (zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError, RuntimeError, OSError) as e:
        raise RouteError("the archive is broken, or was cut off on the way") from e


def _xml(data: bytes, out: Read) -> str:
    events = _elements(data)
    _, root = next(events, (None, None))
    kind = _local(root.tag) if root is not None else ""

    def all_of_it():
        yield "start", root
        yield from events
    if kind == "gpx":
        _gpx(all_of_it(), out)
    elif kind == "kml":
        _kml(all_of_it(), out)
    elif kind == "TrainingCenterDatabase":
        raise RouteError(f"this is a TCX file; {ONLY}. The site or app it is from usually exports GPX as well")
    else:
        raise RouteError(ONLY)
    return kind


def read(data: bytes) -> tuple[str, Read]:
    """The kind of a file (`gpx`, `kml` or `kmz`) and what it holds: at least one line."""
    if data[8:12] == b".FIT":
        raise RouteError(f"this is a FIT file; {ONLY}. The site or app it is from usually exports GPX as well")
    out = Read()
    if data.startswith(b"PK\x03\x04"):
        kind = "kmz"
        for part in _unpacked(data):
            _xml(part, out)
    else:
        kind = _xml(data, out)
    out.lines = _tidy(out.lines)
    out.named = list(dict.fromkeys(out.named))[:MAX_NAMED]
    if not out.lines:
        if out.linked:
            raise RouteError("the file only links to a map on the internet. Export that map again, with all its data")
        raise RouteError("there are only areas in this file, and no line" if out.areas else "there is no line in this file")
    return kind, out


def _tidy(lines: list[Line]) -> list[Line]:
    """Without empty pieces, heights that say nothing, and a line that stands there twice, as a track and as a route."""
    out, seen = [], set()
    for x in lines:
        x.segments = [s for s in x.segments if len(s) > 1]
        heights = {p[2] for p in x.points()}
        if not x.segments:
            continue
        if len(heights) < 2 or sum(p[2] is None for p in x.points()) > 0.5 * len(x.points()):
            x.segments = [[(p[0], p[1], None) for p in s] for s in x.segments]
        elif None in heights:
            last = next(p[2] for p in x.points() if p[2] is not None)
            for s in x.segments:
                for i, p in enumerate(s):
                    last = p[2] if p[2] is not None else last
                    s[i] = (p[0], p[1], last)
        same = tuple((round(p[0], 5), round(p[1], 5)) for p in x.points())
        if same not in seen and length(x) > 0:
            seen.add(same)
            out.append(x)
    return out


# --- measuring and thinning ---------------------------------------------------------------------------------


def km(a: Point, b: Point) -> float:
    r = math.pi / 180
    h = (math.sin((b[1] - a[1]) * r / 2) ** 2
         + math.cos(a[1] * r) * math.cos(b[1] * r) * math.sin((b[0] - a[0]) * r / 2) ** 2)
    return 12742 * math.asin(math.sqrt(min(1.0, h)))


def length(line: Line) -> float:
    """In km. What lies between two segments, such as a pause or a lift, doesn't count."""
    return sum(km(a, b) for s in line.segments for a, b in pairwise(s))


def climb(line: Line) -> float | None:
    """Metres up in all, without the small ups and downs that are mostly noise."""
    heights = [p[2] for p in line.points()]
    return None if None in heights or not heights else _ups(heights, STEADY)


def _ups(heights: Sequence[float], steady: float) -> float:
    up, at = 0.0, heights[0]
    for h in heights:
        if h > at + steady:
            up, at = up + h - at, h
        elif h < at - steady:
            at = h
    return up


def _between(a: Point, b: Point, t: float) -> tuple[float, float]:
    return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t


@dataclass
class Walked:
    """A segment with looks at the ground at even distances. `far` is how far each of its points is along it, in metres."""

    points: list[Point]
    far: list[float]
    step: float
    looks: list[tuple[float, float]]

    @classmethod
    def along(cls, points: list[Point], step: float) -> Walked:
        far = [0.0]
        for a, b in pairwise(points):
            far.append(far[-1] + km(a, b) * 1000)
        n = max(1, math.ceil(far[-1] / step))
        step, looks, i = far[-1] / n, [], 0
        for k in range(n + 1):
            d = k * step
            while i < len(points) - 2 and far[i + 1] < d:
                i += 1
            gap = far[i + 1] - far[i]
            looks.append(_between(points[i], points[i + 1], min(1.0, (d - far[i]) / gap) if gap else 0.0))
        return cls(points, far, step, looks)

    def on(self, ground: list[float]) -> tuple[list[Point], float]:
        """Its points at the height of the ground, with more of them where the file has few, and how much it climbs."""
        side = round(EVEN / self.step) if self.step else 0
        added = [0.0]
        for h in ground:
            added.append(added[-1] + h)
        even = []
        for i in range(len(ground)):
            a, b = max(0, i - side), min(len(ground), i + side + 1)
            even.append((added[b] - added[a]) / (b - a))

        def height(d: float) -> float:
            at = d / self.step if self.step else 0.0
            i = min(int(at), len(even) - 2)
            return even[i] + (even[i + 1] - even[i]) * min(1.0, at - i)
        every = max(1, side)
        more = [(k * self.step, self.looks[k]) for k in range(every, len(self.looks) - 1, every)]
        out, i = [], 0
        for p, d in zip(self.points, self.far, strict=True):
            while i < len(more) and more[i][0] < d:
                out.append((*more[i][1], height(more[i][0])))
                i += 1
            out.append((p[0], p[1], height(d)))
        return out, _ups(even, STEADY_GROUND)


def on_ground(lines: list[Line], heights: Heights) -> list[tuple[Line, float]]:
    """The lines at the heights of the terrain, each with its climb. As with the length, a pause doesn't count."""
    step = max(LOOK, sum(map(length, lines)) * 1000 / MOST_LOOKS)
    walked = [[Walked.along(s, step) for s in x.segments] for x in lines]
    ground, at, out = heights.of([p for x in walked for s in x for p in s.looks]), 0, []
    for x, segments in zip(lines, walked, strict=True):
        line, up = Line(x.name), 0.0
        for s in segments:
            points, ups = s.on(ground[at:at + len(s.looks)])
            at += len(s.looks)
            line.segments.append(points)
            up += ups
        out.append((line, up))
    return out


def thin(points: list[Point], at_once: int = 2000) -> list[Point]:
    """Only the points that are needed to stay within ASIDE and UPWARD of the line (Douglas and Peucker). In pieces, so
    that a strange line can't take for ever."""
    if len(points) > at_once:
        out: list[Point] = []
        for i in range(0, len(points) - 1, at_once - 1):
            out += thin(points[i:i + at_once])[1 if out else 0:]
        return out
    if len(points) < 3:
        return points
    wide = math.cos(points[0][1] * math.pi / 180) * 111_320 / ASIDE
    q = [(p[0] * wide, p[1] * 110_540 / ASIDE, (p[2] or 0) / UPWARD) for p in points]
    keep, todo = {0, len(q) - 1}, [(0, len(q) - 1)]
    while todo:
        a, b = todo.pop()
        ax, ay, az = q[a]
        dx, dy, dz = q[b][0] - ax, q[b][1] - ay, q[b][2] - az
        whole, most, at = dx * dx + dy * dy + dz * dz, 1.0, 0
        for i in range(a + 1, b):
            x, y, z = q[i][0] - ax, q[i][1] - ay, q[i][2] - az
            t = min(1.0, max(0.0, (x * dx + y * dy + z * dz) / whole)) if whole else 0.0
            off = (x - t * dx) ** 2 + (y - t * dy) ** 2 + (z - t * dz) ** 2
            if off > most:
                most, at = off, i
        if at:
            keep.add(at)
            todo += [(a, at), (at, b)]
    return [points[i] for i in sorted(keep)]


def light(kind: str, r: Read, heights: Heights | None = None) -> dict:
    """The light copy, as devices keep it. A point is [longitude, latitude] or [longitude, latitude, height]. `heights`
    says where these are from: the terrain, or the file while the terrain can't be had, or nowhere."""
    def short(p: Point) -> list[float]:
        at = [round(p[0], 6), round(p[1], 6)]
        return at if p[2] is None else [*at, round(p[2])]

    origin, measured = None, [(x, climb(x)) for x in r.lines]
    if any(up is not None for _, up in measured):
        origin = "file"
    if heights:
        try:
            origin, measured = "terrain", on_ground(r.lines, heights)
        except HeightError:
            pass
    lines = [{"name": x.name, "km": round(length(whole), 2), "up": None if up is None else round(up),
              "segments": [[short(p) for p in thin(s)] for s in x.segments]}
             for whole, (x, up) in zip(r.lines, measured, strict=True)]
    return {"format": LIGHT, "kind": kind, "source": r.source, "heights": origin, "lines": lines,
            "named": [{"name": n, "at": [round(x, 6), round(y, 6)]} for n, x, y in r.named]}


def packed(data: bytes, heights: Heights | None = None) -> tuple[bytes, bool]:
    """The light copy of a route file as JSON, and whether it is final: with other heights it is made again later."""
    about = light(*read(data), heights)
    return json.dumps(about, ensure_ascii=False, separators=(",", ":")).encode(), about["heights"] == "terrain"


# --- what several files are together ------------------------------------------------------------------------

MACHINE = re.compile(r"\d{4}-?\d\d-?\d\dT?|^(activity|track|route|path|line|untitled)?[ _-]*\d*$|^[\d\W_]+$", re.IGNORECASE)
NUMBERED = re.compile(r"\b(day|stage|part|section|etappe|tag|etape|étape|día|giorno|день)[ _-]*\d+", re.IGNORECASE)


def _natural(s: str) -> list:
    return [(0, int(x), "") if x.isdigit() else (1, 0, x) for x in re.split(r"(\d+)", s.lower()) if x]


def _stem(file: str) -> str:
    return " ".join(re.sub(r"\.(gpx|kml|kmz)$", "", file.strip(), flags=re.IGNORECASE).replace("_", " ").replace("-", " ").split())


@dataclass
class Unit:
    """One line of one file, on its way to a stage."""

    checksum: str
    file: str
    line: int
    about: dict

    @property
    def start(self) -> Point:
        return self.about["segments"][0][0]

    @property
    def end(self) -> Point:
        return self.about["segments"][-1][-1]

    @property
    def loop(self) -> bool:
        return km(self.start, self.end) <= NEAR and self.about["km"] > 2 * NEAR

    def named(self) -> str | None:
        n = self.about["name"]
        return n if n and not MACHINE.search(n) else None


def _chain(units: list[Unit]) -> list[list[Unit]]:
    """Units that follow each other, in their order. A round trip follows nothing: it is a whole of its own."""
    left, out = list(units), []
    follows = {id(b): a for a in units for b in units
               if a is not b and not a.loop and not b.loop and km(a.end, b.start) <= NEAR}
    while left:
        now = next((u for u in left if id(u) not in follows or follows[id(u)] not in left), left[0])
        piece = [now]
        left.remove(now)
        while True:
            near = [(km(piece[-1].end, u.start), i) for i, u in enumerate(left) if not u.loop and not piece[-1].loop]
            if not near or min(near)[0] > NEAR:
                break
            piece.append(left.pop(min(near)[1]))
        out.append(piece)
    return out


def _off(p: Point, u: Unit) -> float:
    """How far a point is from a line, in km. The line's own points can be far apart, because it is thinned."""
    wide, high = math.cos(p[1] * math.pi / 180) * 111.32, 110.54
    best = math.inf
    for s in u.about["segments"]:
        at = [((q[0] - p[0]) * wide, (q[1] - p[1]) * high) for q in s]
        for (ax, ay), (bx, by) in pairwise(at):
            dx, dy = bx - ax, by - ay
            whole = dx * dx + dy * dy
            t = min(1.0, max(0.0, -(ax * dx + ay * dy) / whole)) if whole else 0.0
            best = min(best, math.hypot(ax + t * dx, ay + t * dy))
    return best


def _aside(u: Unit, main: Unit) -> bool:
    """A detour leaves the main line and comes back to it. A stage only starts where another one ends."""
    return u.about["km"] < main.about["km"] / 2 and all(_off(end, main) <= 0.5 for end in (u.start, u.end))


def _stage_names(units: list[Unit]) -> list[str | None]:
    """Short names for stages: what they share is left out, and their number too, because the list has one."""
    files, own = [_stem(u.file) for u in units], [u.named() for u in units]
    distinct = len(set(own)) == len(own) and all(own)
    several = len({u.checksum for u in units}) == len(units)
    # A file's name is somebody's choice, unless it is only a number, such as "day 1".
    numbered = all(NUMBERED.search(f) for f in files) and not all(NUMBERED.fullmatch(f) for f in files)
    names = files if several and (not distinct or numbered) else own
    if not all(names) or len(names) < 2:
        return [n or None for n in names]
    words = [n.split() for n in names]
    first = 0
    while all(len(w) > first + 1 for w in words) and len({w[first].lower() for w in words}) == 1:
        first += 1
    last = 0
    while all(len(w) > first + last + 1 for w in words) and len({w[-1 - last].lower() for w in words}) == 1:
        last += 1
    out = []
    for w in words:
        if first and NUMBERED.fullmatch(" ".join(w[first - 1:first + 1])):
            w, cut = w[first - 1:], 0
        else:
            cut = first
        kept = " ".join(w[cut:len(w) - last])
        plain = re.sub(rf"^({NUMBERED.pattern}|\d+)[ :.,)–-]*", "", kept, flags=re.IGNORECASE)
        out.append(plain or kept)
    return out if all(out) else list(names)


def _part(u: Unit, name: str | None, detour: bool = False) -> dict:
    up = u.about["up"]
    return {"file": u.checksum, "line": u.line, **({"name": name} if name else {}), "distanceKm": round(u.about["km"], 1),
            **({} if up is None else {"ascentM": up}), **({"detour": True} if detour else {})}


def _twins(a: dict, b: dict) -> bool:
    """The same lines in two formats. Two GPX files that are alike may be two people's, so both are kept."""
    def alike(x: dict, y: dict) -> bool:
        ends = [(x["segments"][0][0], y["segments"][0][0]), (x["segments"][-1][-1], y["segments"][-1][-1])]
        return all(km(p, q) < 0.1 for p, q in ends) and abs(x["km"] - y["km"]) <= 0.02 * max(x["km"], y["km"])
    return ((a["kind"] == "gpx") != (b["kind"] == "gpx") and len(a["lines"]) == len(b["lines"])
            and all(map(alike, a["lines"], b["lines"])))


def arrange(files: list[tuple[str, str, dict]], how: str | None = None) -> dict:
    """What files (checksum, name, light copy) are together. `how` settles it: "stages" of one variant, or "variants".

    Returns `variants`, each with a `name` or none, a `source`, its `parts` as a route record has them, and `start`;
    and in `twice` the files that only repeat another one in the other format.
    """
    singles: list[Unit] = []
    variants: list[tuple[list[Unit], list[Unit]]] = []  # stages, detours
    twice: list[str] = []
    of = {c: light for c, _, light in files}
    kept: list[tuple[str, str, dict]] = []
    for f in sorted(files, key=lambda f: (f[2]["kind"] != "gpx", _natural(f[1]))):
        if any(f[0] == k[0] or _twins(f[2], k[2]) for k in kept):
            twice.append(f[1])
        else:
            kept.append(f)
    for checksum, file, about in sorted(kept, key=lambda f: _natural(f[1])):
        units = [Unit(checksum, file, i, x) for i, x in enumerate(about["lines"])]
        if len(units) == 1:
            singles += units
            continue
        main = max(units, key=lambda u: u.about["km"])
        rest = [u for u in units if u is not main]
        days, aside = _chain(rest), [u for u in rest if _aside(u, main)]
        if how == "stages":
            variants.append(([u for c in _chain(units) for u in c], []))
        elif len(days) <= len(rest) / 2 and abs(sum(u.about["km"] for u in rest) / main.about["km"] - 1) < 0.15:
            variants += [([main], []), ([u for c in days for u in c], [])]  # the whole, and day by day
        else:
            variants.append(([u for c in _chain([u for u in units if u not in aside]) for u in c], aside))
    if how == "variants" or len(singles) == 1:
        variants += [([u], []) for u in singles]
    elif singles:
        chains = _chain(singles)
        if how == "stages":
            variants.append(([u for c in chains for u in c], []))
        else:
            # A missing stage leaves a gap, so pieces that aren't far from each other still belong together. What starts
            # or ends where another piece does, or is much longer than a stage, is another way to do the same.
            longest = max((u.about["km"] for c in chains if len(c) > 1 for u in c), default=0)

            def another(c: list[Unit]) -> bool:
                return c[0].loop or c[0].about["km"] > 1.5 * longest or any(km(c[0].start, x[0].start) <= NEAR or km(c[-1].end, x[-1].end) <= NEAR
                                        for x in chains if x is not c and len(x) > 1)
            pieces = [c for c in chains if len(c) > 1 or not another(c)] if any(len(c) > 1 for c in chains) else []
            whole: list[list[Unit]] = []
            for c in sorted(pieces, key=lambda c: _natural(c[0].named() or c[0].file)):
                if whole and km(whole[-1][-1].end, c[0].start) < 60:
                    whole[-1] += c
                else:
                    whole.append(list(c))
            variants += [(w, []) for w in whole] + [(c, []) for c in chains if c not in pieces]
    out = []
    for stages, detours in variants:
        if len(stages) == 1:
            u = stages[0]
            name, parts = (u.named() or _stem(u.file))[:80], [_part(u, None)]
        else:
            name, parts = None, [_part(u, n) for u, n in zip(stages, _stage_names(stages))]
        parts += [_part(u, u.named(), detour=True) for u in detours]
        source = next((s for u in stages if (s := of[u.checksum].get("source"))), None)
        out.append({"name": name, "source": source, "parts": parts, "start": stages[0].start[:2]})
    return {"variants": out, "twice": twice}
