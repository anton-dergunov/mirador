"""Looking up the details of one place, for the owner to take or leave (docs/architecture.md, "Looking up details").

OpenStreetMap, Google and the place's own site are asked at the same time. One that fails is named and doesn't hold up the
others. Nothing is stored here: the app shows what was found, and what the owner takes is saved like any edit. `sure` says
whether a value may be ticked beforehand. It may not where sources disagree.

This is only for the app. Applying a plan, an import and a sync write what they are given, and look nothing up.
"""

from __future__ import annotations

import logging
import re
import time
from collections.abc import Callable
from concurrent.futures import Future, ThreadPoolExecutor
from concurrent.futures import TimeoutError as TooSlow
from dataclasses import asdict, dataclass, field
from datetime import date
from urllib.parse import parse_qsl, urlencode, urlsplit

from . import hours
from .fetch import MAX_PAGE, Fetch, FetchError, host
from .gemini import Gemini, ModelError
from .google import Google
from .osm import Osm, Spot, metres
from .reading import FORM, RULES, Page, Read, about_it, believed, next_pages, page, question

log = logging.getLogger("mirador.lookup")

PATIENCE = 45.0  # seconds for everything
AGREE = 150  # metres between two sources that mean the same spot
OWN, OSM, GOOGLE = "its own site", "OpenStreetMap", "Google"
SOCIAL = ("facebook.com", "instagram.com", "tiktok.com", "twitter.com", "x.com", "youtube.com", "linktr.ee", "tripadvisor.com",
          "tripadvisor.co.uk")  # worth a link, but nothing to read
WALL = re.compile(r"(?i)verifying (that )?(you|your browser)|just a moment|enable javascript|captcha|access denied|are you (a )?(human|robot)|unusual traffic")
CLOSED = {"CLOSED_PERMANENTLY": "for good", "CLOSED_TEMPORARILY": "for now"}


@dataclass
class Asked:
    names: list[str]  # its name, and others that it has
    area: str = ""
    at: tuple[float, float] | None = None  # latitude, longitude
    links: list[tuple[str, str | None]] = field(default_factory=list)  # address and kind


@dataclass
class Row:
    kind: str  # site, location, duration, or the name of a fact; summary
    value: str | dict
    source: str  # in a word, for people
    url: str = ""  # where it stands, kept as the fact's source
    quotes: list[str] = field(default_factory=list)  # the words on the page that the model read it from
    byModel: bool = False
    sure: bool = True
    also: list[str] = field(default_factory=list)  # other sources that say the same


# --- how long a visit takes ------------------------------------------------------------------------------------------

AMOUNT = r"(\d+(?:\.\d+)?|half an?|an?|one|two|three|four|five|six|full)"
UNIT = r"(hours?|hrs?|h|minutes?|mins?|days?)"
NUMBERS = {"half a": .5, "half an": .5, "a": 1, "an": 1, "full": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6}


def stay(text: str) -> dict | None:
    """"1.5 to 2 hours" as the record holds it. None where there are several amounts, or only an upper limit."""
    s = re.sub(r"[‐-―−]", "-", " ".join(text.casefold().split())).replace("half-day", "half a day").replace("half day", "half a day")
    if re.search(r"\b(up to|less than|under|within|at most)\b", s):
        return None
    s = re.sub(rf"\b{AMOUNT} (hours?|hrs?) (?:and )?(\d+) (?:minutes?|mins?)\b", lambda m: f"{_amount(m[1]) + int(m[3]) / 60:.4f} hours", s)
    found = list(re.finditer(rf"\b{AMOUNT}(?:[ -]?{UNIT})?(?:\s*(?:-|to|or)\s*{AMOUNT})?[ -]?{UNIT}\b", s))
    if len(found) != 1 or re.search(r"\d", s[:found[0].start()] + s[found[0].end():]):
        return None
    a, first, b, unit = found[0].groups()
    if first and not b:
        return None
    ends = [_in(_amount(a), first or unit, unit), *([_in(_amount(b), unit, unit)] if b else [])]
    if None in ends or ends[0] <= 0 or ends[-1] < ends[0] or ends[-1] > (24 if unit[0] != "d" else 14):
        return None
    out = {"min": ends[0], "unit": "d" if unit[0] == "d" else "h"}
    return {**out, "max": ends[1]} if b and ends[1] > ends[0] else out


def _amount(s: str) -> float:
    return NUMBERS[s] if s in NUMBERS else float(s)


def _in(n: float, unit: str, last: str) -> float | None:
    if (unit[0] == "d") != (last[0] == "d"):
        return None
    n = round(n / 60 if unit[0] == "m" else n, 2)
    return int(n) if n == int(n) else n


# --- the lookup --------------------------------------------------------------------------------------------------------


def _clean(url: str) -> str:
    """Without what only tells the site where a visitor came from."""
    u = urlsplit(url)
    kept = [(k, v) for k, v in parse_qsl(u.query, keep_blank_values=True) if not re.match(r"(?i)utm_|gclid|fbclid|y_source|g_mp", k)]
    return u._replace(query=urlencode(kept)).geturl()


def _social(url: str) -> bool:
    return any(f".{host(url)}".endswith(f".{s}") for s in SOCIAL)


@dataclass
class _Site:
    """What reading a site brought."""

    url: str = ""  # the one that was read; empty if none could be, or none is about the place
    now: str = ""  # and where it leads: an old address often redirects to another one
    reads: list[Read] = field(default_factory=list)
    strange: set[str] = field(default_factory=set)  # those that could be read and don't name the place
    failed: list[tuple[str, str]] = field(default_factory=list)


class Lookup:
    def __init__(self, fetch: Fetch, gemini: Gemini | None = None, google: Google | None = None, today: Callable[[], date] = date.today):
        self.fetch, self.osm, self.gemini, self.google, self.today = fetch, Osm(fetch), gemini, google, today
        self._asking = ThreadPoolExecutor(12, "lookup")
        self._loading = ThreadPoolExecutor(6, "pages")  # its own, because the ones above wait for it

    def stop(self) -> None:
        self._asking.shutdown(wait=False, cancel_futures=True)
        self._loading.shutdown(wait=False, cancel_futures=True)

    def look(self, q: Asked, google: bool = True) -> dict:
        """What was found for a place. Without `google` it isn't asked at all."""
        until, failed = time.monotonic() + PATIENCE, []

        def said(name: str, job: Future | None):
            if job is None:
                return None
            try:
                return job.result(max(0.0, until - time.monotonic()))
            except TooSlow:
                failed.append((name, "it is too slow"))
            except FetchError as e:
                failed.append((name, str(e)))
            except Exception as e:  # noqa: BLE001  an answer in a form that nobody expected; its text may hold anything
                log.warning("%s: %s", name, type(e).__name__)
                failed.append((name, "it gave no answer that can be read"))
            return None

        osm = self._asking.submit(self.osm.find, q.names, q.area, q.at)
        goo = self._asking.submit(self.google.find, q.names, q.area, q.at) if self.google and google else None
        mine = [url for url, kind in q.links if kind == "official"]
        reading = self._asking.submit(self._read, q, mine[:1]) if mine and not _social(mine[0]) else None
        spots = {OSM: said(OSM, osm), GOOGLE: said(GOOGLE, goo)}
        rows: list[Row] = []
        if not q.at:
            a, b = spots[OSM], spots[GOOGLE]
            if a and b and metres(a.at, b.at) <= AGREE:
                rows.append(Row("location", {"lat": round(b.at[0], 6), "lon": round(b.at[1], 6), "precision": "exact", "source": GOOGLE,
                                             **({"address": b.address} if b.address else {})}, GOOGLE, b.url, also=[OSM]))
            else:  # one alone may mean another place of the same name
                spots = {}
        sites = {name: _clean(s.site) for name in (GOOGLE, OSM) if (s := spots.get(name)) and s.site}
        if not mine and (read := list(dict.fromkeys(u for u in sites.values() if not _social(u)))):
            reading = self._asking.submit(self._read, q, read)
        site = said(OWN, reading) or _Site()
        failed += site.failed
        if not mine:
            rows += self._sites(sites, spots, site)
        gone = CLOSED.get(spots[GOOGLE].tags.get("status", "")) if spots.get(GOOGLE) else None
        rows += self._opening(site, spots, bool(gone))
        for r in site.reads:
            if r.kind == "opening":
                continue
            value = stay(r.value) if r.kind == "duration" else r.value
            if value is None:
                log.info("dropped duration: no single length of time")
                continue
            rows.append(Row(r.kind, value, OWN, r.url, r.quotes, byModel=True))
        for name, why in failed:
            log.info("%s: %s", name, why)
        return {"found": [asdict(r) for r in rows], "failed": [{"source": n, "why": w} for n, w in failed], "closed": gone}

    def _sites(self, sites: dict[str, str], spots: dict[str, Spot | None], site: _Site) -> list[Row]:
        by_host: dict[str, Row] = {}
        for name, url in sites.items():
            here = site.now if url == site.url else url
            if known := by_host.get(host(here)):
                known.also.append(name)
            else:
                by_host[host(here)] = Row("site", here, name, spots[name].url, sure=url not in site.strange)
        rows = list(by_host.values())
        # One of the two may be out of date. If only one of them names the place, that one is it.
        if len(rows) > 1:
            for r in rows:
                r.sure = bool(site.url) and r.value == site.now and all(o.value in site.strange for o in rows if o is not r)
        return rows

    def _opening(self, site: _Site, spots: dict[str, Spot | None], gone: bool) -> list[Row]:
        said: list[tuple[Row, hours.Week | None]] = []
        if g := spots.get(GOOGLE):
            week = hours.of_google(lines := g.tags.get("opening_hours", ""))
            if lines and (week is None or any(week)):
                said.append((Row("opening", hours.in_words(week) if week else lines, GOOGLE, g.url), week))
        if (o := spots.get(OSM)) and (text := o.tags.get("opening_hours")):
            said.append((Row("opening", hours.osm_in_words(text), OSM, o.url), hours.of_osm(text, self.today())))
        for r in site.reads:
            if r.kind == "opening":
                said.append((Row("opening", r.value, OWN, r.url, r.quotes, byModel=True), hours.of_words(r.value)))
        rows: list[tuple[Row, hours.Week | None]] = []
        for row, week in said:  # the model's comes last, so the text of another source stands for both, and needs no warning
            if week and (same := next((r for r, w in rows if w == week), None)):
                same.also.append(row.source)
            else:
                rows.append((row, week))
        for row, _ in rows:
            # OpenStreetMap's times are often out of date, so alone they aren't enough.
            row.sure = len(rows) == 1 and not gone and (row.source != OSM or bool(row.also))
        return [r for r, _ in rows]

    def _read(self, q: Asked, urls: list[str]) -> _Site:
        """The first of these sites that is about the place, and what the model finds in it."""
        out, pages, name = _Site(), [], q.names[0]
        for url in urls:
            try:
                got = self._page(url)
            except FetchError as e:
                out.failed.append((OWN, str(e)))
                continue
            more = [p for p in self._loading.map(self._perhaps, next_pages(got)) if p]
            for n in q.names:
                if pages := about_it(n, [got, *more]):
                    name, out.url, out.now = n, url, got.url
                    break
            if pages:
                break
            out.strange.add(url)
            out.failed.append((OWN, f"{host(url)} doesn't name this place"))
        if not pages:
            return out
        out.failed = []
        if not self.gemini:
            return out
        try:
            answer = self.gemini.ask(RULES, question(name, q.area, pages, self.today()), FORM)
        except ModelError as e:
            out.failed.append((OWN, str(e)))
            return out
        out.reads, dropped = believed(answer, pages, self.today())
        for kind, _, why in dropped:
            log.info("dropped %s: %s", kind, why)
        return out

    def _page(self, url: str) -> Page:
        got = self.fetch(url, MAX_PAGE, seconds=8)
        if "html" not in got.type:
            raise FetchError(f"{host(url)} sends something else than a page")
        found = page(got)
        if len(found.text) < 1500 and WALL.search(f"{found.title} {found.text}"):
            raise FetchError(f"{host(url)} doesn't let programs read it")
        return found

    def _perhaps(self, url: str) -> Page | None:
        try:
            return self._page(url)
        except FetchError:
            return None
