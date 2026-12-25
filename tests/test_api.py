from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from mirador import auth
from mirador.api import create_app
from mirador.config import Settings


@pytest.fixture
def app(tmp_path):
    s = Settings(data=tmp_path / "data", files=tmp_path / "files", snapshots=tmp_path / "snapshots",
                 backup_work=tmp_path / "backup", maps=tmp_path / "maps", jobs=False)
    return create_app(s)


def paired(app, name, kind="app") -> TestClient:
    code = auth.add_device(app.state.conn, name, kind)["code"]
    c = TestClient(app)
    r = c.post("/api/pair", json={"code": code})
    assert r.status_code == 200, r.text
    c.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return c


def test_health_is_open(app):
    assert TestClient(app).get("/health").json()["ok"] is True


def test_everything_else_needs_a_token(app):
    c = TestClient(app)
    assert c.get("/api/status").status_code == 401
    c.headers["Authorization"] = "Bearer nonsense"
    assert c.get("/api/records").status_code == 401


def test_a_code_works_once_and_typed_loosely(app):
    code = auth.add_device(app.state.conn, "iPad")["code"]
    c = TestClient(app)
    loose = code[:3].lower() + "-" + code[3:].lower()
    r = c.post("/api/pair", json={"code": loose})
    assert r.status_code == 200 and r.json()["device"]["name"] == "iPad"
    assert "mirador=" in r.headers["set-cookie"]
    assert c.post("/api/pair", json={"code": code}).status_code == 403


def test_the_cookie_signs_in_too(app):
    code = auth.add_device(app.state.conn, "Phone")["code"]
    c = TestClient(app, base_url="https://testserver")
    c.post("/api/pair", json={"code": code})
    assert c.get("/api/status").status_code == 200


def test_wrong_codes_are_limited(app):
    c = TestClient(app)
    for _ in range(20):
        assert c.post("/api/pair", json={"code": "WRONG1"}).status_code == 403
    assert c.post("/api/pair", json={"code": "WRONG1"}).status_code == 429


def test_the_author_comes_from_the_token(app):
    c = paired(app, "iPad")
    r = c.post("/api/changes", json={"ops": [{"op": "create", "collection": "places", "fields": {"name": "Norland"}}]})
    assert r.status_code == 200 and r.json()["author"] == "device:iPad"
    assert c.post("/api/changes", json={"ops": [], "author": "agent"}).status_code == 400


def test_the_command_line_writes_as_agent(app):
    c = paired(app, "laptop", kind="cli")
    r = c.post("/api/changes", json={"ops": [{"op": "create", "collection": "places",
                                              "fields": {"name": "Norland", "state": "proposed"}}]})
    assert r.json()["author"] == "agent"
    pid = r.json()["records"][0]["id"]
    r = c.post("/api/changes", json={"ops": [{"op": "update", "collection": "places", "id": pid,
                                              "fields": {"rating": 5}}]})
    assert r.status_code == 422 and "unless the owner asked" in r.json()["reason"]
    r = c.post("/api/changes", json={"ops": [{"op": "update", "collection": "places", "id": pid,
                                              "fields": {"rating": 5}}], "ownerAsked": True})
    assert r.status_code == 200
    r = c.post("/api/changes", json={"ops": [{"op": "create", "collection": "places", "fields": {"name": "x"}}],
                                     "author": "import:uk"})
    assert r.json()["author"] == "import:uk"
    assert c.post("/api/changes", json={"ops": [], "author": "device:iPad"}).status_code == 400


def test_records_since_a_revision(app):
    c = paired(app, "iPad")
    c.post("/api/changes", json={"ops": [{"op": "create", "collection": "places", "fields": {"name": "A"}}]})
    c.post("/api/changes", json={"ops": [{"op": "create", "collection": "places", "fields": {"name": "B"}}]})
    body = c.get("/api/records", params={"since": 1}).json()
    assert body["revision"] == 2 and [p["name"] for p in body["records"]["places"]] == ["B"]
    assert len(c.get("/api/records").json()["records"]["places"]) == 2


def test_refusal_names_the_operation(app):
    c = paired(app, "iPad")
    r = c.post("/api/changes", json={"ops": [
        {"op": "create", "collection": "places", "fields": {"name": "A"}},
        {"op": "create", "collection": "places", "fields": {"name": ""}},
    ]})
    assert r.status_code == 422
    assert r.json()["index"] == 1 and r.json()["status"] == "refused"


def test_undo_history_and_export(app):
    c = paired(app, "iPad")
    r = c.post("/api/changes", json={"ops": [{"op": "create", "collection": "places", "id": "norland00000000",
                                              "fields": {"name": "Norland"}}]}).json()
    r2 = c.post("/api/changes", json={"ops": [{"op": "update", "collection": "places", "id": "norland00000000",
                                               "fields": {"note": "Long summers."}}]}).json()
    assert c.post(f"/api/changes/{r2['id']}/undo", json={"dryRun": True}).json()["status"] == "dry-run"
    u = c.post(f"/api/changes/{r2['id']}/undo", json={}).json()
    assert u["undoes"] == r2["id"]
    h = c.get("/api/history/places/norland00000000").json()
    assert [e["field"] for e in h if e["field"] == "note"] == ["note", "note"]
    ex = c.get("/api/export").json()
    assert ex["records"]["places"][0]["name"] == "Norland" and ex["revision"] == 3
    assert c.get(f"/api/changes/{r['id']}").json()["id"] == r["id"]
    assert len(c.get("/api/changes").json()) == 3


def test_devices_and_revoking(app):
    laptop = paired(app, "laptop", kind="cli")
    code = laptop.post("/api/devices", json={"name": "Phone"}).json()["code"]
    phone = TestClient(app)
    token = phone.post("/api/pair", json={"code": code}).json()["token"]
    phone.headers["Authorization"] = f"Bearer {token}"
    assert phone.get("/api/status").status_code == 200
    names = [d["name"] for d in laptop.get("/api/devices").json()]
    assert names == ["laptop", "Phone"]
    assert laptop.delete("/api/devices/Phone").status_code == 200
    assert phone.get("/api/status").status_code == 401


def test_status_and_manual_snapshot(app):
    c = paired(app, "laptop", kind="cli")
    snap = c.post("/api/snapshots").json()
    assert snap["kind"] == "manual"
    s = c.get("/api/status").json()
    assert s["lastSnapshot"]["name"] == snap["name"] and s["schemaVersion"] == 1
    assert c.post("/api/backup").status_code == 409


def test_the_map_key_is_for_signed_in_devices(tmp_path):
    s = Settings(data=tmp_path / "data", files=tmp_path / "files", snapshots=tmp_path / "snapshots",
                 backup_work=tmp_path / "backup", maps=tmp_path / "maps", jobs=False, protomaps_key="invented-key-123")
    app = create_app(s)
    assert TestClient(app).get("/api/map").status_code == 401
    assert paired(app, "iPad").get("/api/map").json() == {"protomapsKey": "invented-key-123"}


def test_without_a_key_the_map_has_only_openfreemap(app):
    assert paired(app, "iPad").get("/api/map").json() == {"protomapsKey": None}


def test_the_content_policy_is_one_line_from_its_file():
    """The app's build takes its checksum from the same text (web/vite.config.ts), so the two must agree (D63)."""
    from mirador import api
    text = (Path(api.__file__).parent / "policy.txt").read_text(encoding="utf-8")
    assert api.CSP == "; ".join(text.strip().split("\n"))
    assert all(line and line == line.strip() and ";" not in line for line in text.strip().split("\n"))


def test_the_content_policy_lets_the_map_services_and_the_search_in():
    from mirador.api import CSP
    connect = next(p for p in CSP.split(";") if p.strip().startswith("connect-src")).split()
    assert {"'self'", "https://tiles.openfreemap.org", "https://api.protomaps.com", "https://tiles.mapterhorn.com", "https://photon.komoot.io"} == set(connect[1:])
    assert "script-src" not in CSP and "'unsafe-eval'" not in CSP
