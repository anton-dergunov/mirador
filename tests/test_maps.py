import hashlib
import json
import os
import shutil
import threading
import time

import invented_map
import pytest
from fastapi.testclient import TestClient
from test_api import app, paired  # noqa: F401

from mirador import maps
from mirador.maps import MapError, Maps

BOX = [5.1, 60.05, 5.2, 60.1]
needs_tool = pytest.mark.skipif(not shutil.which("pmtiles"), reason="pmtiles isn't installed (brew install pmtiles)")


@pytest.fixture(scope="session")
def sources(tmp_path_factory):
    d = tmp_path_factory.mktemp("world")
    return invented_map.world(d / "world.pmtiles"), invented_map.heights(d / "heights.pmtiles")


def cutter(directory, sources) -> Maps:
    return Maps(directory, str(sources[0]), str(sources[1]))


@pytest.fixture
def cutting(app, tmp_path, sources):  # noqa: F811
    """The server with an invented world to cut from."""
    app.state.maps.sources = {"map": str(sources[0]), "heights": str(sources[1])}
    yield app
    app.state.maps.stop()


def settled(m: Maps, seconds=20) -> dict[str, dict]:
    end = time.monotonic() + seconds
    while any(a["waiting"] for a in m.areas.values()):
        assert time.monotonic() < end, "the cuts take too long"
        time.sleep(0.02)
    return m.areas


@needs_tool
def test_an_area_is_cut_with_the_overview_and_served_in_pieces(cutting):
    c = paired(cutting, "iPad")
    size = c.post("/api/maps/estimate", json={"box": BOX}).json()
    assert size["map"] > 0 and size["heights"] > 0 and size["world"] > 0
    area = c.post("/api/maps", json={"name": " Lower   Lakes ", "box": BOX}).json()
    assert area["name"] == "Lower Lakes" and area["waiting"]
    settled(cutting.state.maps)
    world, area = c.get("/api/maps").json()["areas"]
    assert world["id"] == "world" and [f["maxzoom"] for f in world["files"]] == [6]
    assert [(f["part"], f["minzoom"], f["maxzoom"]) for f in area["files"]] == [("map", 7, 14), ("heights", 5, 12)]
    assert area["error"] is None and not area["waiting"] and "progress" not in area
    for f in [*world["files"], *area["files"]]:
        r = c.get(f"/api/maps/files/{f['name']}", headers={"Accept-Encoding": "gzip"})
        assert len(r.content) == f["bytes"] and r.content[:7] == b"PMTiles"
        assert [hashlib.sha256(r.content).hexdigest()] == f["pieces"]
        part = c.get(f"/api/maps/files/{f['name']}", headers={"Range": "bytes=2-6", "Accept-Encoding": "gzip"})
        assert part.status_code == 206 and part.content == b"Tiles"


@needs_tool
def test_the_same_box_is_cut_once(cutting):
    c = paired(cutting, "iPad")
    first = c.post("/api/maps", json={"name": "One", "box": BOX}).json()
    settled(cutting.state.maps)
    again = c.post("/api/maps", json={"name": "Two", "box": [v + 0.00001 for v in BOX]}).json()
    assert again["id"] == first["id"] and not again["waiting"]
    assert len(c.get("/api/maps").json()["areas"]) == 2


@needs_tool
def test_an_update_takes_the_newer_build_and_drops_the_old_file(tmp_path):
    own = tmp_path / "source"
    own.mkdir()
    m = cutter(tmp_path / "maps", (invented_map.world(own / "w.pmtiles"), invented_map.heights(own / "h.pmtiles")))
    os.utime(own / "w.pmtiles", (1_790_000_000, 1_790_000_000))
    os.utime(own / "h.pmtiles", (1_790_000_000, 1_790_000_000))
    id = m.add("Lakes", BOX)["id"]
    old = [f["name"] for f in settled(m)[id]["files"]]
    os.utime(own / "w.pmtiles", (1_795_000_000, 1_795_000_000))
    m._looked = -1e9
    assert not m.update(id)["error"]
    assert [f["name"] for f in m.areas[id]["files"]] == old  # what is there stays until the new one is ready
    new = [f["name"] for f in settled(m)[id]["files"]]
    assert new[0] != old[0] and new[1] == old[1]  # the heights had no newer build
    assert not (tmp_path / "maps" / old[0]).exists() and all((tmp_path / "maps" / n).exists() for n in new)


@needs_tool
def test_a_cut_goes_on_after_a_restart(tmp_path, sources):
    m = cutter(tmp_path, sources)
    m._stopping = True  # the server stops before it gets to it
    m.add("Lakes", BOX)
    (tmp_path / "x-map-20260101.pmtiles.part").write_bytes(b"half")
    again = cutter(tmp_path, sources)
    assert sum(a["waiting"] for a in again.areas.values()) == 2
    again.resume()
    assert all(a["files"] and not a["error"] for a in settled(again).values())
    assert not list(tmp_path.glob("*.part"))


@needs_tool
def test_a_lost_file_is_cut_again(tmp_path, sources):
    m = cutter(tmp_path, sources)
    id = m.add("Lakes", BOX)["id"]
    (tmp_path / settled(m)[id]["files"][0]["name"]).unlink()
    again = cutter(tmp_path, sources)
    assert again.areas[id]["waiting"]
    again.resume()
    assert len(settled(again)[id]["files"]) == 2


@needs_tool
def test_removing_takes_the_files_too(cutting):
    c = paired(cutting, "iPad")
    id = c.post("/api/maps", json={"name": "Lakes", "box": BOX}).json()["id"]
    name = settled(cutting.state.maps)[id]["files"][0]["name"]
    assert c.delete(f"/api/maps/{id}").status_code == 200
    assert c.get(f"/api/maps/files/{name}").status_code == 404
    assert c.delete(f"/api/maps/{id}").status_code == 404
    assert [a["id"] for a in c.get("/api/maps").json()["areas"]] == ["world"]


def slow_tool(directory, script) -> str:
    tool = directory / "tool"
    tool.write_text(f"#!/bin/sh\n{script}\n")
    tool.chmod(0o755)
    return str(tool)


SIZED = 'for a; do [ "$a" = --dry-run ] && { echo "for an archive size of 2.5 MB"; exit 0; }; done\n'


def test_removed_or_stopped_while_it_is_cut(tmp_path, sources):
    m = cutter(tmp_path / "maps", sources)
    m.tool = slow_tool(tmp_path, SIZED + 'printf "fetching chunks  40%% |##   |"; exec sleep 30')
    m.add("Lakes", BOX)
    for _ in range(200):
        if m.areas["world"].get("progress") == 40:
            break
        time.sleep(0.02)
    assert m.areas["world"]["progress"] == 40
    started = time.monotonic()
    m.remove("world")
    while m._cutting == "world":
        time.sleep(0.02)
    m.stop()
    assert time.monotonic() - started < 5
    left = json.loads(next((tmp_path / "maps").glob("*.json")).read_text())
    assert left["waiting"] and left["error"] is None and not list((tmp_path / "maps").glob("*.pmtiles*"))


def test_a_failed_cut_says_so_and_can_be_tried_again(tmp_path, sources):
    m = cutter(tmp_path / "maps", sources)
    m.tool = slow_tool(tmp_path, SIZED + "echo broken; exit 1")
    id = m.add("Lakes", BOX)["id"]
    assert "stopped answering" in settled(m)[id]["error"]
    m.tool = slow_tool(tmp_path, SIZED + 'echo cut > "$3"')
    m.add("Lakes", BOX)
    assert settled(m)[id]["error"] is None and settled(m)["world"]["error"] is None


def test_what_cant_be_cut_is_refused(tmp_path, sources, monkeypatch):
    m = cutter(tmp_path / "maps", sources)
    for box in ([5.2, 60, 5.1, 61], [5, 61, 6, 60], [170, 0, 190, 1], [float("nan"), 0, 1, 1], [0, 0, 1]):
        with pytest.raises(MapError):
            m.estimate(box)
    m.tool = slow_tool(tmp_path, SIZED.replace("2.5 MB", "1.5 GB"))
    with pytest.raises(MapError, match=r"3\.0 GB"):
        m.add("Too large", BOX)
    m.tool = slow_tool(tmp_path, SIZED)
    monkeypatch.setattr(maps, "SPARE", 1e18)
    with pytest.raises(MapError, match="too full"):
        m.add("No room", BOX)
    m.tool = str(tmp_path / "missing")
    with pytest.raises(MapError, match="isn't installed"):
        m.estimate(BOX)
    assert m.areas == {}


def test_a_source_that_doesnt_answer_never_delays_the_list(tmp_path, monkeypatch):
    m, asked, go = Maps(tmp_path), [], threading.Event()

    def never(*a, **k):
        asked.append(a)
        go.wait(10)
        raise maps.httpx.ConnectTimeout("no answer")
    monkeypatch.setattr(maps.httpx, "get", never)
    started = time.monotonic()
    assert all(m.listing()["newest"] is None for _ in range(20))
    assert time.monotonic() - started < 1 and len(asked) <= 1
    go.set()
    with pytest.raises(MapError, match="can't be reached"):
        m.newest()


def test_the_newest_finished_build(tmp_path, monkeypatch):
    names = ["20261213_080001_pt/done", "20261213_080001_pt/tiles.pmtiles", "20261220_080001_pt/done",
             "20261220_080001_pt/tiles.pmtiles", "20261227_080001_pt/tiles.pmtiles"]  # the last one isn't finished

    class Answer:
        text = "\n".join(f"areas/planet/{n}" for n in names) + "\nareas/monaco/20261228_1_pt/done\n"

        def __init__(self):
            self.headers = {"last-modified": "Fri, 11 Sep 2026 14:58:22 GMT"}

        def raise_for_status(self): ...
    monkeypatch.setattr(maps.httpx, "get", lambda *a, **k: Answer())
    monkeypatch.setattr(maps.httpx, "head", lambda *a, **k: Answer())
    found = Maps(tmp_path).newest()
    assert found["map"] == ("https://btrfs.openfreemap.com/areas/planet/20261220_080001_pt/tiles.pmtiles", "20261220")
    assert found["heights"][1] == "20260911"


def test_maps_need_a_token_and_give_nothing_else(app, tmp_path):  # noqa: F811
    c = TestClient(app)
    codes = [c.get("/api/maps"), c.post("/api/maps/estimate", json={"box": BOX}), c.post("/api/maps/world"),
             c.post("/api/maps", json={"name": "x", "box": BOX}), c.get("/api/maps/files/x.pmtiles"),
             c.post("/api/maps/x/update"), c.delete("/api/maps/x")]
    assert [r.status_code for r in codes] == [401] * 7
    c = paired(app, "iPad")
    (tmp_path / "maps").mkdir()
    (tmp_path / "maps" / "secret.json").write_text("{}")
    for name in ("secret.json", "..%2Fdata%2Fmirador.db", "none.pmtiles"):
        assert c.get(f"/api/maps/files/{name}").status_code == 404
