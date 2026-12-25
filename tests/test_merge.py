"""Two devices changed something before they could sync (docs/architecture.md, "Merging")."""

import pytest

from mirador import db
from mirador.apply import Refused, apply, changes, get, history, records, undo
from mirador.merge import UNKNOWN, Merged, check, combine, merge, norm

A, B, C = "device:iPad", "device:Phone", "device:Laptop"


def sync(conn, author, *ops, id=None, at=None):
    return apply(conn, ops, author, ask=True, change_id=id, made_at=at)


def up(id, collection="places", **fields):
    """update with name=(old, new)"""
    return {"op": "update", "collection": collection, "id": id, "fields": {k: v[1] for k, v in fields.items()},
            "old": {k: v[0] for k, v in fields.items()}}


def new(id, collection="places", **fields):
    return {"op": "create", "collection": collection, "id": id, "fields": fields}


def gone(id, seen, collection="places"):
    return {"op": "delete", "collection": collection, "id": id, "seen": seen}


def questions(conn):
    return records(conn, "conflicts", include_deleted=False)


def rev(conn):
    return db.dataset(conn)["revision"]


def place(conn, id):
    return get(conn, "places", id)


# --- the rules, field by field ---------------------------------------------------------------------------------


@pytest.mark.parametrize("present,old,new,want", [
    (["a"], ["a"], ["a", "b"], ["a", "b"]),
    (["a", "c"], ["a"], ["a", "b"], ["a", "b", "c"]),
    (["a"], ["a", "x"], ["a", "x", "b"], ["a", "b"]),  # x was removed by the other one
    (["a", "x", "c"], ["a", "x"], ["a"], ["a", "c"]),  # x was removed by this one
    (["a", "b", "c"], ["a", "b"], ["b", "a"], ["b", "a", "c"]),  # the new order survives
    (["a", "c"], ["a"], ["b", "a"], ["b", "a", "c"]),  # a new main category survives
    (["a"], ["a"], None, None),
    (["a", "c"], ["a"], None, ["c"]),
    (["a", "b"], ["a"], ["a", "b"], ["a", "b"]),
])
def test_lists_are_combined(present, old, new, want):
    assert merge("places", "categoryIds", present, old, new).value == want


def test_a_list_with_an_unknown_past_loses_nothing():
    assert combine(["a", "c"], UNKNOWN, ["b"]) == ["b", "a", "c"]


def test_each_fact_is_a_field_of_its_own():
    price, opening = {"text": "12 EUR"}, {"text": "Tue to Sun"}
    m = merge("places", "facts", {"price": price}, None, {"opening": opening})
    assert m.value == {"price": price, "opening": opening} and not m.clashes
    m = merge("places", "facts", {"price": price}, None, {"price": {"text": "15 EUR"}, "opening": opening})
    assert m.value == {"price": price, "opening": opening}
    assert m.clashes == [("facts.price", price, {"text": "15 EUR"})]
    m = merge("places", "facts", {"price": price, "opening": opening}, {"price": price}, None)
    assert m.value == {"opening": opening} and not m.clashes


def test_only_the_mark_of_a_model_is_no_question():
    """One device took a value that a model read, another has the same without the mark, because somebody looked at it."""
    read, seen = {"text": "12 EUR", "byModel": True}, {"text": "12 EUR"}
    for present, new in ((read, seen), (seen, read)):
        m = merge("places", "facts", {"price": present}, None, {"price": new})
        assert m.value == {"price": seen} and not m.clashes
    m = merge("places", "duration", {"min": 2, "unit": "h", "byModel": True}, None, {"min": 2, "unit": "h"})
    assert m.value == {"min": 2, "unit": "h"} and not m.clashes
    m = merge("places", "facts", {"price": read}, None, {"price": {"text": "15 EUR", "byModel": True}})
    assert m.clashes


def test_the_last_order_wins_and_an_untouched_field_stays():
    assert merge("places", "position", 3, 1, 2).value == 2
    m = merge("places", "note", "theirs", "old", "old")
    assert m.value == "theirs" and not m.clashes


def test_empty_missing_and_default_are_the_same():
    assert check("places", "position", 0) is None
    assert norm("places", "otherNames", []) is None
    assert norm("tripItems", "ifTime", False) is None
    assert norm("places", "duration", {"min": 2, "unit": "h", "max": None}) == {"min": 2, "unit": "h"}
    assert check("settings", "value", 0) == 0 and check("settings", "value", False) is False
    with pytest.raises(ValueError):
        check("places", "name", None)
    with pytest.raises(ValueError):
        check("places", "nonsense", 1)


# --- one field changed on two devices --------------------------------------------------------------------------


def test_different_fields_of_one_place_never_ask(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "By train.")))
    r = sync(conn, B, up(lakes, rating=(None, 4)))
    assert r["status"] == "applied" and r["conflicts"] == [] and not questions(conn)
    assert (place(conn, lakes)["note"], place(conn, lakes)["rating"]) == ("By train.", 4)


def test_the_same_field_asks_and_the_rest_is_applied(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "By train.")), at="2026-12-20T10:00:00.000Z", id="change-a1")
    r = sync(conn, B, up(lakes, note=("Best by car.", "By boat."), rating=(None, 4)), at="2026-12-19T09:00:00.000Z",
             id="change-b1")
    assert r["status"] == "partly"
    [q] = questions(conn)
    assert r["conflicts"] == [q["id"]]
    assert (q["collection"], q["recordId"], q["field"], q.get("kind", "field")) == \
        ("places", lakes, "note", "field")
    assert q["present"] == {"value": "By train.", "by": A, "at": "2026-12-20T10:00:00.000Z", "changeId": "change-a1"}
    assert q["other"] == {"value": "By boat.", "by": B, "at": "2026-12-19T09:00:00.000Z", "changeId": "change-b1"}
    assert place(conn, lakes)["note"] == "By train." and place(conn, lakes)["rating"] == 4


def test_the_same_new_value_twice_is_no_question(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "By train.")))
    before = rev(conn)
    r = sync(conn, B, up(lakes, note=("Best by car.", "By train.")), id="change-b1")
    assert r["status"] == "applied" and r["records"] == [] and rev(conn) == before
    assert len(changes(conn)) == 2


def test_a_change_that_needed_nothing_is_remembered(conn, norland):
    """Its answer got lost, and a third device moved on before it was sent again."""
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "By train.")))
    sync(conn, B, up(lakes, note=("Best by car.", "By train.")), id="change-b1")
    sync(conn, C, up(lakes, note=("By train.", "By boat.")))
    r = sync(conn, B, up(lakes, note=("Best by car.", "By train.")), id="change-b1")
    assert r["repeated"] and not questions(conn) and place(conn, lakes)["note"] == "By boat."


def test_a_lost_answer_does_not_ask_twice(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "By train.")))
    first = sync(conn, B, up(lakes, note=("Best by car.", "By boat.")), id="change-b1")
    again = sync(conn, B, up(lakes, note=("Best by car.", "By boat.")), id="change-b1")
    assert again["repeated"] and again["conflicts"] == first["conflicts"] and len(questions(conn)) == 1


def test_a_long_offline_period_ends_in_one_question(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "By train.")))
    sync(conn, A, up(lakes, note=("By train.", "By train, two hours.")))
    for old, now in (("Best by car.", "1"), ("1", "2"), ("2", "3")):
        sync(conn, B, up(lakes, note=(old, now)))
    [q] = questions(conn)
    assert (q["present"]["value"], q["other"]["value"]) == ("By train, two hours.", "3")


def test_a_second_edit_updates_its_side_and_a_third_device_asks_for_itself(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "A")))
    sync(conn, B, up(lakes, note=("Best by car.", "B")))
    sync(conn, B, up(lakes, note=("B", "B2")))
    sync(conn, C, up(lakes, note=("Best by car.", "C")))
    assert sorted(q["other"]["value"] for q in questions(conn)) == ["B2", "C"]


def test_an_edit_of_the_present_value_moves_the_question_along(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "A")))
    sync(conn, B, up(lakes, note=("Best by car.", "B")))
    sync(conn, C, up(lakes, note=("A", "A2")))
    [q] = questions(conn)
    assert (q["present"]["value"], q["present"]["by"], q["other"]["value"]) == ("A2", C, "B")
    apply(conn, [{"op": "update", "collection": "places", "id": lakes, "fields": {"note": "A3"}}], "agent")
    assert questions(conn)[0]["present"]["value"] == "A3"


def test_a_question_closes_when_both_sides_agree(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "A")))
    sync(conn, B, up(lakes, note=("Best by car.", "B")))
    sync(conn, A, up(lakes, note=("A", "B")))
    assert not questions(conn)
    sync(conn, C, up(lakes, note=("A", "C")))
    sync(conn, C, up(lakes, note=("C", "B")))  # C goes on to the present value
    assert not questions(conn) and place(conn, lakes)["note"] == "B"


def test_a_fact_asks_for_itself(conn, norland):
    castle = norland["castle"]
    sync(conn, A, up(castle, facts=(None, {"price": {"text": "12"}})))
    sync(conn, B, up(castle, facts=(None, {"price": {"text": "15"}, "opening": {"text": "daily"}})))
    [q] = questions(conn)
    assert q["field"] == "facts.price" and q["present"]["value"] == {"text": "12"} and q["present"]["by"] == A
    assert place(conn, castle)["facts"] == {"price": {"text": "12"}, "opening": {"text": "daily"}}


def test_clearing_a_field_against_editing_it(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", None)))
    sync(conn, B, up(lakes, note=("Best by car.", "B")))
    [q] = questions(conn)
    assert q["present"].get("value") is None and q["present"]["by"] == A and q["other"]["value"] == "B"


def test_an_invalid_value_is_refused_and_not_asked_about(conn, norland):
    sync(conn, A, up(norland["castle"], rating=(5, 4)))
    with pytest.raises(Refused) as e:
        sync(conn, B, up(norland["castle"], rating=(5, 9)))
    assert e.value.code == "invalid" and not questions(conn)


def test_one_setting_made_on_two_devices(conn):
    def setting(v):
        return new("groupabove00000", "settings", key="groupAbove", value=v)
    sync(conn, A, setting(12))
    sync(conn, B, setting(12))
    assert not questions(conn)
    sync(conn, C, setting(8))
    [q] = questions(conn)
    assert (q["present"]["value"], q["other"]["value"]) == (12, 8)
    assert len(records(conn, "settings")) == 1


# --- answering -------------------------------------------------------------------------------------------------


@pytest.fixture
def asked(conn, norland):
    sync(conn, A, up(norland["lakes"], note=("Best by car.", "A")))
    sync(conn, B, up(norland["lakes"], note=("Best by car.", "B")))
    return questions(conn)[0]


def test_keeping_the_other_one(conn, norland, asked):
    r = sync(conn, A, gone(asked["id"], asked["revision"], "conflicts"), up(norland["lakes"], note=("A", "B")))
    assert r["status"] == "applied" and not questions(conn) and place(conn, norland["lakes"])["note"] == "B"


def test_both_versions_stay_in_the_history(conn, norland, asked):
    sync(conn, C, gone(asked["id"], asked["revision"], "conflicts"))
    assert not questions(conn) and place(conn, norland["lakes"])["note"] == "A"
    h = history(conn, "places", norland["lakes"])
    assert any(e["field"] == "note" and e["after"] == "A" for e in h)
    assert any(e["field"] == "other" and e["after"]["value"] == "B" for e in h)


def test_an_answer_to_an_outdated_question_leaves_it_open(conn, norland, asked):
    sync(conn, B, up(norland["lakes"], note=("B", "B2")))
    r = sync(conn, C, gone(asked["id"], asked["revision"], "conflicts"), up(norland["lakes"], note=("A", "B")))
    assert r["conflicts"] == [asked["id"]]
    [q] = questions(conn)
    assert (q["present"]["value"], q["other"]["value"]) == ("B", "B2")


@pytest.mark.parametrize("answering", [A, B, C])
def test_an_answer_when_the_present_value_moved_on(conn, norland, asked, answering):
    other = {A: C, B: C, C: A}[answering]
    sync(conn, other, up(norland["lakes"], note=("A", "A2")))
    sync(conn, answering, gone(asked["id"], asked["revision"], "conflicts"), up(norland["lakes"], note=("A", "B")))
    [q] = questions(conn)
    assert (q["present"]["value"], q["other"]["value"]) == ("A2", "B")


def test_the_same_answer_on_two_devices(conn, norland, asked):
    for d in (A, B):
        r = sync(conn, d, gone(asked["id"], asked["revision"], "conflicts"), up(norland["lakes"], note=("A", "B")))
        assert r["status"] == "applied"
    assert not questions(conn) and place(conn, norland["lakes"])["note"] == "B"


def test_answering_after_ones_own_edit(conn, norland, asked):
    sync(conn, C, up(norland["lakes"], note=("A", "A2")))
    r = sync(conn, C, gone(asked["id"], asked["revision"], "conflicts"), up(norland["lakes"], note=("A2", "B")))
    assert r["status"] == "applied" and not questions(conn) and place(conn, norland["lakes"])["note"] == "B"


def test_undoing_an_answer_brings_the_question_back(conn, norland, asked):
    r = sync(conn, A, gone(asked["id"], asked["revision"], "conflicts"), up(norland["lakes"], note=("A", "B")))
    undo(conn, r["id"], C)
    [q] = questions(conn)
    assert (q["present"]["value"], q["other"]["value"]) == ("A", "B") and place(conn, norland["lakes"])["note"] == "A"


def test_undoing_the_change_that_asked(conn, norland):
    sync(conn, A, up(norland["lakes"], note=("Best by car.", "A")))
    r = sync(conn, B, up(norland["lakes"], note=("Best by car.", "B"), rating=(None, 3)))
    undo(conn, r["id"], B)
    assert not questions(conn) and "rating" not in place(conn, norland["lakes"])


# --- deleting against editing ----------------------------------------------------------------------------------


def test_an_edit_arrives_after_the_deletion(conn, norland):
    m, seen = norland["museum"], rev(conn)
    sync(conn, A, gone(m, seen))
    r = sync(conn, B, up(m, note=(None, "Closed on Mondays.")))
    assert r["status"] == "partly"
    p = place(conn, m)
    assert not p["deleted"] and p["note"] == "Closed on Mondays."
    [q] = questions(conn)
    assert (q["kind"], q["present"]["value"], q["present"]["by"]) == ("delete", False, B)
    assert (q["other"]["value"], q["other"]["by"]) == (True, A)


def test_the_deletion_arrives_after_an_edit(conn, norland):
    m, seen = norland["museum"], rev(conn)
    sync(conn, B, up(m, note=(None, "Closed on Mondays.")))
    sync(conn, A, gone(m, seen))
    assert not place(conn, m)["deleted"]
    [q] = questions(conn)
    assert (q["kind"], q["present"]["by"], q["other"]["value"], q["other"]["by"]) == ("delete", B, True, A)
    # Answered with "delete".
    sync(conn, C, gone(q["id"], q["revision"], "conflicts"), gone(m, rev(conn)))
    assert place(conn, m)["deleted"] and not questions(conn)


def test_deleting_after_ones_own_edit_is_no_question(conn, norland):
    m, seen = norland["museum"], rev(conn)
    sync(conn, A, up(m, note=(None, "x")))
    assert sync(conn, A, gone(m, seen))["status"] == "applied"
    assert place(conn, m)["deleted"]


def test_deleted_on_both_devices(conn, norland):
    seen = rev(conn)
    sync(conn, A, gone(norland["museum"], seen))
    assert sync(conn, B, gone(norland["museum"], seen))["status"] == "applied" and not questions(conn)


def test_order_alone_neither_revives_nor_asks(conn, norland):
    m, seen = norland["museum"], rev(conn)
    sync(conn, B, up(m, position=(None, 5)))
    assert sync(conn, A, gone(m, seen))["status"] == "applied"
    assert sync(conn, B, up(m, position=(5, 6)))["records"] == []
    assert place(conn, m)["deleted"]


def test_the_order_in_a_second_area(conn, norland):
    m, lakes, capital = norland["museum"], norland["lakes"], norland["capital"]
    sync(conn, A, up(m, alsoIn=(None, [lakes, norland["norland"]]), alsoPositions=(None, {lakes: 2.5})))
    sync(conn, B, up(m, alsoPositions=(None, {norland["norland"]: 4})))  # another area
    assert place(conn, m)["alsoPositions"] == {lakes: 2.5, norland["norland"]: 4}
    sync(conn, B, up(m, alsoPositions=({lakes: 1}, {lakes: 7, capital: 1})))  # the same one: the later one wins
    assert place(conn, m)["alsoPositions"] == {lakes: 7, norland["norland"]: 4, capital: 1}
    sync(conn, A, up(m, alsoPositions=({capital: 1, lakes: 7}, {lakes: 7})))
    assert place(conn, m)["alsoPositions"] == {lakes: 7, norland["norland"]: 4} and not questions(conn)
    seen = rev(conn)
    sync(conn, B, up(m, alsoPositions=({lakes: 7}, {lakes: 8})))
    assert sync(conn, A, gone(m, seen))["status"] == "applied"
    assert sync(conn, B, up(m, alsoPositions=({lakes: 8}, {lakes: 9})))["records"] == [] and place(conn, m)["deleted"]


def test_a_category_merged_away_while_it_was_used_elsewhere(conn, norland):
    castle, old, sights = norland["castle"], norland["castles"], "catsights000000"
    sync(conn, A, new(sights, "categories", name="Sights", group="Sights"))
    seen = rev(conn)
    r = sync(conn, A, up(castle, categoryIds=([old], [sights])),
             up(sights, "categories", otherNames=(None, ["Castles & palaces"])), gone(old, seen, "categories"))
    assert r["status"] == "applied" and place(conn, castle)["categoryIds"] == [sights]
    sync(conn, B, up(norland["museum"], categoryIds=(None, [old])))  # offline until now
    [q] = questions(conn)
    assert (q["collection"], q["recordId"], q["kind"]) == ("categories", old, "delete")
    assert not get(conn, "categories", old).get("deleted") and place(conn, norland["museum"])["categoryIds"] == [old]


def test_a_visit_added_to_a_deleted_place(conn, norland):
    m, seen = norland["museum"], rev(conn)
    sync(conn, A, gone(m, seen))
    sync(conn, B, new("visit0000000000", "visits", placeId=m))
    assert not place(conn, m)["deleted"] and questions(conn)[0]["recordId"] == m


def test_a_place_deleted_after_a_visit_was_added(conn, norland):
    m, seen = norland["museum"], rev(conn)
    sync(conn, B, new("visit0000000000", "visits", placeId=m))
    sync(conn, A, gone(m, seen))
    [q] = questions(conn)
    assert not place(conn, m)["deleted"] and q["present"]["by"] == B and q["other"]["by"] == A


def test_a_place_added_to_a_deleted_area_brings_back_the_areas_above(conn, norland):
    seen, n, c = rev(conn), norland["norland"], norland["capital"]
    sync(conn, A, up(norland["castle"], parentId=(c, None)), up(norland["museum"], parentId=(c, None)),
         up(norland["lakes"], parentId=(n, None)), gone(c, seen), gone(n, seen))
    assert place(conn, n)["deleted"]
    sync(conn, B, new("glassvillage000", name="Glass Village", parentId=c))
    assert not place(conn, c)["deleted"] and not place(conn, n)["deleted"]
    assert {q["recordId"] for q in questions(conn)} == {c, n}


def test_an_area_deleted_while_a_place_was_added_to_it(conn, norland):
    seen, n, c = rev(conn), norland["norland"], norland["capital"]
    sync(conn, B, new("glassvillage000", name="Glass Village", parentId=c))
    r = sync(conn, A, up(norland["castle"], parentId=(c, n)), up(norland["museum"], parentId=(c, n)), gone(c, seen))
    assert r["status"] == "partly" and not place(conn, c)["deleted"]
    [q] = questions(conn)
    assert (q["kind"], q["recordId"], q["present"]["by"], q["other"]["by"]) == ("delete", c, B, A)
    assert place(conn, norland["castle"])["parentId"] == n


def test_editing_a_trip_item_does_not_revive_a_place_it_only_names(conn, norland):
    m = norland["museum"]
    sync(conn, A, new("trip00000000000", "trips", name="Weekend"),
         new("item00000000000", "tripItems", tripId="trip00000000000", kind="item", placeId=m))
    sync(conn, A, gone(m, rev(conn)))
    sync(conn, B, up("item00000000000", "tripItems", time=(None, "10:30")))
    assert place(conn, m)["deleted"] and not questions(conn)


# --- moves that would put areas inside each other --------------------------------------------------------------


def test_two_moves_into_each_other(conn, norland):
    n, lakes, c = norland["norland"], norland["lakes"], norland["capital"]
    sync(conn, A, up(lakes, parentId=(n, c)))
    r = sync(conn, B, up(c, parentId=(n, lakes), note=(None, "kept")))
    assert r["status"] == "partly"
    assert place(conn, c)["parentId"] == n and place(conn, c)["note"] == "kept"
    [q] = questions(conn)
    assert (q["field"], q["present"]["value"], q["other"]["value"], q["other"]["by"]) == ("parentId", n, lakes, B)
    # Choosing it anyway: the other branch moves out of the way first, as the app does it.
    r = sync(conn, C, gone(q["id"], q["revision"], "conflicts"), up(lakes, parentId=(c, n)),
             up(c, parentId=(n, lakes)))
    assert r["status"] == "applied" and not questions(conn)
    assert place(conn, c)["parentId"] == lakes and place(conn, lakes)["parentId"] == n


def test_a_loop_through_three_areas(conn):
    sync(conn, A, *[new(x * 15, name=x) for x in "xyz"])
    x, y, z = "x" * 15, "y" * 15, "z" * 15
    sync(conn, A, up(x, parentId=(None, y)))
    sync(conn, B, up(y, parentId=(None, z)))
    sync(conn, C, up(z, parentId=(None, x)))
    assert "parentId" not in place(conn, z) and len(questions(conn)) == 1


# --- what still refuses, and what an agent is told -------------------------------------------------------------


def test_a_device_change_that_names_nothing_is_refused(conn, norland):
    for op in (up("z" * 15, note=(None, "x")), new("a" * 15, name="x", parentId="z" * 15)):
        with pytest.raises(Refused) as e:
            sync(conn, A, op)
        assert e.value.code == "not_found"


def test_an_agent_with_an_outdated_value_is_told_everything_it_needs(conn, norland):
    lakes = norland["lakes"]
    sync(conn, A, up(lakes, note=("Best by car.", "By train.")), at="2026-12-20T10:00:00.000Z")
    with pytest.raises(Refused) as e:
        apply(conn, [up(lakes, note=("Best by car.", "By boat."))], "agent")
    d = e.value.as_dict()
    assert d["code"] == "stale" and "Read the record again" in d["advice"]
    assert d["details"] == {"field": "note", "present": "By train.", "changedBy": A,
                            "changedAt": "2026-12-20T10:00:00.000Z", "revision": 2}
    assert not questions(conn)


@pytest.mark.parametrize("code,op", [
    ("needs_owner", {"op": "update", "collection": "places", "id": "harbourcastle00", "fields": {"rating": 1}}),
    ("not_found", {"op": "update", "collection": "places", "id": "z" * 15, "fields": {"note": "x"}}),
    ("not_found", {"op": "create", "collection": "places", "fields": {"name": "x", "parentId": "z" * 15,
                                                                          "state": "proposed"}}),
    ("exists", {"op": "create", "collection": "places", "id": "harbourcastle00", "fields": {"name": "x"}}),
    ("loop", {"op": "update", "collection": "places", "id": "norland00000000",
              "fields": {"parentId": "harbourcastle00"}}),
    ("invalid", {"op": "update", "collection": "places", "id": "harbourcastle00", "fields": {"countryCode": "x"}}),
    ("nothing_to_change", {"op": "update", "collection": "places", "id": "lakes0000000000",
                           "fields": {"note": "Best by car."}}),
])
def test_refusal_codes(conn, norland, code, op):
    with pytest.raises(Refused) as e:
        apply(conn, [op], "agent")
    assert e.value.code == code and e.value.as_dict()["advice"]


def test_refusal_codes_around_deleting(conn, norland):
    def refused(op):
        with pytest.raises(Refused) as e:
            apply(conn, [op], "import")
        return e.value.code
    assert refused(gone(norland["capital"], None)) == "still_holds"
    assert refused(gone(norland["castle"], 0)) == "stale"
    apply(conn, [gone(norland["museum"], None)], "import")
    assert refused(up(norland["museum"], note=(None, "x"))) == "deleted"


def test_an_agent_leaves_questions_alone(conn, norland, asked):
    with pytest.raises(Refused, match="unless the owner asked"):
        apply(conn, [{"op": "delete", "collection": "conflicts", "id": asked["id"]}], "agent")


def test_a_border_never_asks_and_the_later_one_wins():
    a, b, c = ({"polygons": [[[[x, 60], [x + 1, 60], [x, 61], [x, 60]]]]} for x in (5, 6, 7))
    assert merge("places", "border", b, a, c) == Merged(c)


@pytest.mark.parametrize("polygons, why", [
    ([], "at least one ring"), ([[]], "at least one ring"), ([[[[5, 60], [6, 60], [5, 60]]]], "four points"),
    ([[[[5, 60], [6, 60], [6, 61], [5, 61]]]], "ends where it starts"), ([[[[5, 95], [6, 60], [6, 61], [5, 95]]]], "longitude and a latitude"),
    ([[[[5, 60], *[[6, 60]] * 2000, [5, 60]]]], "too many"),
])
def test_a_wrong_border_is_refused(polygons, why):
    with pytest.raises(ValueError, match=why):
        check("places", "border", {"polygons": polygons})
