"""Imports that are run again after the notes, the records here, or both have changed."""

import json

import pytest
from test_api import app, paired  # noqa: F401
from test_files import name, picture
from test_plan import Here

from mirador import cli
from mirador.apply import Refused, apply, changes, get, undo
from mirador.importing import record_id, run

ID = lambda key: record_id("notes", key)


def rec(key, collection="places", line="Norland.md:1", **fields):
    return {"key": key, "collection": collection, "from": [line], "fields": fields}


def notes(**castle):
    return [
        rec("norland", name="Norland"),
        rec("lakes", name="Lower Lakes", parentId=ID("norland")),
        rec("castle", name="Harbour Castle", parentId=ID("lakes"),
            **{"summary": "Sea fort.", "rating": 5, "otherNames": ["Slottet"], **castle}),
        rec("castle/visit", "visits", placeId=ID("castle")),
        rec("castle/link", "links", placeId=ID("castle"), url="https://example.org"),
    ]


def edit(conn, key, collection="places", **fields):
    return apply(conn, [{"op": "update", "collection": collection, "id": ID(key), "fields": fields}], "device:iPad")


def delete(conn, key, collection="places", **moved):
    ops = [{"op": "update", "collection": "places", "id": ID(k), "fields": {"parentId": v}} for k, v in moved.items()]
    apply(conn, [*ops, {"op": "delete", "collection": collection, "id": ID(key)}], "device:iPad")


def castle(conn):
    return get(conn, "places", ID("castle"))


def test_everything_comes_in_once(conn):
    dry = run(conn, "notes", notes(), dry_run=True)
    assert (dry["status"], dry["created"]) == ("dry-run", 5) and castle(conn) is None
    first = run(conn, "notes", notes(), "abc123")
    assert first["created"] == 5 and castle(conn)["rating"] == 5
    again = run(conn, "notes", notes(), "abc124")
    assert (again["status"], again["unchanged"], again["change"]) == ("unchanged", 5, None)
    assert len(changes(conn)) == 1 and changes(conn)[0]["author"] == "import:notes"
    row = conn.execute("SELECT * FROM imports WHERE key = 'castle'").fetchone()
    assert row["version"] == "abc124" and json.loads(row["came_from"]) == ["Norland.md:1"]


def test_a_change_in_the_notes_comes_in(conn):
    run(conn, "notes", notes())
    r = run(conn, "notes", [*notes(summary="Sea fort of 1540.", otherNames=None), rec("mill", name="Old Mill")])
    assert (r["created"], r["updated"], r["kept"]) == (1, 1, [])
    assert castle(conn)["summary"] == "Sea fort of 1540." and "otherNames" not in castle(conn)


def test_what_was_changed_here_stays(conn):
    run(conn, "notes", notes())
    edit(conn, "castle", summary="My fort.", rating=4)
    assert run(conn, "notes", notes())["status"] == "unchanged"  # the notes say the same as before: not a word
    r = run(conn, "notes", notes(summary="Sea fort of 1540.", otherNames=["The Fort"]))
    assert castle(conn)["summary"] == "My fort." and castle(conn)["rating"] == 4
    assert castle(conn)["otherNames"] == ["The Fort"]  # another field of the same place still follows the notes
    assert [(k["field"], k["here"], k["notes"]) for k in r["kept"]] == [("summary", "My fort.", "Sea fort of 1540.")]
    assert run(conn, "notes", notes(summary="Sea fort of 1540.", otherNames=["The Fort"]))["kept"] == []  # said once


def test_the_same_change_on_both_sides(conn):
    run(conn, "notes", notes())
    edit(conn, "castle", summary="Sea fort of 1540.")
    r = run(conn, "notes", notes(summary="Sea fort of 1540."))
    assert (r["status"], r["kept"]) == ("unchanged", [])


def test_what_was_deleted_here_stays_deleted(conn):
    run(conn, "notes", notes())
    delete(conn, "castle")
    delete(conn, "lakes")
    r = run(conn, "notes", [*notes(summary="New words."), rec("mill", name="Old Mill", parentId=ID("lakes")),
                            rec("castle/page", "pages", placeId=ID("castle"), title="A day")])
    assert castle(conn)["deleted"] and get(conn, "places", ID("lakes"))["deleted"]
    assert get(conn, "places", ID("mill"))["parentId"] == ID("norland")  # one level up
    assert {(x["key"], x["why"]) for x in r["leftOut"]} == {
        ("castle", "it was deleted here"), ("castle/page", "what it belongs to was deleted here")}


def test_moving_to_an_area_that_was_deleted_here(conn):
    run(conn, "notes", notes())
    delete(conn, "lakes", castle=ID("norland"))
    items = [*notes(), rec("mill", name="Old Mill", parentId=ID("norland"))]
    run(conn, "notes", items)
    items[-1]["fields"]["parentId"] = ID("lakes")
    assert [k["field"] for k in run(conn, "notes", items)["kept"]] == ["parentId"]
    assert get(conn, "places", ID("mill"))["parentId"] == ID("norland")


def test_an_import_that_was_undone_comes_back(conn):
    first = run(conn, "notes", notes())
    undo(conn, first["change"]["id"], "device:iPad")
    assert castle(conn)["deleted"]
    r = run(conn, "notes", notes(summary="New words."))
    assert (r["revived"], r["leftOut"]) == (5, []) and castle(conn)["summary"] == "New words."
    second = run(conn, "notes", notes(summary="Newer words."))
    undo(conn, second["change"]["id"], "device:iPad")
    assert castle(conn)["summary"] == "New words."
    assert run(conn, "notes", notes(summary="Newer words."))["updated"] == 1
    assert castle(conn)["summary"] == "Newer words."


def test_what_is_gone_from_the_notes_stays(conn):
    run(conn, "notes", notes())
    r = run(conn, "notes", notes()[:3])
    assert {x["key"] for x in r["gone"]} == {"castle/visit", "castle/link"}
    assert not get(conn, "visits", ID("castle/visit"))["deleted"]


def test_without_its_memory_it_only_fills_in(conn):
    """After a database was rebuilt from the Git copy, which holds the records alone."""
    run(conn, "notes", notes())
    edit(conn, "castle", summary=None, rating=3)
    conn.execute("DELETE FROM imports")
    r = run(conn, "notes", notes())
    assert castle(conn)["summary"] == "Sea fort." and castle(conn)["rating"] == 3
    assert [k["field"] for k in r["kept"]] == ["rating"] and r["created"] == 0


def test_a_mistake_refuses_everything(conn):
    for bad in (rec("x", name="X", rating=9), rec("norland", name="Twice"), rec("x", "nonsense", name="X"),
                rec("x", name="X", parentId="z" * 15)):
        with pytest.raises(Refused):
            run(conn, "notes", [*notes(), bad])
    assert conn.execute("SELECT COUNT(*) FROM imports").fetchone()[0] == 0 and castle(conn) is None


def test_the_command_brings_pictures(app, tmp_path, monkeypatch, capsys):  # noqa: F811
    api, data = Here(paired(app, "laptop", kind="cli")), picture()
    monkeypatch.setattr(cli, "Api", lambda cfg: api)
    monkeypatch.setattr(cli, "config", dict)
    (tmp_path / "castle.png").write_bytes(data)
    file = tmp_path / "import.json"
    file.write_text(json.dumps({"source": "notes", "version": "abc", "files": {name(data): "castle.png"}, "records": [
        *notes(), rec("castle/picture", "pictures", placeId=ID("castle"), file=name(data))]}))
    cli.main(["import", str(file), "--dry-run"])
    assert "6 new" in capsys.readouterr().out and api.get("/api/files") == []
    cli.main(["import", str(file)])
    assert "1 pictures uploaded" in capsys.readouterr().out and api.get("/api/files") == [name(data)]
    cli.main(["import", str(file)])
    assert "Nothing new" in capsys.readouterr().out
    assert paired(app, "iPad").post("/api/imports", json={"source": "x", "records": []}).status_code == 403
