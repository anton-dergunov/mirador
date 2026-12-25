"""What Google knows about one place: one Text Search for each lookup, and nothing else.

Opening times and the site are what makes it an "Enterprise" question: 1,000 a month are free. The key travels in a header,
and never appears in an error or a log.
"""

from __future__ import annotations

import httpx

from .fetch import FetchError
from .osm import CLOSE, Spot, metres, same_name
from .reading import words

LARGE = 600  # metres: a park or a castle is large, and its pin may be at another gate
BRANCHES = {"store", "food", "restaurant", "cafe", "bar", "lodging"}  # the next one of the same name isn't far
ADDRESS = "https://places.googleapis.com/v1/places:searchText"
FIELDS = ("displayName", "formattedAddress", "location", "viewport", "websiteUri", "regularOpeningHours.weekdayDescriptions",
          "businessStatus", "googleMapsUri", "types")


class Google:
    def __init__(self, key: str, transport: httpx.BaseTransport | None = None):
        self._key = key
        self.client = httpx.Client(transport=transport, timeout=httpx.Timeout(10, connect=5), trust_env=False)

    def __repr__(self) -> str:
        return "<Google>"

    def ask(self, name: str, area: str, at: tuple[float, float] | None) -> list[dict]:
        body: dict = {"textQuery": f"{name}, {area}" if area and not at else name, "languageCode": "en", "pageSize": 5}
        if at:
            body["locationBias"] = {"circle": {"center": {"latitude": at[0], "longitude": at[1]}, "radius": 500}}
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
        return choose(self.ask(names[0], area, at), names, area, at)


def choose(found: list[dict], names: list[str], area: str, at: tuple[float, float] | None) -> Spot | None:
    """The place itself, or nothing: its name, and right there. Without a position, only if a single one has the name."""
    fits = []
    for x in found:
        where, its = x.get("location") or {}, (x.get("displayName") or {}).get("text", "")
        if "latitude" not in where or not same_name(names, [its], area):
            continue
        here = (where["latitude"], where["longitude"])
        exact = any(words(n) == words(its) for n in names) and not BRANCHES & set(x.get("types", []))
        if at and metres(at, here) > (LARGE if exact else CLOSE):
            continue
        tags = {"status": x.get("businessStatus", ""), "map": x.get("googleMapsUri", ""), "types": ";".join(x.get("types", []))}
        if days := (x.get("regularOpeningHours") or {}).get("weekdayDescriptions"):
            tags["opening_hours"] = "; ".join(" ".join(d.split()) for d in days)
        fits.append(Spot([its], here, {k: v for k, v in tags.items() if v}, x.get("formattedAddress", ""), x.get("websiteUri")))
    if not at and any(metres(fits[0].at, f.at) > CLOSE for f in fits[1:]):
        return None
    return min(fits, key=lambda f: metres(at, f.at)) if fits and at else fits[0] if fits else None
