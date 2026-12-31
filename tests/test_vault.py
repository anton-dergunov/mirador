"""The scripts that turn old Markdown notes into a file for the import, tried with invented notes."""

import json
import math
import sys
from pathlib import Path

import pytest

from mirador.merge import check as valid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts/vault"))

import borders
import check
import locate
import missing
import notes
import records

COUNTRY = """
## Capital

*Castles*
- [[Harbour Castle]]
- **Glass House** (Old Town) – greenhouse of 1890. https://www.instagram.com/reel/abc/
- **Seal Bay** (North Coast) - https://example.org/seals - ⭐⭐⭐⭐☆. Seals on the sand. Around 2 h drive. Open: 10:00-17:30. Admission: about £17.50 online.
- **Hill Farm (Lakes)** – Fields of lavender.
  https://example.org/hill
- Green Fork: soup
- [Old Stage](https://example.org/stage)

**References**:
- https://example.org/castles
- [Ten castles \\| A blog](https://example.org/ten)

- **Hill Farm (Lakes)** – Sunflowers in August.
  https://example.org/hill
- TBD
"""
CASTLE = """---
location: 60.1,5.2
country: "[[Norland]]"
visited: true
rating: "5"
distance: 10 miles
review: "Go for the garden: not the rooms."
---

![[Harbour Castle.webp]]

Sea fort of 1540.

Visited:
- North Tower

[Harbour Castle](https://example.org/castle)
[Title Unavailable \\| Site Unreachable](https://example.org/gone)
"""
RECORDS = """
places:
- n: Norland
  given: true
  c: country
  kids:
  - n: Capital
    at: 2
    c: city
    kids:
    - note: Harbour Castle
      at: 5
      c: [castles, gardens]
      kids: [{at: "Harbour Castle.md:15", v: true}]
    - {at: 6, c: gardens}
    - {at: 7}
    - {at: [8-9, 17-18], alsoIn: [glass-house]}
    - {at: 10, s: "soup, near [the glass](place:glass-house)"}
    - {at: 11, kind: programme}
links: [{of: capital, at: 13-15, c: castles}]
trips:
- {n: Capital, at: 2, areas: [capital], items: [{day: 1-2, items: ["@glass-house"]}]}
"""


@pytest.fixture
def folder(tmp_path):
    for d in ("notes", "pictures", "records"):
        (tmp_path / d).mkdir()
    (tmp_path / "notes/Norland.md").write_text(COUNTRY)
    (tmp_path / "notes/Harbour Castle.md").write_text(CASTLE)
    (tmp_path / "pictures/Harbour Castle.webp").write_bytes(b"a picture")
    (tmp_path / "records/1.yaml").write_text(RECORDS)
    (tmp_path / "import.yaml").write_text(
        "{source: norland, version: abc, main: Norland.md, hosts: {social: [instagram.com]}, "
        "categories: {source: categories, names: {country: Country, city: City, castles: Castles, gardens: Gardens}}}")
    (tmp_path / "leftovers.yaml").write_text(
        '"Norland.md:19": nothing written yet\n'
        '"Harbour Castle.md:18": {words: [title, unavailable, site, unreachable], why: a dead page}\n')
    return tmp_path


def built(folder):
    b = records.Builder(folder).run()
    return b, {(r["collection"], r["key"]): r["fields"] for r in b.records}


def test_a_note_of_its_own(folder):
    b, r = built(folder)
    castle = r["places", "Harbour Castle"]
    assert castle["rating"] == 5 and castle["distanceKm"] == 16.1 and castle["summary"] == "Sea fort of 1540."
    assert castle["locations"] == [{"lat": 60.1, "lon": 5.2}] and len(castle["categoryIds"]) == 2
    assert r["visits", "Harbour Castle/visit"]["note"] == "Go for the garden: not the rooms."
    assert r["links", "Harbour Castle/link/https://example.org/castle"]["kind"] == "official"
    assert "title" not in r["links", "Harbour Castle/link/https://example.org/gone"]
    file = r["pictures", "Harbour Castle/picture/Harbour Castle.webp"]["file"]
    assert b.file()["files"] == {file: "pictures/Harbour Castle.webp"}


def test_places_listed_inside_a_note(folder):
    _, r = built(folder)
    tower = r["places", "Harbour Castle/north-tower"]
    assert tower["parentId"] == records.record_id("norland", "Harbour Castle")
    assert "note" not in r["visits", "Harbour Castle/north-tower/visit"]


def test_bullets(folder):
    _, r = built(folder)
    assert r["places", "Norland/glass-house"]["locations"] == [{"label": "Old Town"}]
    assert r["links", "Norland/glass-house/link/https://www.instagram.com/reel/abc/"]["kind"] == "social"
    seals = r["places", "Norland/seal-bay"]
    assert seals["summary"] == "Seals on the sand." and "rating" not in seals
    assert {k: v["text"] for k, v in seals["facts"].items()} == {
        "opening": "10:00-17:30", "price": "about £17.50 online", "transport": "Around 2 h drive"}
    assert r["links", "Norland/old-stage/link/https://example.org/stage"]["kind"] == "programme"


def test_a_place_that_stands_twice_is_one(folder):
    b, r = built(folder)
    farm = r["places", "Norland/hill-farm"]
    assert farm["summary"] == "Fields of lavender.\nSunflowers in August."
    assert farm["alsoIn"] == [records.record_id("norland", "Norland/glass-house")]
    assert next(x["from"] for x in b.records if x["key"] == "Norland/hill-farm") == ["Norland.md:8-9", "Norland.md:17-18"]
    assert sum(k[0] == "links" and "hill" in k[1] for k in r) == 1


def test_references_trips_and_mentions(folder):
    _, r = built(folder)
    glass = records.record_id("norland", "Norland/glass-house")
    assert r["links", "Norland/capital/link/castles/https://example.org/ten"]["title"] == "Ten castles | A blog"
    assert r["places", "Norland/green-fork"]["summary"] == f"Soup, near [the glass](place:{glass})"
    assert r["tripItems", "trip/Capital/day 1-2/item glass-house"]["placeId"] == glass


def test_a_trip_with_stops_and_ticks(folder):
    text = RECORDS.split("trips:")[0] + """trips:
- n: Journey
  at: 2
  date: 2024-06-03
  u: [https://example.org/plan]
  items:
  - stop: "@capital"
    nights: 2
    arrival: {by: train}
    when: 2024-06-03/2024-06-05
    items: ["+@glass-house", {todo: Buy a map}, {day: 2-3, items: ["@green-fork"]}]
"""
    (folder / "records/1.yaml").write_text(text)
    b, r = built(folder)
    stop = r["tripItems", "trip/Journey/stop capital"]
    assert (stop["kind"], stop["nights"], stop["arrival"]) == ("stop", 2, {"by": "train"}) and "when" not in stop
    assert r["tripItems", "trip/Journey/stop capital/day 2-3"]["days"] == 2
    trip, glass = (records.record_id("norland", k) for k in ("trip/Journey", "Norland/glass-house"))
    assert [f for (c, _), f in r.items() if c == "visits" and f.get("tripId")] == [
        {"placeId": glass, "tripId": trip, "date": "2024-06-03/2024-06-05"}]
    assert r["links", "trip/Journey/link/https://example.org/plan"]["tripId"] == trip


def test_what_is_lost_or_made_up_is_found(folder):
    b, _ = built(folder)
    # The words that were added by hand to one place, and nothing else.
    assert check.lost(b) == [] and check.invented(b) == ["Norland/green-fork ['glass', 'near', 'the']"]
    text = (folder / "notes/Norland.md").read_text()
    (folder / "notes/Norland.md").write_text(text.replace("- TBD", "- TBD\n- Tin Museum https://example.org/tin"))
    assert check.lost(built(folder)[0]) == ["Norland.md:20 ['museum', 'tin'] ['https://example.org/tin']"]
    # "castle" stands elsewhere, but not in what was made from this line.
    (folder / "notes/Norland.md").write_text(text.replace("soup", "soup by the castle"))
    assert check.lost(built(folder)[0]) == ["Norland.md:10 ['by', 'castle']"]


@pytest.mark.parametrize(("text", "says"), [
    ("places: [{n: Trains, roads & boats, given: true}]", "a comma may need quotes"),
    ("places: [{n: A, given: true, colour: red}]", "unknown"),
    ("places: [{n: A, given: true, alsoIn: [nowhere]}]", "no place 'nowhere'"),
    ("places: [{at: 3}]", "no name"),
    ("places: [{n: A, given: true}, {n: A, given: true}]", "there twice"),
])
def test_a_wrong_description_is_refused(folder, text, says):
    (folder / "records/1.yaml").write_text(text)
    with pytest.raises(records.Wrong, match=says):
        records.Builder(folder).run()


def test_a_reason_cut_off_at_a_comma_is_refused(folder):
    (folder / "leftovers.yaml").write_text('"Norland.md:19": {words: [tbd], why: a label, nothing more}')
    with pytest.raises(ValueError, match="a comma may need quotes"):
        check.leftovers(folder)


def test_the_file_can_be_imported(folder, conn):
    from mirador.importing import run
    b, _ = built(folder)
    run(conn, "categories", [{"key": n, "collection": "categories", "fields": {"name": n, "group": "Any"}}
                             for n in ("Country", "City", "Castles", "Gardens")])
    file = json.loads(json.dumps(b.file()))
    assert run(conn, file["source"], file["records"])["created"] == len(b.records)
    assert run(conn, file["source"], file["records"])["status"] == "unchanged"


def test_an_unknown_property_is_not_passed_over():
    with pytest.raises(ValueError, match="mood"):
        notes.properties(["---", "mood: good", "---"])


def test_locations():
    here = (60.1, 5.2)
    assert locate.verdict(here, {"a": (60.101, 5.2), "b": (61, 5)}) == ("ok", "a", 111)
    assert locate.verdict(here, {"b": (60.2, 5.2)})[0] == "doubtful" and locate.verdict(here, {})[0] == "unknown"


def test_a_missing_location_is_clear_only_with_the_name_and_in_its_area():
    here, box = (60.1, 5.2, "Reed Castle"), [60.0, 60.2, 5.1, 5.3]
    assert missing.decide("The Reed Castle", False, {"a": [here], "b": [(60.101, 5.2, "Reed Castle")]}, box)["metres"] == 111
    assert missing.decide("Reed Castle", False, {"a": [here], "b": []}, box) is None  # only one has it
    assert missing.decide("Reed Castle", False, {"a": [here], "b": [(60.11, 5.2, "Reed Castle")]}, box) is None  # too far apart
    assert missing.decide("Reed Castle", True, {"a": [here], "b": [(60.11, 5.2, "Reed Castle")]}, box)  # fine for a moor
    assert missing.decide("Quay Theatre", False, {"a": [here], "b": [here]}, box) is None  # something else
    assert missing.decide("Reed Castle", False, {"a": [here], "b": [here]}, [58, 58.1, 5, 5.1]) is None  # elsewhere
    assert missing.decide("Reed Castle", False, {"a": [here, (58, 5, "Reed Castle")], "b": [here]}) is None  # which of the two?


def test_a_pick_is_a_candidate_a_spot_or_a_reason():
    found = {"nominatim": [(60.1, 5.2, "Mill")], "photon": [], "wikipedia": [(60.2, 5.3, "Mill")]}
    assert missing.pick("n0", found) == {"lat": 60.1, "lon": 5.2, "precision": "exact", "source": "OpenStreetMap"}
    assert missing.pick("w0~", found) == {"lat": 60.2, "lon": 5.3, "precision": "approximate", "source": "Wikipedia"}
    assert missing.pick([60, 5], found)["lat"] == 60 and missing.pick("a chain", found) is None


def test_a_border_is_made_small_and_stays_closed():
    ring = [[5 + math.cos(i / 500 * math.pi) / 10, 60 + math.sin(i / 500 * math.pi) / 20 + (i % 2) * 1e-5] for i in range(1000)]
    ring.append(ring[0])
    speck = [[6, 61], [6.0001, 61], [6.0001, 61.0001], [6, 61]]
    out = borders.small([[ring], [speck]])
    assert len(out) == 1 and 8 < len(out[0][0]) <= borders.POINTS and out[0][0][0] == out[0][0][-1]
    assert valid("places", "border", {"polygons": out})


def described(tmp_path, note: str, places: str, **more) -> Path:
    """A folder of the later kind, whose notes have dashes and ticks."""
    for d in ("notes", "pictures", "records"):
        (tmp_path / "far" / d).mkdir(parents=True)
    (tmp_path / "common.yaml").write_text("dashes: true\nhosts: {social: [instagram.com]}\n"
                                          "categories: {source: categories, names: {country: Country, museums: Museums}}\n")
    (tmp_path / "far/import.yaml").write_text(json.dumps({"source": "far", "version": "abc", "main": "Farland.md", **more}))
    (tmp_path / "far/notes/Farland.md").write_text(note)
    (tmp_path / "far/records/1.yaml").write_text(places)
    return tmp_path / "far"


def test_bullets_with_dashes_and_ticks():
    b = notes.bullet(["- [x] *Tin Museum (锡馆)* – Old tins. https://example.org/tin"], dashes=True)
    assert (b.name, b.others, b.text, b.visited, b.place) == ("Tin Museum", ["锡馆"], ["Old tins."], True, None)
    b = notes.bullet(["- [ ] Museum of Modern Art (MOMA) - new works."], dashes=True)
    assert (b.name, b.others, b.text, b.visited) == ("Museum of Modern Art", ["MOMA"], ["new works."], False)
    assert notes.bullet(["- Red Lake (red water with birds)"], dashes=True).text == ["red water with birds"]
    assert notes.bullet(["- Glass House (Old Town) - a greenhouse"], dashes=True).place == "Old Town"
    assert notes.bullet(["- [ ] [**Tower**](geo:55.5,8.25)"], dashes=True).fields["locations"] == [{"lat": 55.5, "lon": 8.25}]


def test_a_tidied_page_and_a_place_that_is_there(tmp_path):
    folder = described(tmp_path, "\n- Tin Museum - old tins\n- Old Mill by the lake\n- Somewhere else\n", """
places:
- n: Farland
  is: abcdefghijklmno
  texts: {More ideas: {at: 2-4, body: "## Lakes\\n- Old Mill by the lake"}}
  kids: [{at: 2, c: museums}]
""", only={"Farland": "2-3"})
    b, r = built(folder)
    assert ("places", "Farland") not in r and r["places", "Farland/tin-museum"]["parentId"] == "abcdefghijklmno"
    assert r["pages", "farland/page/More ideas"]["placeId"] == "abcdefghijklmno"
    assert check.lost(b) == []  # line 4 belongs to another folder
    folder.joinpath("import.yaml").write_text(json.dumps({"source": "far", "version": "abc", "main": "Farland.md"}))
    assert check.lost(built(folder)[0]) == ["Farland.md:4 ['else', 'somewhere']"]


def test_a_tick_in_a_trip_is_no_visit_and_a_name_may_be_better(tmp_path):
    folder = described(tmp_path, "- [x] Музей олова - old tins\n", "places: [{at: 1, called: Tin Museum}]", trips=["Farland.md"])
    b, r = built(folder)
    assert r["places", "Farland/tin-museum"]["otherNames"] == ["Музей олова"] and not [k for k in r if k[0] == "visits"]
    assert check.lost(b) == check.invented(b) == []


def test_the_first_answer_of_both_counts_only_in_the_country():
    first, second = (60.1, 5.2, "Reed Lake"), (58, 5, "Reed Lake")
    found = {"a": [first, second], "b": [first]}
    assert missing.decide("Reed Lake", True, found) is None
    assert missing.decide("Reed Lake", True, found, None, (), [57, 61, 4, 6])["lat"] == 60.1
    assert missing.decide("Reed Lake", True, found, None, (), [30, 35, -85, -80]) is None


def test_other_names_are_looked_for_in_the_country():
    export = {"categories": [{"id": "c", "builtIn": "country"}, {"id": "m", "name": "Museums"}], "places": [
        {"id": "f", "name": "Farland", "countryCode": "FL", "categoryIds": ["c"]},
        {"id": "t", "name": "Tin Museum", "otherNames": ["锡馆"], "parentId": "f", "categoryIds": ["m"]}]}
    [t] = missing.tasks(export, {"t"})
    assert t["code"] == "fl" and "锡馆, Farland" in missing.queries(t) and missing.tasks(export, set()) == []


def test_brackets_that_hold_no_name():
    b = notes.bullet(["- [ ] Red Tower (с видом на море)"], dashes=True)
    assert (b.others, b.text) == ([], ["с видом на море"])
    b = notes.bullet(["- Old Town (UNESCO)"], dashes=True)
    assert (b.others, b.text, b.place) == ([], ["UNESCO"], None)


def test_a_picture_on_a_line_of_another_folder(tmp_path):
    assert check.lost(built(described(tmp_path, "- Tin Museum\n![[lake.png]]\n", "places: [{at: 1}]", only={"Farland": "1"}))[0]) == []


def test_a_wrong_point_a_long_address_and_a_category_made_in_the_app(tmp_path):
    long = "https://example.org/" + "x" * 400
    folder = described(tmp_path, f"- [Tower](geo:55.5,8.25) {long}\n", "places: [{at: 1, c: museums, geo: false}]")
    assert check.lost(built(folder)[0]) == ["Farland.md:1 point 55.5,8.25"]
    (folder / "leftovers.yaml").write_text('"Farland.md:1": {words: [geo], why: "it is far away"}')
    (tmp_path / "common.yaml").write_text("dashes: true\ncategories: {source: categories, ids: {museums: abcdefghijklmno}, names: {museums: Museums}}\n")
    b, r = built(folder)
    assert check.lost(b) == [] and r["places", "Farland/tower"]["categoryIds"] == ["abcdefghijklmno"]
    assert not r["places", "Farland/tower"].get("locations") and all(len(k) <= 300 for _, k in r)
