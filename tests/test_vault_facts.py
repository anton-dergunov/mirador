"""The scripts that collect facts for an import and turn written texts into a change. Everything here is invented."""

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts" / "vault"))

import facts
import lookups
import missing
import texts

from mirador.importing import record_id

MILL = record_id("far", "mill")


@pytest.fixture
def folder(tmp_path, monkeypatch):
    monkeypatch.setattr(sys, "argv", ["x"])
    f = tmp_path / "far"
    (f / "texts").mkdir(parents=True)
    (tmp_path / "common.yaml").write_text("categories: {source: categories, names: {museums: Museums, cafes: Cafes}}\n")
    (f / "import.json").write_text(json.dumps({"source": "far", "records": [{"collection": "places", "key": "mill"}]}))
    (f / "export.json").write_text(json.dumps({"revision": 7, "records": {
        "categories": [{"id": "land", "name": "Country", "builtIn": "country"}, {"id": "museums", "name": "Museums & galleries"}],
        "places": [{"id": "far", "name": "Farland", "countryCode": "FL", "categoryIds": ["land"]},
                   {"id": MILL, "name": "Old Mil", "parentId": "far", "categoryIds": ["museums"], "summary": "wheel", "note": "very nice",
                    "locations": [{"lat": 10.0, "lon": 10.0, "precision": "exact"}], "facts": {"price": {"text": "free?"}}}],
        "links": [{"id": "l1", "placeId": MILL, "url": "https://example.org/a", "title": "Мельница", "position": 1}],
        "pages": []}}))
    (f / "lookups.json").write_text(json.dumps({MILL: {"name": "Old Mil", "closed": None, "failed": [], "found": [
        {"kind": "site", "value": "https://mill.example/", "source": "Google", "url": "https://maps.example/1", "byModel": False, "sure": True},
        {"kind": "opening", "value": "Tue to Sun 10:00 to 17:00", "source": "its own site", "url": "https://mill.example/visit", "byModel": True, "sure": True},
        {"kind": "price", "value": "12 EUR", "source": "its own site", "url": "https://mill.example/visit", "byModel": True, "sure": True},
        {"kind": "booking", "value": "by phone", "source": "its own site", "url": "https://mill.example/visit", "byModel": True, "sure": False}]}}))
    return f


def change(folder, entry: str, capsys) -> tuple[dict, str]:
    (folder / "texts" / "1.yaml").write_text(f"{MILL[:6]}: {entry}")
    texts.write(folder)
    ops = json.loads((folder / "texts-change.json").read_text())
    return {(o["op"], o["collection"]): o["fields"] for o in ops}, capsys.readouterr().out


def test_a_written_text_and_what_a_lookup_is_sure_of(folder, capsys):
    ops, said = change(folder, '{s: "Working mill of 1780.", name: Old Mill, links: {"https://example.org/a": The mill}}', capsys)
    place = ops["update", "places"]
    assert "0 problems" in said and place["summary"] == "Working mill of 1780." and (place["name"], place["otherNames"]) == ("Old Mill", ["Old Mil"])
    assert place["facts"]["opening"]["source"] == "https://mill.example/visit" and place["facts"]["opening"]["byModel"]
    assert place["facts"]["price"] == {"text": "free?"} and "booking" not in place["facts"]  # there was one already; not sure
    assert ops["update", "links"] == {"title": "The mill"} and ops["create", "links"]["url"] == "https://mill.example/"
    assert "note" not in place and "rating" not in place


def test_a_writer_decides_what_is_taken(folder, capsys):
    ops, _ = change(folder, "{s: A mill., take: [price, booking], leave: [site, opening], drop: [], others: [Mill of Far]}", capsys)
    assert set(ops) == {("update", "places")} and set(ops["update", "places"]["facts"]) == {"price", "booking"}
    assert ops["update", "places"]["facts"]["price"]["text"] == "12 EUR"


@pytest.mark.parametrize(("entry", "why"), [
    ("{s: Мельница}", "Russian"), ("{s: Has a smoking room.}", "smokers"), ("{note: mine}", "unknown keys"), ("{rating: 5}", "unknown keys"),
    ('{facts: {price: {text: 1, source: "https://elsewhere.example"}}}', "isn't in the dossier"), ('{links: {"https://no.example": X}}', "has no link"),
])
def test_what_a_text_may_not_say(folder, capsys, entry, why):
    assert why in change(folder, entry, capsys)[1]


def test_the_dossier_has_the_words_and_the_findings(folder):
    texts.read(folder)
    said = (folder / "dossier" / "01.md").read_text()
    assert "OWNER'S WORDS (stay as they are): very nice" in said and "found booking (NOT SURE): by phone" in said and "in Farland" in said


def test_who_is_looked_up(folder):
    export = json.loads((folder / "export.json").read_text())["records"]
    [t] = lookups.tasks(export, {MILL})
    assert t["rank"] == 1 and t["body"]["at"] == (10.0, 10.0) and t["body"]["area"] == "Farland"
    export["places"][1]["locations"][0]["precision"] = "approximate"
    assert lookups.tasks(export, {MILL}) == []


def test_an_article_counts_in_the_right_country_only(folder):
    export = json.loads((folder / "export.json").read_text())["records"]
    [t] = facts.tasks(export, {MILL})
    page = lambda item: {"title": "Old Mil", "item": item, "several": False, "at": None}
    items = {"Q1": {"P17": ["QF"]}, "Q2": {"P17": ["QG"]}, "QF": {"P297": ["FL"]}, "QG": {"P297": ["GG"]}}
    assert [a["sure"] for a in facts.fitting({"titles": {"en": {"Old Mil": page("Q1")}}, "items": items}, t)] == [True]
    assert facts.fitting({"titles": {"en": {"Old Mil": page("Q2")}}, "items": items}, t) == []


def test_another_search_is_read_by_somebody(folder):
    (folder / "look.yaml").write_text("Old Mil: Mill of 1780")
    export = json.loads((folder / "export.json").read_text())["records"]
    export["places"][1]["locations"] = []
    [t] = missing.tasks(export, {MILL}, missing.instead(folder))
    assert missing.queries(t) == ["Mill of 1780, Farland"]


def test_what_google_said_is_a_candidate_and_names_are_compared(folder):
    said = {"location": {"latitude": 10.0, "longitude": 10.0}, "displayName": {"text": "Old Mill"}, "formattedAddress": "Mill Lane 1", "businessStatus": "CLOSED_PERMANENTLY"}
    (folder / "google.json").write_text(json.dumps({MILL: {"places": [said]}}))
    found = missing.candidates_for(folder, missing.kept(folder), {"id": MILL, "key": f"{MILL}|0"})
    assert found["google"] == [(10.0, 10.0, "Old Mill", "Mill Lane 1 CLOSED FOR GOOD")]
    assert missing.pick("g0", found)["source"] == "Google"
