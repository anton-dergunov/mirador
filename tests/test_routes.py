"""Route files: reading, the light copy, and what several files are together. All of them are invented."""

import hashlib
import io
import json
import math
import zipfile
from dataclasses import replace
from itertools import pairwise

import invented_map
import pytest
from PIL import Image
from test_api import app, paired  # noqa: F401

from mirador import backup, db, files, heights, routes
from mirador.api import create_app
from mirador.apply import apply
from mirador.heights import SIZE, HeightError, Heights

KM = 1 / 111.195  # degrees of latitude in a kilometre


def straight(start=60.0, km=10.0, lon=5.0, step=0.5, height=None):
    """Points due north. `height` gives metres for the kilometre."""
    n = round(km / step)
    return [(lon, start + i * step * KM, height and height(i * step)) for i in range(n + 1)]


def gpx(*lines, kind="trk", extra="", ns=' xmlns="http://www.topografix.com/GPX/1/1"'):
    def one(p, tag):
        return f'<{tag} lat="{p[1]:.6f}" lon="{p[0]:.6f}">' + ("" if p[2] is None else f"<ele>{p[2]}</ele>") + f"</{tag}>"
    body = ""
    for name, *segments in lines:
        inside = ("".join("<trkseg>" + "".join(one(p, "trkpt") for p in s) + "</trkseg>" for s in segments) if kind == "trk"
                  else "".join(one(p, "rtept") for s in segments for p in s))
        body += f"<{kind}><name>{name}</name>{inside}</{kind}>"
    return f'<?xml version="1.0"?>\n<gpx version="1.1" creator="invented"{ns}>{extra}{body}</gpx>'.encode()


def coords(points):
    return " ".join(f"{x:.6f},{y:.6f}" + ("" if z is None else f",{z}") for x, y, z in points)


def kml(inside):
    return (f'<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">'
            f"<Document><name>Map</name>{inside}</Document></kml>").encode()


def placemark(name, inside):
    return f"<Placemark><name>{name}</name>{inside}</Placemark>"


def line_string(points):
    return f"<LineString><coordinates>\n{coords(points)}\n</coordinates></LineString>"


def kmz(**parts):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in parts.items():
            z.writestr(name.replace("_", "."), data)
    return out.getvalue()


def light(data, heights=None):
    return json.loads(routes.packed(data, heights)[0])


def name(data):
    return hashlib.sha256(data).hexdigest()


# --- reading ------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("kind", ["trk", "rte"])
def test_tracks_and_routes_are_read_alike(kind):
    out = light(gpx(("Mill Path", straight(height=lambda k: 100 + 20 * k)), kind=kind))
    (x,) = out["lines"]
    assert (x["name"], x["km"], x["up"]) == ("Mill Path", 10.0, 200)
    assert x["segments"] == [[[5.0, 60.0, 100], [5.0, pytest.approx(60.089932), 300]]]  # straight: two points say it all


def test_kml_and_kmz_say_the_same_as_gpx():
    points = straight(height=lambda k: 50 * (k % 4))
    data = kml(placemark("Mill Path", line_string(points)))
    want = light(gpx(("Mill Path", points)))["lines"]
    assert light(data)["lines"] == want
    assert light(kmz(doc_kml=data, icon_png=b"x"))["lines"] == want
    assert [routes.TYPES[routes.read(d)[0]] for d in (data, kmz(doc_kml=data))] == [routes.TYPES["kml"], routes.TYPES["kmz"]]


def test_a_recording_in_kml():
    points = "".join(f"<when>2026-05-01T10:00:00Z</when><gx:coord>5.0 {60 + i / 100} {i * 30}</gx:coord>" for i in range(5))
    out = light(kml(placemark("Ride", f"<gx:MultiTrack><gx:Track>{points}</gx:Track><gx:Track>{points}</gx:Track></gx:MultiTrack>")))
    assert [len(s) for s in out["lines"][0]["segments"]] == [2, 2]


def test_a_map_with_folders_pins_and_areas():
    area = "<Polygon><outerBoundaryIs><LinearRing><coordinates>5,60 6,60 6,61 5,60</coordinates></LinearRing></outerBoundaryIs></Polygon>"
    pin = "<Point><coordinates>5.01,60.02,0</coordinates></Point>"
    out = light(kml(f"<Folder><name>Day</name>{placemark('One', line_string(straight()))}{placemark('Hut', pin)}</Folder>"
                    f"<Folder>{placemark('Park', area)}{placemark('Two', line_string(straight(61)))}</Folder>"))
    assert [x["name"] for x in out["lines"]] == ["One", "Two"]
    assert out["named"] == [{"name": "Hut", "at": [5.01, 60.02]}]


def test_a_pause_doesnt_count():
    a, b = straight(60, 3), straight(60.5, 2)
    (x,) = light(gpx(("With a ferry", a, b)))["lines"]
    assert x["km"] == 5.0 and len(x["segments"]) == 2


def test_the_same_line_twice_is_one():
    points = straight()
    both = gpx(("Path", points)).replace(b"</gpx>", b"") + gpx(("Path", points), kind="rte").split(b">", 2)[2]
    assert len(light(both)["lines"]) == 1


def test_heights():
    def up(*heights):
        return light(gpx(("x", [(5, 60 + i / 100, h) for i, h in enumerate(heights)])))["lines"][0]["up"]
    assert up(100, 105, 99, 104, 100) == 0  # noise
    assert up(100, 160, 120, 180) == 120
    assert up(0.0, 0.0, 0.0) is None  # a device without heights writes zeros
    assert up(None, None, 100) is None
    assert up(100, None, 200, 300) == 200


def test_what_else_is_in_the_file_is_left_out():
    extra = ('<metadata><author><link href="https://example.org/write-to-me"/></author><link href="https://example.org/mill"/>'
             '<time>2026-05-01T10:00:00Z</time></metadata><wpt lat="60.01" lon="5"><name>Water</name></wpt><wpt lat="60" lon="5"/>')
    out = light(gpx(("Path", straight()), extra=extra))
    assert out["source"] == "https://example.org/mill" and out["named"] == [{"name": "Water", "at": [5.0, 60.01]}]
    assert "2026" not in json.dumps(out)
    front = gpx(("Path", straight()), extra='<metadata><link href="https://example.org"/></metadata>')
    assert light(front)["source"] is None


def test_older_and_careless_files():
    old = gpx(("Path", straight()), ns=' xmlns="http://www.topografix.com/GPX/1/0"')
    bare = gpx(("Path", straight()), ns="")
    assert light(old)["lines"] == light(bare)["lines"] == light(b"\xef\xbb\xbf" + bare)["lines"]
    broken = gpx(("Path", straight())).replace(b"</trkseg>", b'<trkpt lat="x" lon="5"/><trkpt lat="99" lon="5"/></trkseg>')
    assert light(broken)["lines"][0]["km"] == 10.0
    wide = gpx(("Пусть", straight())).decode().replace('<?xml version="1.0"?>', '<?xml version="1.0" encoding="UTF-16"?>')
    assert light(wide.encode("utf-16"))["lines"][0]["name"] == "Пусть"


BOMB = b"""<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;">]><gpx><trk><name>&b;</name></trk></gpx>"""
OUTSIDE = b"""<?xml version="1.0"?><!DOCTYPE gpx [<!ENTITY a SYSTEM "file:///etc/passwd">]><gpx><trk><name>&a;</name></trk></gpx>"""


@pytest.mark.parametrize("data,why", [
    (gpx(("Path", straight()))[:-30], "broken"), (BOMB, "broken"), (OUTSIDE, "broken"), (b"<gpx", "broken"),
    (b"<svg xmlns='http://www.w3.org/2000/svg'/>", "only GPX, KML and KMZ"), (gpx(), "no line"),
    (gpx(("One point", straight(km=0))), "no line"), (kmz(readme_txt=b"x"), "no KML"), (kmz(doc_kml=kml(""))[:-40], "archive"),
    (kml("<NetworkLink><Link><href>https://example.org/map.kml</href></Link></NetworkLink>"), "links to a map"),
    (kml(placemark("Park", "<Polygon><LinearRing><coordinates>5,60 6,60 6,61 5,60</coordinates></LinearRing></Polygon>")), "only areas"),
    (b"<TrainingCenterDatabase/>", "TCX"), (b"\x0e\x10\x00\x00\x00\x00\x00\x00.FIT\x00\x00", "FIT")])
def test_what_cant_be_read_says_why(data, why):
    assert routes.looks_like_one(data)
    with pytest.raises(routes.RouteError, match=why):
        routes.packed(data)


def test_an_archive_that_grows(monkeypatch):
    monkeypatch.setattr(routes, "MAX_UNPACKED", 100_000)
    with pytest.raises(routes.RouteError, match="unpacked"):
        routes.packed(kmz(doc_kml=b" " * 200_000))


def test_too_many_points(monkeypatch):
    monkeypatch.setattr(routes, "MAX_POINTS", 10)
    for data in (gpx(("x", straight())), kml(placemark("x", line_string(straight())))):
        with pytest.raises(routes.RouteError, match="more than 10 points"):
            routes.packed(data)


def test_the_light_line_stays_close():
    from math import cos, radians, sin
    points = [(5 + i / 5000 + sin(i / 9) / 4000, 60 + sin(i / 40) / 100, 200 + 90 * sin(i / 60)) for i in range(5000)]
    few = routes.thin(points)
    assert len(few) < len(points) / 3 and few[0] == points[0] and few[-1] == points[-1]
    wide = cos(radians(60)) * 111_320

    def off(p, a, b):
        x, y, z = ((p[0] - a[0]) * wide / 3, (p[1] - a[1]) * 110_540 / 3, (p[2] - a[2]) / 5)
        u, v, w = ((b[0] - a[0]) * wide / 3, (b[1] - a[1]) * 110_540 / 3, (b[2] - a[2]) / 5)
        t = min(1, max(0, (x * u + y * v + z * w) / (u * u + v * v + w * w)))
        return ((x - t * u) ** 2 + (y - t * v) ** 2 + (z - t * w) ** 2) ** 0.5
    at = [points.index(p) for p in few]
    assert max(off(points[i], points[a], points[b]) for a, b in pairwise(at) for i in range(a, b)) < 1.01


# --- what files are together --------------------------------------------------------------------------------


def together(*named, how=None):
    return routes.arrange([(name(d), n, light(d)) for n, d in named], how)


def names(out):
    return [[p.get("name") for p in v["parts"]] for v in out["variants"]]


def test_files_that_follow_each_other_are_stages():
    days = [(f"{n}.gpx", gpx((f"Long Trail {i}: {n} to {m}", straight(60 + 10 * KM * i))))
            for i, (n, m) in enumerate([("Zell", "Mill"), ("Mill", "Abbey"), ("Abbey", "Quay"), ("Quay", "End")])]
    out = together(*days)  # sorted by their names, they would start at the abbey
    assert names(out) == [["Zell to Mill", "Mill to Abbey", "Abbey to Quay", "Quay to End"]]
    assert out["variants"][0]["name"] is None and out["variants"][0]["start"] == [5.0, 60.0]
    assert names(together(*days[:1], *days[2:])) == [["Zell to Mill", "Abbey to Quay", "Quay to End"]]  # one is missing
    whole = ("whole.gpx", gpx(("All in one", straight(60, 40))))
    assert [v["name"] for v in together(*days, whole)["variants"]] == [None, "All in one"]
    whole = ("whole.gpx", gpx(("With a start elsewhere", straight(59.95, 50, 5.1))))
    assert [v["name"] for v in together(*days, whole)["variants"]] == [None, "With a start elsewhere"]
    assert len(together(*days, how="variants")["variants"]) == 4


def test_the_names_of_stages():
    machine = [(f"XYZ-Day-{i}-Runner.gpx", gpx((f"app-Running-2026-08-1{i}T06-00-00Z", straight(60 + 10 * KM * i)))) for i in (1, 2)]
    assert names(together(*machine)) == [["Day 1", "Day 2"]]
    files = [(f"Day {i} {n}.gpx", gpx((f"Ride {n[:3]}", straight(60 + 10 * KM * i)))) for i, n in [(1, "Mill to Abbey"), (2, "Abbey to Quay")]]
    assert names(together(*files)) == [["Mill to Abbey", "Abbey to Quay"]]
    plain = [(f"day-{i}.gpx", gpx((n, straight(60 + 10 * KM * i)))) for i, n in [(1, "To the hut"), (2, "Over the pass")]]
    assert names(together(*plain)) == [["To the hut", "Over the pass"]]  # the files only have a number


def test_whole_trails_are_variants():
    def loop(lon):
        return straight(60, 20, lon) + [(lon + 0.01, y, z) for _, y, z in reversed(straight(60, 20, lon))]
    out = together(("a.gpx", gpx(("By Ann", loop(5)))), ("b.gpx", gpx(("By Ben", loop(5.001)))))
    assert [v["name"] for v in out["variants"]] == ["By Ann", "By Ben"]
    # Two people's files of one path, both from its start to its end.
    out = together(("a.gpx", gpx(("By Ann", straight()))), ("b.gpx", gpx(("By Ben", straight()))))
    assert len(out["variants"]) == 2 and out["twice"] == []


def test_both_formats_of_one_route():
    points = straight()
    out = together(("path.kml", kml(placemark("Path", line_string(points)))), ("path.gpx", gpx(("Path", points))))
    assert out["twice"] == ["path.kml"] and [p["file"] for v in out["variants"] for p in v["parts"]] == [name(gpx(("Path", points)))]


def test_detours_in_one_file():
    main = straight(60, 20)
    aside = [main[4], (5.05, 60.03, None), main[10]]
    (v,) = together(("wall.gpx", gpx(("The Wall", main), ("By the river", aside), kind="rte")))["variants"]
    assert v["name"] == "The Wall"
    assert [(p.get("name"), p["line"], p.get("detour")) for p in v["parts"]] == [(None, 0, None), ("By the river", 1, True)]


def test_a_file_with_the_whole_and_its_days():
    days = [(f"Day {i + 1}", straight(60 + 10 * KM * i)) for i in range(3)]
    out = together(("all.gpx", gpx(("All of it", straight(60, 30)), *days)))
    assert [len(v["parts"]) for v in out["variants"]] == [1, 3]
    (only,) = together(("days.gpx", gpx(*days)))["variants"]
    assert [p["line"] for p in only["parts"]] == [0, 1, 2]


# --- on the terrain -----------------------------------------------------------------------------------------


@pytest.fixture(scope="module")
def hills(tmp_path_factory):
    return Heights(str(invented_map.heights(tmp_path_factory.mktemp("hills") / "heights.pmtiles")))


def slope(tile):
    """Ground that rises to the north by 100 m in each tile of the finest zoom, and the same on coarser ones."""
    z, _, y = tile
    im = Image.new("RGB", (SIZE, SIZE))
    for row in range(SIZE):
        metres = 32768 + 3000 - 100 * ((y + (row + 0.5) / SIZE) * 2 ** (12 - z) - 1200)
        im.paste((int(metres // 256), int(metres % 256), int(metres * 256 % 256)), (0, row, SIZE, row + 1))
    out = io.BytesIO()
    im.save(out, "WEBP", lossless=True)
    return out.getvalue()


def test_the_height_of_a_spot(hills):
    # Every tile of the invented map has a round hill of 800 m in its middle.
    n = 2**12
    x, y = int((5.2 + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(60.1))) / math.pi) / 2 * n)
    lon = (x + 0.5) / n * 360 - 180

    def lat(at):
        return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + at) / n))))
    top, half, foot = hills.of([(lon, lat(0.5)), (lon, lat(0.75)), (lon, lat(0.999))])
    assert top == pytest.approx(795, abs=10) and half == pytest.approx(400, abs=15) and foot == pytest.approx(0, abs=15)


def test_the_terrain_counts_and_not_the_file(hills):
    def line(height):
        return gpx(("Over the hills", straight(60.05, 8, 5.2, 0.4, height)))
    without, wrong = light(line(None), hills), light(line(lambda k: 3000 + 40 * k), hills)
    assert without["lines"] == wrong["lines"] and without["heights"] == "terrain" and without["lines"][0]["up"] > 300
    assert light(line(None))["heights"] is None and light(line(lambda k: 40 * k))["heights"] == "file"


def test_a_file_with_few_points_gets_the_hills_between_them(hills):
    (few,) = light(gpx(("Two points", [(5.2, 60.05, None), (5.2, 60.05 + 8 * KM, None)])), hills)["lines"]
    (many,) = light(gpx(("Many points", straight(60.05, 8, 5.2, 0.05))), hills)["lines"]
    points = few["segments"][0]
    assert len(points) > 10 and few["km"] == many["km"] == 8.0 and few["up"] == pytest.approx(many["up"], rel=0.02)
    assert {p[0] for p in points} == {5.2} and [p[1] for p in points] == sorted(p[1] for p in points)
    assert max(p[2] for p in points) - min(p[2] for p in points) > 200


def test_climb_on_even_ground():
    ground = Heights(get=slope)
    (north,) = light(gpx(("Up", straight(60, 10))), ground)["lines"]
    (south,) = light(gpx(("Down", straight(60, 10)[::-1])), ground)["lines"]
    a, b = north["segments"][0][0][2], north["segments"][0][-1][2]
    assert north["up"] == pytest.approx(b - a, abs=6) and b - a > 150 and south["up"] == 0
    # What lies between two segments doesn't count, as with the length.
    (pause,) = light(gpx(("Lift", straight(60, 2), straight(60.2, 2))), ground)["lines"]
    assert pause["up"] == pytest.approx(2 * north["up"] * 0.2, abs=12) and len(pause["segments"]) == 2


def test_a_long_route_takes_coarser_tiles():
    asked = []
    ground = Heights(get=lambda t: asked.append(t))
    with pytest.raises(HeightError, match="any part"):
        ground.of([(lon / 10, 60) for lon in range(-1000, 1000)])
    assert {t[0] for t in asked} == {8} and len(asked) <= heights.MOST


def test_the_sea_is_at_zero():
    first = []
    ground = Heights(get=lambda t: slope(t) if first in ([], [t]) and not first.extend([t] if not first else []) else None)
    here, sea = ground.of([(5, 60), (6, 60)])
    assert here > 100 and sea == 0


def test_a_service_that_fails_is_left_alone(monkeypatch):
    asked = []

    def broken(t):
        asked.append(t)
        raise OSError("gone")
    ground = Heights(get=broken)
    for _ in range(2):
        with pytest.raises(HeightError):
            ground.of([(5, 60)])
    assert len(asked) == 1
    monkeypatch.setattr(ground, "_until", 0)
    with pytest.raises(HeightError):
        ground.of([(5, 60)])
    assert len(asked) == 2


def test_heights_of_the_file_only_until_the_terrain_is_there(tmp_path, hills):
    data = gpx(("Over the hills", straight(60.05, 8, 5.2, 0.4, lambda k: 40 * k)))
    (tmp_path / name(data)).write_bytes(data)
    (tmp_path / "view").mkdir()
    old = tmp_path / "view" / f"{name(data)}.route1.json"
    old.write_text("{}")
    first, final = files.light(tmp_path, name(data), Heights("nowhere.pmtiles"))
    assert not final and json.loads(first)["heights"] == "file" and list((tmp_path / "view").iterdir()) == [old]
    then, final = files.light(tmp_path, name(data), hills)
    assert final and json.loads(then)["heights"] == "terrain" and not old.exists()
    assert files.light(tmp_path, name(data)) == (then, True)


# --- stored, served and backed up ---------------------------------------------------------------------------


def test_a_route_file_is_kept_and_a_light_copy_served(app, hills, tmp_path):  # noqa: F811
    app = create_app(replace(app.state.settings, data=tmp_path / "data2", height_source=hills.source))
    c, data = paired(app, "laptop", kind="cli"), gpx(("Mill Path", straight()))
    url = f"/api/files/{name(data)}"
    r = c.put(url, content=data)
    assert r.json() == {"checksum": name(data), "type": "application/gpx+xml", "size": len(data), "width": None, "height": None}
    assert c.get(url).content == data
    assert not (app.state.settings.files / "view").exists()  # nothing is measured while a file is stored
    r = c.get(f"{url}/route")
    assert r.json()["lines"][0]["name"] == "Mill Path" and "immutable" in r.headers["cache-control"]
    assert c.get(f"{url}/view").status_code == 400
    assert c.get("/api/files").json() == [name(data)] and c.get("/api/files?sizes=1").json() == {}
    # An older database was restored, and the copies are gone: they are in no backup.
    app.state.conn.execute("DELETE FROM files")
    for f in (app.state.settings.files / "view").iterdir():
        f.unlink()
    assert c.get(f"{url}/route").json()["lines"][0]["km"] == 10.0 and c.get("/api/files?sizes=1").json() == {}


def test_without_the_terrain_a_light_copy_is_not_for_good(app):  # noqa: F811
    c, data = paired(app, "laptop", kind="cli"), gpx(("Mill Path", straight(height=lambda k: 20 * k)))
    c.put(f"/api/files/{name(data)}", content=data)
    r = c.get(f"/api/files/{name(data)}/route")
    assert r.json()["heights"] == "file" and r.json()["lines"][0]["up"] == 200 and r.headers["cache-control"] == "no-store"
    assert not (app.state.settings.files / "view").exists()


def test_what_cant_be_used_is_refused(app):  # noqa: F811
    c, data = paired(app, "laptop", kind="cli"), b"<TrainingCenterDatabase/>"
    r = c.put(f"/api/files/{name(data)}", content=data)
    assert r.status_code == 400 and "TCX" in r.text and c.get("/api/files").json() == []
    assert c.get(f"/api/files/{'0' * 64}/route").status_code == 404


def test_arranging_uploaded_files(app):  # noqa: F811
    c, days = paired(app, "laptop", kind="cli"), [gpx((f"Day {i}", straight(60 + 10 * KM * i))) for i in range(2)]
    for d in days:
        c.put(f"/api/files/{name(d)}", content=d)
    asked = {"files": [{"checksum": name(d), "name": f"{i}.gpx"} for i, d in enumerate(days)]}
    (v,) = c.post("/api/routes/arrange", json=asked).json()["variants"]
    assert [p["file"] for p in v["parts"]] == [name(d) for d in days]
    assert len(c.post("/api/routes/arrange", json={**asked, "how": "variants"}).json()["variants"]) == 2
    assert c.post("/api/routes/arrange", json={"files": []}).status_code == 422


def test_a_backup_holds_every_file_of_a_route(conn, norland, tmp_path):
    days = [gpx((f"Day {i}", straight(60 + 10 * KM * i))) for i in range(2)]
    for d in days:
        files.store(conn, tmp_path / "files", name(d), d)
    parts = [{"file": name(d), "distanceKm": 10.0} for d in days]
    apply(conn, [{"op": "create", "collection": "routes", "fields": {"placeId": norland["lakes"], "parts": parts}}], author="device:x")
    tree = backup.tree(conn, tmp_path / "files")
    assert set(tree.blobs) == {f"files/{name(d)}" for d in days} and tree.missing == 0
    out = tmp_path / "tree"
    backup._write(out, tree)
    backup.rebuild(out, tmp_path / "again.db", tmp_path / "files2")
    again = db.connect(tmp_path / "again.db")
    assert files.about(again, tmp_path / "files2", name(days[0]))["type"] == "application/gpx+xml"
    assert json.loads(files.light(tmp_path / "files2", name(days[0]))[0])["lines"][0]["km"] == 10.0
    again.close()


def test_a_route_needs_a_line(conn, norland):
    from mirador.apply import Refused
    with pytest.raises(Refused):
        apply(conn, [{"op": "create", "collection": "routes", "fields": {"placeId": norland["lakes"], "parts": []}}], author="device:x")
