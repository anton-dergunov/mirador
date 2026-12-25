"""The round trip with a device, over HTTP."""

import sqlite3

import pytest
from fastapi.testclient import TestClient
from test_api import paired

from mirador import apply as apply_mod
from mirador import db, snapshots
from mirador.api import create_app
from mirador.config import Settings

LAKES = "lakes0000000000"


@pytest.fixture
def settings(tmp_path):
    web = tmp_path / "dist"
    (web / "assets").mkdir(parents=True)
    (web / "index.html").write_text("<!doctype html><title>Mirador</title>")
    (web / "assets" / "app-1a2b.js").write_text("1")
    (tmp_path / "secret").write_text("no")
    return Settings(data=tmp_path / "data", files=tmp_path / "files", snapshots=tmp_path / "snapshots",
                    backup_work=tmp_path / "backup", maps=tmp_path / "maps", jobs=False, web=web)


@pytest.fixture
def app(settings):
    return create_app(settings)


class Dev:
    def __init__(self, app, name):
        self.http, self.dataset, self.cursor, self.n, self.name = paired(app, name), None, 0, 0, name

    def change(self, *ops, id=None):
        self.n += 1
        return {"id": id or f"{self.name}-change-{self.n}", "at": "2026-12-20T10:00:00.000Z", "ops": list(ops)}

    def send(self, *changes, **body):
        return self.http.post("/api/sync", json={"schemaVersion": 1, "datasetId": self.dataset, "cursor": self.cursor,
                                                 "changes": list(changes), **body})

    def sync(self, *changes):
        r = self.send(*changes)
        assert r.status_code == 200, r.text
        out = r.json()
        self.dataset, self.cursor = out["datasetId"], out["cursor"]
        return out


def create(id, **fields):
    return {"op": "create", "collection": "places", "id": id, "fields": fields}


def note(old, new, id=LAKES):
    return {"op": "update", "collection": "places", "id": id, "fields": {"note": {"old": old, "new": new}}}


def test_one_round_trip(app):
    a, b = Dev(app, "iPad"), Dev(app, "Phone")
    out = a.sync(a.change(create(LAKES, name="Lower Lakes")))
    assert out["results"] == [{"id": "iPad-change-1", "status": "applied", "conflicts": []}]
    assert out["cursor"] == 1 and out["device"] == "iPad"
    assert [p["name"] for p in out["records"]["places"]] == ["Lower Lakes"]
    assert b.sync()["records"]["places"][0]["editedBy"] == "device:iPad"
    assert b.sync()["records"] == {}


def test_a_conflict_reaches_both_devices(app):
    a, b = Dev(app, "iPad"), Dev(app, "Phone")
    a.sync(a.change(create(LAKES, name="Lower Lakes")))
    b.sync()
    a.sync(a.change(note(None, "A")))
    out = b.sync(b.change(note(None, "B"), id="b-offline-1"))
    [q] = out["records"]["conflicts"]
    assert out["results"] == [{"id": "b-offline-1", "status": "partly", "conflicts": [q["id"]]}]
    assert out["records"]["places"][0]["note"] == "A"
    assert a.sync()["records"]["conflicts"] == [q]


def test_one_bad_change_does_not_block_the_rest(app):
    a = Dev(app, "iPad")
    out = a.sync(a.change(create(LAKES, name="Lower Lakes")), a.change(create("x" * 15, name="")), {"id": "short"},
                 "nonsense", a.change({"op": "update", "collection": "places", "id": LAKES, "fields": {"note": "x"}}),
                 a.change(note(None, "fine")))
    assert [r["status"] for r in out["results"]] == ["applied", *["refused"] * 4, "applied"]
    assert "at least 1 character" in out["results"][1]["reason"] and out["results"][1]["code"] == "invalid"
    assert out["records"]["places"][0]["note"] == "fine"


def test_a_bug_in_one_change_does_not_block_the_rest(app, monkeypatch):
    a, real = Dev(app, "iPad"), apply_mod._merge_op

    def broken(ch, op, before):
        if op["id"] == "x" * 15:
            raise RuntimeError("a bug")
        real(ch, op, before)
    monkeypatch.setattr(apply_mod, "_merge_op", broken)
    out = a.sync(a.change(create("x" * 15, name="x")), a.change(create(LAKES, name="Lower Lakes")))
    assert [(r["status"], r.get("code")) for r in out["results"]] == [("refused", "error"), ("applied", None)]


def test_a_full_disk_refuses_nothing(app, monkeypatch):
    a = Dev(app, "iPad")

    def full(*_):
        raise sqlite3.OperationalError("database or disk is full")
    monkeypatch.setattr(apply_mod, "_merge_op", full)
    with pytest.raises(sqlite3.OperationalError):
        a.send(a.change(create(LAKES, name="Lower Lakes")))


def test_an_outdated_app(app):
    a = Dev(app, "iPad")
    r = a.send(a.change(create(LAKES, name="Lower Lakes")), schemaVersion=0)
    assert r.status_code == 409 and r.json()["code"] == "schema"
    assert a.sync()["records"] == {}


def test_a_restored_server(app, settings):
    a = Dev(app, "iPad")
    a.sync(a.change(create(LAKES, name="Lower Lakes")))
    snap = snapshots.take(app.state.conn, settings.snapshots, "manual")
    old = a.dataset
    a.sync(a.change(note(None, "after the snapshot")))
    app.state.conn.close()
    snapshots.restore(settings.db_path, settings.snapshots, snap["name"])
    c = a.http.headers["Authorization"]
    a.http = TestClient(create_app(settings), headers={"Authorization": c})
    r = a.send(a.change(note("after the snapshot", "waiting")))
    assert r.status_code == 409
    body = r.json()
    assert body["code"] == "dataset" and body["datasetId"] != old
    assert (body["restored"]["datasetId"], body["restored"]["revision"]) == (old, 1)
    everything = a.http.get("/api/records").json()
    assert "note" not in everything["records"]["places"][0] and everything["restored"] == body["restored"]


def test_a_cursor_ahead_of_the_server(app):
    a = Dev(app, "iPad")
    a.sync()
    a.cursor = 7
    assert a.send().json()["code"] == "dataset"


def test_only_app_devices_sync(app):
    c = paired(app, "laptop", kind="cli")
    assert c.post("/api/sync", json={"schemaVersion": 1}).status_code == 403
    assert TestClient(app).post("/api/sync", json={}).status_code == 401
    assert Dev(app, "iPad").send(cursor="x").status_code == 422


def test_an_outdated_edit_through_the_api_is_a_409(app):
    c = paired(app, "laptop", kind="cli")
    c.post("/api/changes", json={"ops": [create(LAKES, name="Lower Lakes", note="now")], "author": "import"})
    r = c.post("/api/changes", json={"ops": [{"op": "update", "collection": "places", "id": LAKES,
                                              "fields": {"note": "x"}, "old": {"note": "before"}}]})
    assert r.status_code == 409 and r.json()["code"] == "stale" and r.json()["details"]["present"] == "now"


def test_the_app_is_served(app):
    c = TestClient(app)
    for path in ("/", "/pair?code=ABC123"):
        r = c.get(path)
        assert r.status_code == 200 and "Mirador" in r.text and r.headers["cache-control"] == "no-cache"
        assert "default-src 'self'" in r.headers["content-security-policy"]
        # The text editor adds its styles while running. Scripts must never get the same freedom.
        rules = dict(x.strip().split(" ", 1) for x in r.headers["content-security-policy"].split(";") if " " in x.strip())
        assert "'unsafe-inline'" in rules["style-src"] and "unsafe" not in rules.get("script-src", rules["default-src"])
    assert "immutable" in c.get("/assets/app-1a2b.js").headers["cache-control"]
    for path in ("/nothing", "/api/nothing", "/..%2fsecret", "/%2e%2e/secret", "/assets"):
        assert c.get(path).status_code == 404, path


def test_restores_say_where_they_came_from(conn, norland, tmp_path):
    snap = snapshots.take(conn, tmp_path / "s", "manual")
    path = tmp_path / "other.db"
    out = snapshots.restore(path, tmp_path / "s", snap["name"])
    assert '"revision": 1' in db.get_meta(db.connect(path), "restored") and out["previousDatasetId"]
