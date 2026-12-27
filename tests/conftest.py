"""Shared fixtures. All data here is invented (docs/data-model.md's examples)."""

import pytest

from mirador import db, heights
from mirador.apply import apply


@pytest.fixture(autouse=True)
def no_real_heights(monkeypatch):
    """No test asks the real service: this address refuses at once, and routes then keep the heights of their files."""
    monkeypatch.setattr(heights, "TILES", "http://127.0.0.1:9/{z}/{x}/{y}")


@pytest.fixture
def conn(tmp_path):
    c = db.connect(tmp_path / "mirador.db")
    yield c
    c.close()


IDS = {
    "country": "catcountry00000",
    "group": "catgroup0000000",
    "castles": "catcastles00000",
    "norland": "norland00000000",
    "capital": "capital00000000",
    "lakes": "lakes0000000000",
    "castle": "harbourcastle00",
    "museum": "tinmuseum000000",
}


@pytest.fixture
def norland(conn):
    """A country with a group, a region, and two places."""
    i = IDS
    apply(conn, [
        {"op": "create", "collection": "categories", "id": i["country"],
         "fields": {"name": "Country", "group": "Areas", "builtIn": "country"}},
        {"op": "create", "collection": "categories", "id": i["group"],
         "fields": {"name": "Group", "group": "Areas", "builtIn": "group"}},
        {"op": "create", "collection": "categories", "id": i["castles"],
         "fields": {"name": "Castles & palaces", "group": "Sights"}},
        {"op": "create", "collection": "places", "id": i["norland"],
         "fields": {"name": "Norland", "categoryIds": [i["country"]], "countryCode": "XX"}},
        {"op": "create", "collection": "places", "id": i["capital"],
         "fields": {"name": "Capital & Nearby", "parentId": i["norland"], "categoryIds": [i["group"]]}},
        {"op": "create", "collection": "places", "id": i["lakes"],
         "fields": {"name": "Lower Lakes", "parentId": i["norland"], "note": "Best by car."}},
        {"op": "create", "collection": "places", "id": i["castle"],
         "fields": {"name": "Harbour Castle", "parentId": i["capital"], "categoryIds": [i["castles"]],
                    "summary": "Sea fort of 1540 with a walled garden.", "rating": 5}},
        {"op": "create", "collection": "places", "id": i["museum"],
         "fields": {"name": "The Tin Museum", "parentId": i["capital"]}},
    ], author="import", message="Norland")
    return i
