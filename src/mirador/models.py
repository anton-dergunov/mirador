"""The record types: the one definition of what Mirador stores (docs/data-model.md).

The TypeScript types of the app are generated from these (scripts/gen-types). Every write is checked
against them in apply(), because the database keeps each record as JSON and checks nothing itself.
"""

from __future__ import annotations

import calendar
import re
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = 1

ID_PATTERN = r"^[a-z0-9]{15}$"
Id = Annotated[str, Field(pattern=ID_PATTERN)]
SEASONS = {21, 22, 23, 24}  # EDTF: spring, summer, autumn, winter


def edtf(v: str) -> str:
    """The small part of EDTF that Mirador uses: 2015 | 2015~ | 2015-07 | 2015-22 (a season) | 2015-07-14,
    each optionally followed by ~, and an optional /end."""
    parts = v.split("/")
    if len(parts) > 2:
        raise ValueError("a date has at most a start and an end")
    for p in parts:
        m = re.fullmatch(r"(\d{4})(?:-(\d\d)(?:-(\d\d))?)?~?", p)
        if not m:
            raise ValueError(f"not a date: {p}")
        y, mo, d = (int(x) if x else None for x in m.groups())
        if mo is not None and not (1 <= mo <= 12 or (mo in SEASONS and d is None)):
            raise ValueError(f"no such month: {p}")
        if d is not None and not 1 <= d <= calendar.monthrange(y, mo)[1]:
            raise ValueError(f"no such day: {p}")
    return v


Date = Annotated[str, AfterValidator(edtf)]
Time = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class M(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Record(M):
    """What every record has. The server sets these fields; a change can't."""

    id: Id
    createdAt: str | None = None
    editedAt: str | None = None
    editedBy: str | None = None
    deleted: bool = False
    revision: int = 0


SERVER_FIELDS = frozenset({"id", "createdAt", "editedAt", "editedBy", "deleted", "revision"})


class Location(M):
    label: str | None = None
    address: str | None = None
    lat: float | None = Field(None, ge=-90, le=90)
    lon: float | None = Field(None, ge=-180, le=180)
    precision: Literal["exact", "approximate"] | None = None
    source: str | None = None

    @model_validator(mode="after")
    def lat_with_lon(self):
        if (self.lat is None) != (self.lon is None):
            raise ValueError("lat and lon go together")
        return self


BORDER_POINTS = 2000


class Border(M):
    """The outline of a town or a region, as GeoJSON has it: polygons, each with its outer ring first and then its
    holes, and a point is longitude and latitude."""

    polygons: list[list[list[list[float]]]]
    source: str | None = None

    @model_validator(mode="after")
    def rings_of_points(self):
        rings = [r for p in self.polygons for r in p]
        if not self.polygons or not all(self.polygons):
            raise ValueError("a border has at least one ring")
        if any(len(at) != 2 or not (abs(at[0]) <= 180 and abs(at[1]) <= 90) for r in rings for at in r):
            raise ValueError("a point is a longitude and a latitude")
        if any(len(r) < 4 or r[0] != r[-1] for r in rings):
            raise ValueError("a ring has at least four points and ends where it starts")
        if (n := sum(map(len, rings))) > BORDER_POINTS:
            raise ValueError(f"{n} points are too many: at most {BORDER_POINTS}, because every device holds them")
        return self


class Season(M):
    months: list[Annotated[int, Field(ge=1, le=12)]] = []
    text: str | None = None


class Duration(M):
    min: float = Field(ge=0)
    max: float | None = Field(None, ge=0)
    unit: Literal["h", "d"]
    byModel: bool | None = None  # as for a fact

    @model_validator(mode="after")
    def max_after_min(self):
        if self.max is not None and self.max < self.min:
            raise ValueError("max is less than min")
        return self


class Fact(M):
    text: str
    source: str | None = None
    checkedAt: Date | None = None
    byModel: bool | None = None  # a model read it on a page, and nobody has edited or confirmed it since


class Place(Record):
    name: str = Field(min_length=1)
    otherNames: list[str] = []
    parentId: Id | None = None
    alsoIn: list[Id] = []
    categoryIds: list[Id] = []
    state: Literal["proposed", "rejected"] | None = None
    stateReason: str | None = None
    summary: str | None = None
    note: str | None = None
    rating: Literal[1, 2, 3, 4, 5] | None = None
    locations: list[Location] = []
    border: Border | None = None  # of an area; a country's comes with the app
    season: Season | None = None
    duration: Duration | None = None
    distanceKm: float | None = Field(None, ge=0)
    ascentM: float | None = Field(None, ge=0)
    facts: dict[str, Fact] = {}
    countryCode: Annotated[str, Field(pattern="^[A-Z]{2}$")] | None = None
    noPicture: bool | None = None  # the owner decided that it has none, so it isn't asked for again
    position: float = 0
    alsoPositions: dict[Id, float] = {}  # its position in each area of alsoIn


class Category(Record):
    name: str = Field(min_length=1)
    otherNames: list[str] = []  # former names, and those of categories merged into it: rules and agents still find it
    group: str = Field(min_length=1)
    icon: str | None = None
    builtIn: Literal["country", "region", "city", "group"] | None = None
    position: float = 0


class PlaceOrTrip(Record):
    """Belongs to a place or a trip, exactly one."""

    placeId: Id | None = None
    tripId: Id | None = None
    position: float = 0

    @model_validator(mode="after")
    def one_owner(self):
        if bool(self.placeId) == bool(self.tripId):
            raise ValueError("belongs to a place or a trip, exactly one")
        return self


class Link(PlaceOrTrip):
    url: str = Field(pattern="^https?://")
    title: str | None = None
    kind: Literal["official", "programme", "article", "video", "social", "map", "booking", "other"] | None = None
    note: str | None = None
    categoryId: Id | None = None


class Page(PlaceOrTrip):
    title: str = Field(min_length=1)
    body: str = ""


class PlaceVisitOrTrip(Record):
    """Belongs to a place, a visit or a trip, exactly one."""

    placeId: Id | None = None
    visitId: Id | None = None
    tripId: Id | None = None
    position: float = 0

    @model_validator(mode="after")
    def one_owner(self):
        if sum(bool(x) for x in (self.placeId, self.visitId, self.tripId)) != 1:
            raise ValueError("belongs to a place, a visit or a trip, exactly one")
        return self


FileRef = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$", description="the file's SHA-256 checksum")]


class Picture(PlaceVisitOrTrip):
    file: FileRef
    caption: str | None = None
    source: str | None = None
    credit: str | None = None
    keepSmall: bool | None = None  # a small one that the owner looked at again and kept


class RoutePart(M):
    """One line of a route file: a stage, or a detour, which doesn't count in the length."""

    file: FileRef
    line: int = Field(0, ge=0)  # which one, in a file that holds several
    name: str | None = None
    distanceKm: float | None = Field(None, ge=0)
    ascentM: float | None = Field(None, ge=0)
    detour: bool | None = None


class Route(PlaceVisitOrTrip):
    """One variant of a walk or trail: a way to do it, with its stages in order (D97)."""

    name: str | None = None
    note: str | None = None
    source: str | None = None
    parts: list[RoutePart] = Field(min_length=1)


class Visit(Record):
    placeId: Id
    tripId: Id | None = None
    date: Date | None = None
    note: str | None = None


class Trip(Record):
    name: str = Field(min_length=1)
    date: Date | None = None
    areaIds: list[Id] = []
    note: str | None = None
    outcome: Literal["done", "dropped"] | None = None


class Arrival(M):
    """How one gets to a stop."""

    by: Literal["plane", "train", "bus", "car", "boat", "bicycle", "foot", "other"] | None = None
    text: str | None = None

    @model_validator(mode="after")
    def says_something(self):
        if not (self.by or self.text):
            raise ValueError("it needs a way to travel or a word about it")
        return self


class TripItem(Record):
    """One line of a trip. A stop is a town and its nights, and holds what is seen from there. A day counts from the
    start of its stop or, outside one, of the trip. A todo is a line of the checklist (D111 to D114)."""

    tripId: Id
    parentId: Id | None = None
    kind: Literal["option", "stop", "day", "heading", "item", "todo"]
    placeId: Id | None = None
    text: str | None = None
    note: str | None = None
    day: int | None = Field(None, ge=1)
    days: int | None = Field(None, ge=2)  # how many days it stands for, when more than one
    dayEnd: int | None = Field(None, ge=1)  # until 2026-12-27, now `days`: only so that the history can be undone
    nights: int | None = Field(None, ge=0)  # of a stop
    date: Date | None = None  # of a stop, when it is fixed; otherwise it follows from the nights before it
    arrival: Arrival | None = None  # at a stop
    skipped: bool = False  # a stop that was planned and not made
    time: Time | None = None
    timeEnd: Time | None = None
    ifTime: bool = False
    done: bool = False
    position: float = 0

    @model_validator(mode="after")
    def says_something(self):
        if not (self.placeId or self.text or self.day):
            raise ValueError("a trip item needs a place, a text or a day")
        if self.done and self.placeId:
            raise ValueError("a place is ticked by its visit, not by done")
        if self.days is not None and self.day is None:
            raise ValueError("days needs the day it starts with")
        if self.kind != "stop" and (self.nights is not None or self.date or self.arrival or self.skipped):
            raise ValueError("nights, date, arrival and skipped belong to a stop")
        return self


AnyValue = Annotated[Any, Field(json_schema_extra={"tsType": "unknown"})]


class ConflictSide(M):
    """One version: its value, who made it, and when (the device's own time, if it was offline)."""

    value: AnyValue = None
    by: str | None = None
    at: str | None = None
    changeId: str | None = None


class Conflict(Record):
    """A question left by sync. `present` is what the record holds now, `other` the version that could be kept
    instead. `field` is a field's name, or facts.NAME. For kind `delete` the values say whether the record is
    deleted. Answering is an ordinary change that writes the chosen value and deletes this record."""

    collection: str
    recordId: Id
    field: str = Field(min_length=1)
    kind: Literal["field", "delete"] = "field"
    present: ConflictSide
    other: ConflictSide


def setting_id(key: str) -> str:
    """A setting's id follows from its key, so that two devices creating the same one offline make one record."""
    return key.lower().ljust(15, "0")


class Setting(Record):
    """One setting shared by all devices."""

    key: str = Field(pattern=r"^[A-Za-z][A-Za-z0-9]{0,14}$")
    value: AnyValue = None

    @model_validator(mode="after")
    def id_from_key(self):
        if self.id != setting_id(self.key):
            raise ValueError(f"the setting {self.key!r} has the id {setting_id(self.key)}")
        return self


TYPES: dict[str, type[Record]] = {
    "categories": Category,
    "places": Place,
    "links": Link,
    "pages": Page,
    "pictures": Picture,
    "routes": Route,
    "visits": Visit,
    "trips": Trip,
    "tripItems": TripItem,
    "conflicts": Conflict,
    "settings": Setting,
}

# Fields that name other records: field -> the collection it points into.
REFERENCES: dict[str, dict[str, str]] = {
    "places": {"parentId": "places", "alsoIn": "places", "categoryIds": "categories"},
    "links": {"placeId": "places", "tripId": "trips", "categoryId": "categories"},
    "pages": {"placeId": "places", "tripId": "trips"},
    "pictures": {"placeId": "places", "visitId": "visits", "tripId": "trips"},
    "routes": {"placeId": "places", "visitId": "visits", "tripId": "trips"},
    "visits": {"placeId": "places", "tripId": "trips"},
    "trips": {"areaIds": "places"},
    "tripItems": {"tripId": "trips", "parentId": "tripItems", "placeId": "places"},
}

# The fields that say what a record belongs to. Working on a record whose owner is deleted brings the owner back.
OWNERS: dict[str, tuple[str, ...]] = {
    "places": ("parentId",),
    "links": ("placeId", "tripId"),
    "pages": ("placeId", "tripId"),
    "pictures": ("placeId", "visitId", "tripId"),
    "routes": ("placeId", "visitId", "tripId"),
    "visits": ("placeId",),
    "tripItems": ("tripId", "parentId"),
}

# Where something stands in a list. The order is never worth a question, never brings back a deleted record, and never
# counts as work on a record.
ORDER = frozenset({"position", "alsoPositions"})

# Lists of ids or names, where additions and removals from two devices are combined.
COMBINED: dict[str, frozenset[str]] = {
    "categories": frozenset({"otherNames"}),
    "places": frozenset({"otherNames", "alsoIn", "categoryIds"}),
    "trips": frozenset({"areaIds"}),
}
