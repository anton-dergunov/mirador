"""Looking up details. Every source is played, and every place invented."""

import json
import logging
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient
from test_api import app, paired  # noqa: F401

from mirador import lookup as looking
from mirador import osm
from mirador.api import create_app
from mirador.config import Settings
from mirador.fetch import Fetch
from mirador.gemini import Gemini
from mirador.google import Calls, Google
from mirador.lookup import Asked, Lookup, stay
from mirador.models import setting_id

HERE, KEY = (60.1, 5.2), "a-secret-key-that-nobody-may-see"
SITE = "https://tinmuseum.example/"
HOME = """<title>Tin Museum</title><h1>The Tin Museum</h1><p>Mine carts and a smelting house to walk through.</p>
<a href="/visit">Plan your visit</a><a href="/news">News</a>"""
VISIT = """<title>Visit | Tin Museum</title><p>Open Tuesday to Sunday, 10am to 5pm.</p><p>Adults: £12.00</p><p>Allow 1.5 to 2 hours.</p>
<p>Norland station is a 10 minute walk away.</p><p>By car, take the A12 and use our car park.</p>"""


def north(metres: float) -> float:
    return HERE[0] + metres / 111_195


class World:
    """The internet as these tests know it. `asked` holds the hosts that were asked, in order."""

    def __init__(self, tmp_path):
        self.asked: list[str] = []
        self.pages = {SITE: HOME, f"{SITE}visit": VISIT}
        self.osm: list[dict] = [self.in_osm()]
        self.google: list[dict] = [self.in_google()]
        self.says = [
            {"kind": "summary", "page": 1, "quotes": ["Mine carts and a smelting house to walk through."], "value": "A museum with mine carts and a smelting house"},
            {"kind": "opening", "page": 2, "quotes": ["Open Tuesday to Sunday, 10am to 5pm."], "value": "Tuesday to Sunday, 10am to 5pm"},
            {"kind": "price", "page": 2, "quotes": ["Adults: £12.00"], "value": "£12 for adults"},
            {"kind": "duration", "page": 2, "quotes": ["Allow 1.5 to 2 hours."], "value": "1.5 to 2 hours"},
            {"kind": "transport", "page": 2, "quotes": ["Norland station is a 10 minute walk away."], "value": "Norland station, a 10 minute walk"}]
        self.down: set[str] = set()
        net = httpx.MockTransport(self.answer)
        self.calls = Calls(tmp_path / "calls.json")
        self.lookup = Lookup(Fetch(net), Gemini(KEY, transport=net), Google(KEY, self.calls, net), today=lambda: date(2026, 12, 25))

    @staticmethod
    def in_osm(name="Tin Museum", metres=0, **tags) -> dict:
        lat, lon = north(metres), HERE[1]
        return {"osm_type": "way", "osm_id": 7, "category": "tourism", "type": "museum", "name": name, "namedetails": {"name": name}, "lat": str(lat), "lon": str(lon),
                "boundingbox": [str(lat - 1e-4), str(lat + 1e-4), str(lon - 1e-4), str(lon + 1e-4)], "display_name": f"{name}, Norland",
                "extratags": {"website": SITE, "opening_hours": "Tu-Su 10:00-17:00", **{k: v for k, v in tags.items() if v}}}

    @staticmethod
    def in_google(name="Tin Museum", metres=0, hours="10:00 AM – 5:00 PM", **more) -> dict:
        days = ["Monday: Closed", *(f"{d}: {hours}" for d in ("Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"))]
        return {"displayName": {"text": name}, "location": {"latitude": north(metres), "longitude": HERE[1]}, "formattedAddress": "1 Quay Road, Norland",
                "websiteUri": f"{SITE}?utm_source=google", "googleMapsUri": "https://maps.google.com/?cid=7", "businessStatus": "OPERATIONAL",
                "regularOpeningHours": {"weekdayDescriptions": days}, **more}

    def answer(self, request: httpx.Request) -> httpx.Response:
        assert KEY not in str(request.url)
        name = request.url.host
        self.asked.append(name)
        if name in self.down:
            return httpx.Response(403, text=f"refused {KEY}")
        if name == "nominatim.openstreetmap.org":
            return httpx.Response(200, json=self.osm)
        if name == "places.googleapis.com":
            return httpx.Response(200, json={"places": self.google})
        if name == "generativelanguage.googleapis.com":
            self.question = json.loads(request.content)["contents"][0]["parts"][0]["text"]
            return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": json.dumps(self.says)}]}}]})
        found = self.pages.get(str(request.url))
        if found and found.startswith("https://"):
            return httpx.Response(301, headers={"location": found})
        return httpx.Response(200, html=found) if found else httpx.Response(404)

    def look(self, at=HERE, links=(), google=True, **more) -> dict:
        self.said = self.lookup.look(Asked(["The Tin Museum"], "Norland", at, list(links), **more), google)
        assert KEY not in json.dumps(self.said)
        return self.said

    def rows(self, kind: str) -> list[dict]:
        return [r for r in self.said["found"] if r["kind"] == kind]


@pytest.fixture
def world(tmp_path, monkeypatch):
    monkeypatch.setattr(osm, "GAP", 0)  # nobody real is asked
    w = World(tmp_path)
    yield w
    w.lookup.stop()


def test_all_sources_together(world):
    said = world.look()
    assert said["failed"] == [] and said["closed"] is None and not world.rows("location")
    [site] = world.rows("site")
    assert site["value"] == SITE and site["sure"] and site["also"] == ["OpenStreetMap"]  # without what Google added to it
    [opening] = world.rows("opening")
    assert opening["value"] == "Mon closed, Tue to Sun 10:00 to 17:00" and opening["sure"] and not opening["byModel"]
    assert opening["source"] == "Google" and opening["also"] == ["OpenStreetMap", "its own site"] and opening["url"].startswith("https://maps.google.com/")
    [price] = world.rows("price")
    assert price["value"] == "£12 for adults" and price["byModel"] and price["url"] == f"{SITE}visit" and price["quotes"] == ["Adults: £12.00"]
    assert world.rows("duration")[0]["value"] == {"min": 1.5, "max": 2, "unit": "h"}
    assert world.rows("transport") and world.rows("summary")
    assert "car park" in world.question  # it was on the page, and nothing of it is in the answer
    assert "car" not in json.dumps([r["value"] for r in said["found"]]).replace("carts", "").split()


def test_what_the_page_does_not_say_is_dropped(world, caplog):
    caplog.set_level(logging.INFO)
    world.says = [
        {"kind": "price", "page": 2, "quotes": ["Adults: £12.00"], "value": "£14"},
        {"kind": "booking", "page": 2, "quotes": ["Booking is required to visit."], "value": "Booking is required"},
        {"kind": "transport", "page": 2, "quotes": ["By car, take the A12 and use our car park."], "value": "By car on the A12"},
        {"kind": "duration", "page": 2, "quotes": ["Norland station is a 10 minute walk away."], "value": "Up to 10 minutes"},
        {"kind": "nonsense", "page": 1, "quotes": ["The Tin Museum"], "value": "x"}, "nonsense"]
    world.look()
    assert {r["kind"] for r in world.said["found"]} == {"site", "opening"}
    assert "dropped price" in caplog.text and KEY not in caplog.text


@pytest.mark.parametrize("hours, tag, says, rows, sure", [
    ("10:00 AM – 4:00 PM", "Tu-Su 10:00-17:00", True, 2, False),  # Google says something else than the other two
    ("10:00 AM – 5:00 PM", "Apr-Sep Tu-Su 10:00-17:00", True, 2, False),  # a season can't be compared
    (None, "Tu-Su 10:00-17:00", True, 1, True),
    (None, "Tu-Su 10:00-17:00", False, 1, False),  # OpenStreetMap alone is often out of date
    ("10:00 AM – 5:00 PM", None, False, 1, True),
    (None, None, True, 1, True),
])
def test_opening_times_that_differ_are_never_sure(world, hours, tag, says, rows, sure):
    world.osm = [world.in_osm(opening_hours=tag)]
    if not tag:
        del world.osm[0]["extratags"]["opening_hours"]
    world.google = [world.in_google(hours=hours)]
    if not hours:
        del world.google[0]["regularOpeningHours"]
    if not says:
        world.says = []
    world.look()
    found = world.rows("opening")
    assert len(found) == rows and all(r["sure"] is sure for r in found)


def test_a_source_that_fails_is_named_and_the_others_stay(world):
    world.down = {"places.googleapis.com", "tinmuseum.example"}
    said = world.look()
    assert {f["source"] for f in said["failed"]} == {"Google", "its own site"}
    assert world.rows("site") and world.rows("opening") and not world.rows("price")
    world.down = {"nominatim.openstreetmap.org", "generativelanguage.googleapis.com"}
    said = world.look()
    assert {f["source"] for f in said["failed"]} == {"OpenStreetMap", "its own site"}
    assert world.rows("opening")[0]["source"] == "Google" and not world.rows("price")


def test_an_answer_in_another_form_is_a_failure_like_any(world, caplog):
    world.osm = [{"lat": "north"}]
    assert [f["source"] for f in world.look()["failed"]] == ["OpenStreetMap"]
    assert world.rows("price")


def test_one_that_is_too_slow_holds_nobody_up(world, monkeypatch):
    monkeypatch.setattr(looking, "PATIENCE", 0.0)
    assert {f["why"] for f in world.look()["failed"]} == {"it is too slow"}


def test_without_a_position_two_have_to_agree(world):
    world.look(at=None)
    [spot] = world.rows("location")
    assert spot["value"] == {"lat": 60.1, "lon": 5.2, "precision": "exact", "source": "Google", "address": "1 Quay Road, Norland"}
    assert world.rows("price")
    for here, there in (([world.in_osm(metres=400)], [world.in_google()]), ([], [world.in_google()]), ([world.in_osm()], [])):
        world.osm, world.google = here, there
        world.lookup.google._said.clear()
        assert world.look(at=None)["found"] == []
    world.look(at=None, links=[(SITE, "official")])  # a site that the owner linked is the right one all the same
    assert world.rows("price") and not world.rows("location") and not world.rows("site")


def test_the_wrong_place_gives_nothing(world):
    world.osm, world.google = [world.in_osm("Old Mill")], [world.in_google("Tin Museum", 900)]
    assert world.look()["found"] == []
    world.pages[SITE] = "<title>Old Mill</title><p>Adults: £12.00</p>"
    world.pages[f"{SITE}visit"] = "<title>Old Mill</title><p>Adults: £12.00</p>"
    said = world.look(links=[(SITE, "official")])
    assert said["found"] == [] and "doesn't name this place" in said["failed"][0]["why"]
    assert "generativelanguage.googleapis.com" not in world.asked


def test_two_sites_are_both_shown(world):
    old = "https://tin.example/"
    world.osm = [world.in_osm(website=old)]
    world.look()
    assert {r["value"]: r["sure"] for r in world.rows("site")} == {SITE: False, old: False}
    world.pages[old] = "<title>This name is for sale</title>"
    world.google = [world.in_google(websiteUri=old)]
    world.osm = [world.in_osm()]
    world.lookup.google._said.clear()
    world.look()
    assert {r["value"]: r["sure"] for r in world.rows("site")} == {SITE: True, old: False}  # one names the place, the other doesn't
    assert world.rows("price")


def test_an_old_address_is_offered_as_what_it_leads_to(world):
    old = "http://tin-museum-old.example/"
    world.pages[old] = SITE
    world.osm, world.google = [world.in_osm(website=old)], []
    world.look()
    assert [(r["value"], r["sure"]) for r in world.rows("site")] == [(SITE, True)] and world.rows("price")


def test_a_site_that_checks_browsers_refuses_and_says_nothing_about_the_place(world):
    world.pages[SITE] = "<title>Just a moment</title><p>Verifying your browser before proceeding...</p>"
    said = world.look()
    assert [f["source"] for f in said["failed"]] == ["its own site"] and "programs" in said["failed"][0]["why"]
    assert world.rows("site")[0]["sure"] and not world.rows("price")


def test_a_page_of_a_social_network_is_not_read(world):
    page = "https://www.instagram.com/tinmuseum/"
    world.osm, world.google = [], [world.in_google(websiteUri=page)]
    world.look()
    assert world.rows("site")[0]["value"] == page and "www.instagram.com" not in world.asked


def test_a_place_that_has_closed(world):
    world.google = [world.in_google(businessStatus="CLOSED_PERMANENTLY")]
    assert world.look()["closed"] == "for good" and not world.rows("opening")[0]["sure"]


def test_google_is_left_out_when_switched_off(world):
    said = world.look(google=False)
    assert "places.googleapis.com" not in world.asked and world.calls.used() == 0
    assert said["failed"] == [] and world.rows("price")


@pytest.mark.parametrize("text, want", [
    ("1.5 to 2 hours for the walk", {"min": 1.5, "max": 2, "unit": "h"}), ("60 minutes", {"min": 1, "unit": "h"}), ("At least three hours", {"min": 3, "unit": "h"}),
    ("30 minutes to an hour", {"min": .5, "max": 1, "unit": "h"}), ("1 hour 30 minutes", {"min": 1.5, "unit": "h"}), ("Half a day", {"min": .5, "unit": "d"}),
    ("Allow an hour for the tour plus 30 minutes for the museum", None), ("Up to 2 hours", None), ("An hour to a day", None), ("3 to 2 hours", None),
    ("Allow 2 hours, last tour at 3", None), ("A while", None), ("90 days", None),
])
def test_how_long_it_takes(text, want):
    assert stay(text) == want


# --- the server


@pytest.fixture
def served(tmp_path, world):
    s = Settings(data=tmp_path / "data", files=tmp_path / "files", snapshots=tmp_path / "snapshots", backup_work=tmp_path / "backup",
                 maps=tmp_path / "maps", jobs=False, gemini_key=KEY, google_key=KEY)
    assert KEY not in repr(s)
    a = create_app(s)
    a.state.lookup.osm, a.state.lookup.fetch, a.state.lookup.gemini = world.lookup.osm, world.lookup.fetch, world.lookup.gemini
    a.state.lookup.google.client = world.lookup.google.client  # with the server's own count
    return a


ASK = {"names": ["The Tin Museum"], "area": "Norland", "at": HERE}


def test_the_switch_and_the_count(served, world):
    c = paired(served, "pad")
    assert c.get("/api/lookup").json() == {"reads": True, "google": {"key": True, "on": True, "used": 0, "most": 900}}
    assert c.post("/api/lookup", json=ASK).json()["found"]
    assert c.get("/api/lookup").json()["google"]["used"] == 1
    op = {"op": "create", "collection": "settings", "id": setting_id("googleLookups"), "fields": {"key": "googleLookups", "value": False}}
    assert c.post("/api/changes", json={"ops": [op]}).status_code == 200
    assert c.get("/api/lookup").json()["google"] == {"key": True, "on": False, "used": 1, "most": 900}
    world.asked.clear()
    assert c.post("/api/lookup", json={**ASK, "names": ["Tin Museum"]}).json()["found"]
    assert "places.googleapis.com" not in world.asked
    assert c.post("/api/lookup", json={"names": []}).status_code == 422
    assert TestClient(served).post("/api/lookup", json=ASK).status_code == 401


def test_without_keys_there_is_still_openstreetmap(app):  # noqa: F811
    assert paired(app, "pad").get("/api/lookup").json() == {"reads": False, "google": {"key": False, "on": True, "used": 0, "most": 900}}


def test_writing_looks_nothing_up(served, world):
    """An agent's plan, an import and accepting a proposal write what they are given, and ask nobody."""
    agent, pad = paired(served, "laptop", "cli"), paired(served, "pad")
    place = {"name": "The Tin Museum", "state": "proposed", "locations": [{"lat": HERE[0], "lon": HERE[1]}]}
    made = agent.post("/api/changes", json={"ops": [{"op": "create", "collection": "places", "id": "tinmuseum000000", "fields": place}]})
    assert made.status_code == 200, made.text
    record = {"key": "mill", "collection": "places", "fields": {"name": "Old Mill"}, "from": []}
    assert (r := agent.post("/api/imports", json={"source": "notes", "records": [record]})).status_code == 200, r.text
    taken = pad.post("/api/changes", json={"ops": [{"op": "update", "collection": "places", "id": "tinmuseum000000", "fields": {"state": None}}]})
    assert taken.status_code == 200, taken.text
    assert world.asked == [] and pad.get("/api/lookup").json()["google"]["used"] == 0
