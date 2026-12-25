"""What OpenStreetMap and Wikidata say about one place: Nominatim finds it, with its extra tags.

Nominatim allows one question a second from an app like this, and none while somebody types: that is Photon's part.
"""

from __future__ import annotations

import json
import re
import threading
import time
from dataclasses import dataclass, field
from math import asin, cos, radians, sin, sqrt

from .fetch import MAX_PAGE, Fetch, FetchError
from .reading import KINDS, words

NOMINATIM = "https://nominatim.openstreetmap.org/search"
WIKIDATA = "https://www.wikidata.org/w/api.php"
CLOSE = 200  # metres
GAP = 1.1  # seconds between two questions to Nominatim
# They carry the name of what they belong to.
NOT_IT = {"station", "halt", "stop", "bus_stop", "tram_stop", "platform", "subway_entrance", "parking", "bicycle_parking",
          "information", "guidepost", "vending_machine", "toilets", "atm", "crossing", "ticket", "residential", "service"}


def metres(a: tuple[float, float], b: tuple[float, float]) -> float:
    h = sin(radians(b[0] - a[0]) / 2) ** 2 + cos(radians(a[0])) * cos(radians(b[0])) * sin(radians(b[1] - a[1]) / 2) ** 2
    return 12_742_000 * asin(sqrt(h))


# The words that say what kind of place it is, without those that make another place of it: "Mill Wood Cafe" isn't the wood.
SOFT = KINDS - words("cafe coffee restaurant bar farm")


def same_name(mine: list[str], its: list[str], area: str = "") -> bool:
    """All words of one of my names are in one of its. The other way round only the area may be missing: "Mill Wood" is
    the wood, and not the "Mill Wood Cafe". A name of several words may also lack one that says what kind of place it is."""
    around = words(area)
    for a in map(words, mine):
        for b in map(words, its):
            if a and b and (a <= b or (b < a and (a - b <= around or len(b) > 2 and a - b <= around | SOFT))):
                return True
    return False


@dataclass
class Spot:
    """A place as a source knows it."""

    names: list[str]
    at: tuple[float, float]  # latitude, longitude
    tags: dict[str, str] = field(default_factory=dict)
    address: str = ""
    site: str | None = None
    url: str = ""  # its page at the source, for people


class Osm:
    def __init__(self, fetch: Fetch):
        self.fetch, self._turn, self._next = fetch, threading.Lock(), 0.0

    def _ask(self, **q) -> list[dict]:
        with self._turn:
            time.sleep(max(0.0, self._next - time.monotonic()))
            try:
                got = self.fetch(NOMINATIM, MAX_PAGE, seconds=8, params={
                    "format": "jsonv2", "extratags": 1, "namedetails": 1, "accept-language": "en", "limit": 8, **q})
            finally:
                self._next = time.monotonic() + GAP
        try:
            return json.loads(got.data)
        except ValueError as e:
            raise FetchError("OpenStreetMap gives no answer that can be read") from e

    def find(self, names: list[str], area: str, at: tuple[float, float] | None) -> Spot | None:
        """The place itself, or nothing. With a position, a thing of this name right there; without one, the only thing of
        this name in the area."""
        if at:
            box = f"{at[1] - .01},{at[0] - .006},{at[1] + .01},{at[0] + .006}"
            found = self._ask(q=names[0], viewbox=box, bounded=1)
        else:
            found = self._ask(q=f"{names[0]}, {area}" if area else names[0])
        fits = []
        for x in found:
            if x.get("type") in NOT_IT or x.get("category") in ("highway", "railway") and x.get("type") != "pedestrian":
                continue
            its = [v for k, v in (x.get("namedetails") or {}).items() if re.match(r"(name|alt_name|official_name|old_name|short_name|operator)(:|$)", k)]
            here, box = (float(x["lat"]), float(x["lon"])), [float(v) for v in x["boundingbox"]]
            if not same_name(names, its or [x.get("name", "")], area):
                continue
            # A garden or a park is large: my position may be anywhere in it.
            if at and metres(at, here) > CLOSE and not (box[0] <= at[0] <= box[1] and box[2] <= at[1] <= box[3]):
                continue
            page = f"https://www.openstreetmap.org/{x['osm_type']}/{x['osm_id']}" if x.get("osm_type") and x.get("osm_id") else ""
            fits.append(Spot(its, here, x.get("extratags") or {}, x.get("display_name", ""), url=page))
        if not at and any(metres(fits[0].at, f.at) > CLOSE for f in fits[1:]):
            return None  # there are several, and nothing says which
        # A building and what is in it are often two entries.
        spot = max(fits, key=lambda f: len(f.tags), default=None)
        if spot:
            spot.site = next((u for k in ("website", "contact:website", "url") if (u := spot.tags.get(k, "")).startswith("http")), None)
            spot.site = spot.site or self._wikidata(spot.tags.get("wikidata"))
        return spot

    def _wikidata(self, id: str | None) -> str | None:
        if not id or not re.fullmatch(r"Q\d+", id):
            return None
        try:
            said = self.fetch.json(WIKIDATA, {"action": "wbgetclaims", "entity": id, "property": "P856"})
        except FetchError:
            return None
        claims = [c for c in said.get("claims", {}).get("P856", []) if c.get("rank") != "deprecated" and "P582" not in c.get("qualifiers", {})]
        claims.sort(key=lambda c: c.get("rank") != "preferred")
        return next((c["mainsnak"]["datavalue"]["value"] for c in claims if c["mainsnak"].get("datavalue")), None)
