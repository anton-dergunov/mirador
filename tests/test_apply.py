import json
import sqlite3

import pytest

from mirador import db
from mirador.apply import Refused, apply, changes, get, history, records, undo


def place(conn, id):
    return get(conn, "places", id)


def test_create_sets_server_fields(conn, norland):
    p = place(conn, norland["castle"])
    assert p["revision"] == 1
    assert p["editedBy"] == "import"
    assert p["createdAt"] == p["editedAt"]
    assert db.dataset(conn)["revision"] == 1


def test_one_change_one_revision(conn, norland):
    r = apply(conn, [
        {"op": "update", "collection": "places", "id": norland["castle"], "fields": {"note": "Go for the garden."}},
        {"op": "update", "collection": "places", "id": norland["museum"], "fields": {"summary": "Tin mining."}},
    ], author="device:ipad")
    assert r["revision"] == 2
    assert place(conn, norland["castle"])["revision"] == 2
    assert place(conn, norland["museum"])["revision"] == 2
    assert place(conn, norland["lakes"])["revision"] == 1
    assert [x["id"] for x in records(conn, since=1)] == sorted([norland["castle"], norland["museum"]])


def test_server_fields_cant_be_set(conn, norland):
    with pytest.raises(Refused, match="revision"):
        apply(conn, [{"op": "update", "collection": "places", "id": norland["castle"], "fields": {"revision": 9}}],
              author="device:ipad")


def test_ids_are_made_when_missing(conn):
    r = apply(conn, [{"op": "create", "collection": "places", "fields": {"name": "Elsewhere"}}], author="device:x")
    new = r["records"][0]["id"]
    assert len(new) == 15 and place(conn, new)["name"] == "Elsewhere"


def test_all_or_nothing(conn, norland):
    with pytest.raises(Refused) as e:
        apply(conn, [
            {"op": "update", "collection": "places", "id": norland["castle"], "fields": {"note": "fine"}},
            {"op": "update", "collection": "places", "id": norland["museum"], "fields": {"rating": 7}},
        ], author="device:ipad")
    assert e.value.index == 1
    assert "rating" in e.value.reason
    assert "note" not in place(conn, norland["castle"])
    assert db.dataset(conn)["revision"] == 1


def test_removing_a_field_with_none(conn, norland):
    apply(conn, [{"op": "update", "collection": "places", "id": norland["lakes"], "fields": {"note": None}}],
          author="device:ipad")
    assert "note" not in place(conn, norland["lakes"])


def test_references_must_exist(conn, norland):
    with pytest.raises(Refused, match="doesn't exist"):
        apply(conn, [{"op": "create", "collection": "places", "fields": {"name": "x", "parentId": "z" * 15}}],
              author="device:ipad")
    with pytest.raises(Refused, match="doesn't exist"):
        apply(conn, [{"op": "create", "collection": "visits", "fields": {"placeId": "z" * 15}}], author="device:x")


def test_references_within_the_same_change(conn):
    apply(conn, [
        {"op": "create", "collection": "places", "id": "child0000000000", "fields": {"name": "Old Mill",
                                                                                      "parentId": "area00000000000"}},
        {"op": "create", "collection": "places", "id": "area00000000000", "fields": {"name": "Lower Lakes"}},
    ], author="device:ipad")
    assert place(conn, "child0000000000")["parentId"] == "area00000000000"


def test_nothing_inside_itself(conn, norland):
    with pytest.raises(Refused, match="inside itself"):
        apply(conn, [{"op": "update", "collection": "places", "id": norland["norland"],
                      "fields": {"parentId": norland["castle"]}}], author="device:ipad")
    with pytest.raises(Refused, match="inside itself"):
        apply(conn, [{"op": "update", "collection": "places", "id": norland["norland"],
                      "fields": {"parentId": norland["norland"]}}], author="device:ipad")


def test_trip_item_parent_in_the_same_trip(conn):
    apply(conn, [
        {"op": "create", "collection": "trips", "id": "tripa0000000000", "fields": {"name": "A"}},
        {"op": "create", "collection": "trips", "id": "tripb0000000000", "fields": {"name": "B"}},
        {"op": "create", "collection": "tripItems", "id": "itema0000000000",
         "fields": {"tripId": "tripa0000000000", "kind": "day", "day": 1}},
    ], author="device:ipad")
    with pytest.raises(Refused, match="another trip"):
        apply(conn, [{"op": "create", "collection": "tripItems", "fields": {
            "tripId": "tripb0000000000", "parentId": "itema0000000000", "kind": "item", "text": "Leave home"}}],
            author="device:ipad")


def test_deleting_an_area_with_places_in_it(conn, norland):
    with pytest.raises(Refused, match="still holds"):
        apply(conn, [{"op": "delete", "collection": "places", "id": norland["capital"]}], author="device:ipad")
    apply(conn, [
        {"op": "update", "collection": "places", "id": norland["castle"], "fields": {"parentId": norland["norland"]}},
        {"op": "update", "collection": "places", "id": norland["museum"], "fields": {"parentId": norland["norland"]}},
        {"op": "delete", "collection": "places", "id": norland["capital"]},
    ], author="device:ipad")
    assert place(conn, norland["capital"])["deleted"] is True


def test_records_are_never_erased(conn, norland):
    apply(conn, [{"op": "delete", "collection": "places", "id": norland["museum"]}], author="device:ipad")
    p = place(conn, norland["museum"])
    assert p["deleted"] and p["name"] == "The Tin Museum"
    with pytest.raises(Refused, match="deleted"):
        apply(conn, [{"op": "create", "collection": "places", "fields": {"name": "x", "parentId": norland["museum"]}}],
              author="device:ipad")


def test_old_value_mismatch_is_refused(conn, norland):
    with pytest.raises(Refused, match="changed since"):
        apply(conn, [{"op": "update", "collection": "places", "id": norland["lakes"], "fields": {"note": "x"},
                      "old": {"note": "Something else."}}], author="device:ipad")
    apply(conn, [{"op": "update", "collection": "places", "id": norland["lakes"], "fields": {"note": "x"},
                  "old": {"note": "Best by car."}}], author="device:ipad")


def test_one_setting_per_key(conn):
    apply(conn, [{"op": "create", "collection": "settings", "fields": {"key": "groupAbove", "value": 12}}],
          author="device:ipad")
    with pytest.raises(Refused, match="exists already"):
        apply(conn, [{"op": "create", "collection": "settings", "fields": {"key": "groupAbove", "value": 8}}],
              author="device:phone")


def test_dry_run_writes_nothing(conn, norland):
    r = apply(conn, [{"op": "update", "collection": "places", "id": norland["castle"], "fields": {"note": "x"}}],
              author="device:ipad", dry_run=True)
    assert r["status"] == "dry-run"
    assert r["records"][0]["fields"] == {"note": {"before": None, "after": "x"}}
    assert "note" not in place(conn, norland["castle"])
    assert db.dataset(conn)["revision"] == 1
    assert len(changes(conn)) == 1


def test_a_change_sent_twice_is_applied_once(conn, norland):
    op = [{"op": "update", "collection": "places", "id": norland["castle"], "fields": {"note": "x"}}]
    first = apply(conn, op, author="device:ipad", change_id="change000000001")
    again = apply(conn, op, author="device:ipad", change_id="change000000001")
    assert again["repeated"] and again["revision"] == first["revision"]
    assert db.dataset(conn)["revision"] == 2


def test_nothing_to_change_is_refused(conn, norland):
    with pytest.raises(Refused, match="nothing would change"):
        apply(conn, [{"op": "update", "collection": "places", "id": norland["lakes"],
                      "fields": {"note": "Best by car."}}], author="device:ipad")


# --- the agent rule --------------------------------------------------------------------------------------------


@pytest.mark.parametrize("op", [
    {"op": "update", "collection": "places", "id": "harbourcastle00", "fields": {"rating": 3}},
    {"op": "update", "collection": "places", "id": "harbourcastle00", "fields": {"rating": None}},
    {"op": "update", "collection": "places", "id": "harbourcastle00", "fields": {"state": "rejected"}},
    {"op": "delete", "collection": "places", "id": "tinmuseum000000"},
    {"op": "create", "collection": "visits", "fields": {"placeId": "harbourcastle00"}},
    {"op": "create", "collection": "places", "fields": {"name": "x", "rating": 4, "state": "proposed"}},
    {"op": "create", "collection": "places", "fields": {"name": "x"}},
    {"op": "update", "collection": "places", "id": "harbourcastle00", "fields": {"state": "proposed"}},
])
def test_an_agent_is_refused_what_is_the_owners(conn, norland, op):
    with pytest.raises(Refused, match="unless the owner asked"):
        apply(conn, [op], author="agent")
    apply(conn, [op], author="agent", owner_asked=True)


def test_an_agent_may_propose_and_fill_in(conn, norland):
    apply(conn, [
        {"op": "create", "collection": "places", "fields": {"name": "Glass Village", "parentId": norland["lakes"],
                                                            "state": "proposed", "stateReason": "In two articles"}},
        {"op": "update", "collection": "places", "id": norland["museum"],
         "fields": {"summary": "Tin mining since 1700.", "facts": {"price": {"text": "8 EUR"}}}},
    ], author="agent")


def test_the_rule_is_recorded(conn, norland):
    r = apply(conn, [{"op": "update", "collection": "places", "id": norland["castle"], "fields": {"rating": 4}}],
              author="agent", owner_asked=True, message="The owner said four stars")
    assert changes(conn, limit=1)[0]["ownerAsked"] is True
    assert r["ownerAsked"] is True


def test_an_agent_cant_accept_what_it_proposed(conn, norland):
    mill = {"op": "create", "collection": "places", "id": "oldmill00000000",
            "fields": {"name": "Old Mill", "state": "proposed"}}
    apply(conn, [mill], author="agent")
    accept = {"op": "update", "collection": "places", "id": "oldmill00000000", "fields": {"state": None}}
    with pytest.raises(Refused, match="doesn't accept"):
        apply(conn, [accept], author="agent")
    apply(conn, [accept], author="device:ipad")


# --- what was seen ---------------------------------------------------------------------------------------------


def seen(conn, id, revision, **fields):
    return apply(conn, [{"op": "update", "collection": "places", "id": id, "fields": fields, "seen": revision}], "agent")


def test_a_field_changed_since_it_was_seen_is_refused(conn, norland):
    then = 1
    apply(conn, [{"op": "update", "collection": "places", "id": norland["lakes"], "fields": {"note": "By train."}}],
          author="device:ipad")
    with pytest.raises(Refused) as e:
        seen(conn, norland["lakes"], then, note="By boat.")
    assert e.value.code == "stale" and e.value.details["changedBy"] == "device:ipad"
    seen(conn, norland["lakes"], then, summary="Three lakes.")  # another field doesn't matter
    seen(conn, norland["lakes"], 2, note="By boat.")


def test_a_change_undone_since_doesnt_count(conn, norland):
    r = seen(conn, norland["lakes"], 1, note="By boat.")
    undo(conn, r["id"], author="agent")
    seen(conn, norland["lakes"], 1, note="By bus.")


def test_only_the_touched_facts_count(conn, norland):
    seen(conn, norland["museum"], 1, facts={"price": {"text": "8 EUR"}})
    seen(conn, norland["museum"], 1, facts={"price": {"text": "8 EUR"}, "opening": {"text": "daily"}})
    with pytest.raises(Refused, match="has changed since"):
        seen(conn, norland["museum"], 1, facts={"price": {"text": "9 EUR"}, "opening": {"text": "daily"}})


def test_a_revision_that_isnt_there_is_refused(conn, norland):
    with pytest.raises(Refused, match="the newest is 1"):
        seen(conn, norland["lakes"], 7, note="x")


# --- undo and history ------------------------------------------------------------------------------------------


def test_undo_puts_back_the_values(conn, norland):
    r = apply(conn, [{"op": "update", "collection": "places", "id": norland["lakes"],
                      "fields": {"note": "By train is fine.", "summary": "Lakes."}}], author="device:ipad")
    u = undo(conn, r["id"], author="device:phone")
    p = place(conn, norland["lakes"])
    assert p["note"] == "Best by car." and "summary" not in p
    assert u["undoes"] == r["id"] and u["skipped"] == []


def test_undo_leaves_a_field_changed_since(conn, norland):
    r = apply(conn, [{"op": "update", "collection": "places", "id": norland["lakes"],
                      "fields": {"note": "A", "summary": "B"}}], author="device:ipad")
    apply(conn, [{"op": "update", "collection": "places", "id": norland["lakes"], "fields": {"note": "C"}}],
          author="device:phone")
    u = undo(conn, r["id"], author="device:ipad")
    p = place(conn, norland["lakes"])
    assert p["note"] == "C" and "summary" not in p
    assert u["skipped"] == [{"collection": "places", "id": norland["lakes"], "field": "note",
                             "reason": "changed since"}]


def test_undo_a_create_and_a_delete(conn, norland):
    r = apply(conn, [{"op": "create", "collection": "places", "fields": {"name": "Old Mill"}}], author="device:ipad")
    new = r["records"][0]["id"]
    undo(conn, r["id"], author="device:ipad")
    assert place(conn, new)["deleted"]
    d = apply(conn, [{"op": "delete", "collection": "places", "id": norland["museum"]}], author="device:ipad")
    undo(conn, d["id"], author="device:ipad")
    assert not place(conn, norland["museum"])["deleted"]


def test_undo_moves_back_and_undeletes_an_area(conn, norland):
    r = apply(conn, [
        {"op": "update", "collection": "places", "id": norland["castle"], "fields": {"parentId": norland["norland"]}},
        {"op": "update", "collection": "places", "id": norland["museum"], "fields": {"parentId": norland["norland"]}},
        {"op": "delete", "collection": "places", "id": norland["capital"]},
    ], author="device:ipad")
    undo(conn, r["id"], author="device:ipad")
    assert not place(conn, norland["capital"])["deleted"]
    assert place(conn, norland["castle"])["parentId"] == norland["capital"]


def test_undo_by_revision_number_and_undo_of_undo(conn, norland):
    r = apply(conn, [{"op": "update", "collection": "places", "id": norland["lakes"], "fields": {"note": "A"}}],
              author="device:ipad")
    u = undo(conn, str(r["revision"]), author="device:ipad")
    undo(conn, u["id"], author="device:ipad")
    assert place(conn, norland["lakes"])["note"] == "A"


def test_an_agent_may_undo_its_own_create(conn, norland):
    r = apply(conn, [{"op": "create", "collection": "places", "fields": {"name": "Glass Village",
                                                                         "state": "proposed"}}], author="agent")
    undo(conn, r["id"], author="agent")
    assert place(conn, r["records"][0]["id"])["deleted"]


def test_an_agent_may_not_undo_the_owners_rating(conn, norland):
    r = apply(conn, [{"op": "update", "collection": "places", "id": norland["castle"], "fields": {"rating": 3}}],
              author="device:ipad")
    with pytest.raises(Refused, match="unless the owner asked"):
        undo(conn, r["id"], author="agent")


def test_history_of_a_place(conn, norland):
    apply(conn, [{"op": "update", "collection": "places", "id": norland["castle"], "fields": {"rating": 4}}],
          author="device:ipad", message="less than I thought")
    apply(conn, [{"op": "create", "collection": "links", "id": "link00000000000",
                  "fields": {"placeId": norland["castle"], "url": "https://example.org/castle"}}],
          author="device:phone")
    h = history(conn, "places", norland["castle"])
    ratings = [e for e in h if e["field"] == "rating"]
    assert [(e["before"], e["after"]) for e in ratings] == [(None, 5), (5, 4)]
    assert ratings[1]["message"] == "less than I thought"
    linked = [e for e in h if e.get("id") == "link00000000000"]
    assert linked and linked[0]["field"] == "placeId"


def test_a_database_of_the_first_version_moves_on(tmp_path):
    """Its changes are copied by position, because a column had another name. What was done before can be undone."""
    path = tmp_path / "old.db"
    old = sqlite3.connect(path, isolation_level=None)
    for stmt in db._statements(db.MIGRATIONS[0].replace("owner_asked", "asked_before")):
        old.execute(stmt)
    old.execute("PRAGMA user_version = 1")
    result = {"id": "c1", "records": [{"op": "update", "collection": "places", "id": "tinmuseum000000",
                                       "fields": {"note": {"before": None, "after": "Go."}}}]}
    old.execute("INSERT INTO dataset VALUES (1, 'd', 1, 1, 'then')")
    old.execute("INSERT INTO records VALUES ('places', 'tinmuseum000000', 1, 0, ?)",
                (json.dumps({"id": "tinmuseum000000", "name": "The Tin Museum", "note": "Go."}),))
    old.execute("INSERT INTO changes VALUES (1, 'c1', 'then', 'agent', NULL, 1, NULL, 1, ?)", (json.dumps(result),))
    old.execute("INSERT INTO change_fields VALUES (1, 'places', 'tinmuseum000000', 'note', 'null', '\"Go.\"')")
    old.close()

    conn = db.connect(path)
    assert conn.execute("SELECT owner_asked FROM changes").fetchone()[0] == 1
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    undo(conn, "c1", author="device:ipad")
    assert "note" not in place(conn, "tinmuseum000000")
    assert len(changes(conn)) == 2
    conn.close()
