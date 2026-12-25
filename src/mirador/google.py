"""What Google knows about one place: one Text Search for each lookup, and nothing else.

Opening times and the site are what makes it an "Enterprise" question: 1,000 a month are free, and each one after that
costs money. So `Calls` counts every question before it is asked. The key travels in a header, and never appears in an
error or a log.
"""

from __future__ import annotations

import json
import os
import re
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from datetime import datetime
from pathlib import Path
from typing import Protocol
from zoneinfo import ZoneInfo

import httpx

from .fetch import FetchError
from .osm import CLOSE, SOFT, Spot, metres, same_name
from .reading import words

LARGE = 600  # metres: a park or a castle is large, and its pin may be at another gate
BRANCHES = {"store", "food", "restaurant", "cafe", "bar", "lodging"}  # the next one of the same name isn't far
ADDRESS = "https://places.googleapis.com/v1/places:searchText"
FIELDS = ("displayName", "formattedAddress", "location", "viewport", "websiteUri", "regularOpeningHours.weekdayDescriptions",
          "businessStatus", "googleMapsUri", "types")


# The free calls are divided, so that nobody has to know what the others used: the server has 900, `mirador serve` on the
# owner's computer 40 (cli.py), and experiments 50 (experiments/lookup/run.py).
MOST = 900
KEPT, FRESH = 500, 86400  # answers that are remembered, and for how many seconds


class Count(Protocol):
    def take(self) -> None:
        """Counts one call that is about to be made; raises FetchError if there may be none."""


class Calls:
    """The calls of each month, in a file. Not in the database, because restoring an older copy would set them back."""

    def __init__(self, path: Path, most: int = MOST, clock: Callable[[], float] = time.time):
        self.path, self.most, self.clock, self._lock = path, most, clock, threading.Lock()

    def _month(self) -> str:
        """Google's months begin at midnight in California."""
        return datetime.fromtimestamp(self.clock(), ZoneInfo("America/Los_Angeles")).strftime("%Y-%m")

    def _read(self) -> dict[str, int]:
        try:
            said = json.loads(self.path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}
        if not isinstance(said, dict) or not all(type(n) is int and n >= 0 for n in said.values()):
            raise ValueError("not a count")
        return said

    def used(self) -> int | None:
        """This month's calls; None if the count can't be read."""
        try:
            return self._read().get(self._month(), 0)
        except (OSError, ValueError):
            return None

    def take(self) -> None:
        with self._lock:
            month = self._month()
            try:
                said = self._read()
                if said.get(month, 0) >= self.most:
                    raise FetchError("this month's calls to Google are used up")
                new = self.path.with_suffix(".new")
                with new.open("w", encoding="utf-8") as f:
                    json.dump({**said, month: said.get(month, 0) + 1}, f)
                    f.flush()
                    os.fsync(f.fileno())
                new.replace(self.path)
            except (OSError, ValueError) as e:  # never from zero: nobody would know how many there were
                raise FetchError("the calls to Google can't be counted, so it isn't asked") from e


class Google:
    def __init__(self, key: str, calls: Count, transport: httpx.BaseTransport | None = None):
        self._key, self.calls = key, calls
        self._said: OrderedDict[tuple, tuple[float, list[dict]]] = OrderedDict()
        self.client = httpx.Client(transport=transport, timeout=httpx.Timeout(10, connect=5), trust_env=False)

    def __repr__(self) -> str:
        return "<Google>"

    def ask(self, name: str, area: str, at: tuple[float, float] | None) -> list[dict]:
        body: dict = {"textQuery": f"{name}, {area}" if area and not at else name, "languageCode": "en", "pageSize": 5}
        if at:
            body["locationBias"] = {"circle": {"center": {"latitude": at[0], "longitude": at[1]}, "radius": 500}}
        self.calls.take()
        try:
            r = self.client.post(ADDRESS, json=body, headers={
                "X-Goog-Api-Key": self._key, "X-Goog-FieldMask": ",".join(f"places.{f}" for f in FIELDS)})
        except httpx.HTTPError as e:
            raise FetchError("Google doesn't answer") from e
        if not r.is_success:
            raise FetchError(f"Google doesn't answer now ({r.status_code})", busy=r.status_code == 429)
        try:
            return r.json().get("places", [])
        except (ValueError, AttributeError) as e:
            raise FetchError("Google gives no answer that can be read") from e

    def find(self, names: list[str], area: str, at: tuple[float, float] | None) -> Spot | None:
        key = (names[0], area, at and (round(at[0], 4), round(at[1], 4)))
        when, found = self._said.get(key, (0.0, []))
        if not when or time.monotonic() - when > FRESH:
            when, found = time.monotonic(), self.ask(names[0], area, at)
            self._said[key] = (when, found)
            while len(self._said) > KEPT:
                self._said.popitem(last=False)
        return choose(found, names, area, at)


def choose(found: list[dict], names: list[str], area: str, at: tuple[float, float] | None) -> Spot | None:
    """The place itself, or nothing: its name, and right there. Without a position, only if a single one has the name."""
    fits: list[tuple[bool, Spot]] = []  # with whether its name says more than mine
    for x in found:
        where, its = x.get("location") or {}, (x.get("displayName") or {}).get("text", "")
        if "latitude" not in where or not same_name(names, [its], area):
            continue
        here = (where["latitude"], where["longitude"])
        exact = any(words(n) == words(its) for n in names)
        if at and metres(at, here) > (LARGE if exact and not BRANCHES & set(x.get("types", [])) else CLOSE):
            continue
        tags = {"status": x.get("businessStatus", ""), "types": ";".join(x.get("types", []))}
        if days := (x.get("regularOpeningHours") or {}).get("weekdayDescriptions"):
            tags["opening_hours"] = "; ".join(" ".join(d.split()) for d in days)
        more = not any(words(its) - words(n) <= SOFT | words(area) for n in names)
        fits.append((more, Spot([its], here, {k: v for k, v in tags.items() if v}, x.get("formattedAddress", ""),
                         x.get("websiteUri"), re.sub(r"&g_mp=[^&]*", "", x.get("googleMapsUri", "")))))
    if not at and any(metres(fits[0][1].at, f.at) > CLOSE for _, f in fits[1:]):
        return None
    # "Tin Museum Venue Hire" may be nearer to my pin than the museum. "National Trust" or the town in a name says nothing.
    return min(fits, key=lambda f: (f[0], metres(at, f[1].at) if at else 0))[1] if fits else None
