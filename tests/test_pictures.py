"""Finding pictures. The sources are played: no test asks the internet."""

import hashlib
import io
import json
import socket
import time

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from test_api import app, paired  # noqa: F401

from mirador import fetch as fetching
from mirador import files, pictures
from mirador.fetch import Fetch, FetchError, Guarded
from mirador.pictures import Asked, Candidate, Folder, Internet, Pictures


def photo(size=(1600, 1200), kind="JPEG", seed=3, **save) -> bytes:
    """Something with shapes in it, so that two of them can be told apart."""
    small = Image.new("RGB", (8, 6))
    small.putdata([((i * seed * 37) % 256, (i * i * seed) % 256, (i * 91 + seed * 50) % 256) for i in range(48)])
    out = io.BytesIO()
    small.resize(size, Image.Resampling.BICUBIC).save(out, kind, **save)
    return out.getvalue()


def opened(data: bytes) -> Image.Image:
    return Image.open(io.BytesIO(data))


# --- sizes


def test_a_copy_for_devices(app, monkeypatch):  # noqa: F811
    c, folder = paired(app, "pad"), app.state.settings.files
    turned = Image.Exif()
    turned[0x0112] = 6
    big, small = photo((2400, 1800), exif=turned), photo((500, 300), "PNG")
    names = [hashlib.sha256(d).hexdigest() for d in (big, small)]
    about = [c.put(f"/api/files/{n}", content=d).json() for n, d in zip(names, (big, small), strict=True)]
    assert [(a["width"], a["height"]) for a in about] == [(1800, 2400), (500, 300)]  # as one sees them
    r = c.get(f"/api/files/{names[0]}/view")
    assert r.headers["content-type"] == "image/webp" and "immutable" in r.headers["cache-control"]
    assert opened(r.content).size == (600, 800)
    assert c.get(f"/api/files/{names[0]}").content == big  # the original stays as it is
    assert c.get(f"/api/files/{names[1]}/view").content == small  # small enough already
    monkeypatch.setattr(files, "shrink", lambda *a: pytest.fail("the copy is made once"))
    assert c.get(f"/api/files/{names[0]}/view").status_code == 200
    assert c.get("/api/files").json() == sorted(names)  # copies are nobody's originals
    assert c.get("/api/files?sizes=1").json() == {names[0]: [1800, 2400], names[1]: [500, 300]}
    assert [p.name for p in (folder / "view").iterdir()] == [f"{names[0]}.webp"]
    assert c.get(f"/api/files/{'0' * 64}/view").status_code == 404
    assert TestClient(app).get(f"/api/files/{names[0]}/view").status_code == 401


def test_shrinking():
    assert opened(files.shrink(photo((300, 200)))).size == (300, 200)  # never enlarged
    see_through = io.BytesIO()
    Image.new("RGBA", (1000, 500), (9, 9, 9, 0)).save(see_through, "PNG")
    assert opened(files.shrink(see_through.getvalue())).mode == "RGBA"
    assert opened(files.shrink(photo((1000, 900), "AVIF"))).size == (800, 720)
    with pytest.raises(files.FileError):
        files.shrink(b"<html>")


def test_a_picture_that_is_too_large_to_unpack(monkeypatch, tmp_path):
    monkeypatch.setattr(files, "MAX_PIXELS", 1_000_000)
    data = photo((1200, 1000), "PNG")
    with pytest.raises(files.FileError, match="too large"):
        files.shrink(data)
    assert opened(files.shrink(photo((1200, 1000)))).size == (800, 667)  # a JPEG is unpacked in a smaller size
    (tmp_path / "x").write_bytes(data)
    about = {"checksum": "x", "type": "image/png", "width": 1200, "height": 1000}
    assert files.view(tmp_path, about) == (tmp_path / "x", "image/png")  # the original has to do


# --- fetching


def net(answers, seen=None):
    """The internet: address -> (status, headers, body)."""
    def handle(request: httpx.Request) -> httpx.Response:
        host = request.headers["host"]
        if seen is not None:
            seen.append((request.url.host, host, request.extensions.get("sni_hostname")))
        status, headers, body = answers[f"{request.url.scheme}://{host}{request.url.path}"]
        return httpx.Response(status, headers=headers, content=body)
    return httpx.MockTransport(handle)


def resolves(monkeypatch, names):
    def look_up(host, *_, **__):
        if host not in names:
            raise socket.gaierror("no such name")
        return [(None, None, None, "", (a, 0)) for a in names[host]]
    monkeypatch.setattr(socket, "getaddrinfo", look_up)


def test_only_the_internet_is_fetched(monkeypatch):
    resolves(monkeypatch, {"good.test": ["93.184.216.34"], "home.test": ["192.168.1.5"], "both.test": ["93.184.216.34", "10.0.0.1"],
                           "tail.test": ["100.101.102.103"], "loop.test": ["::1"], "mapped.test": ["::ffff:127.0.0.1"],
                           "meta.test": ["169.254.169.254"]})
    seen = []
    fetch = Fetch(Guarded(net({"https://good.test/a.jpg": (200, {"content-type": "image/jpeg"}, b"abc"),
                               "https://good.test/away": (302, {"location": "http://home.test/admin"}, b""),
                               "https://good.test/on": (302, {"location": "/a.jpg"}, b"")}, seen)))
    got = fetch("https://good.test/a.jpg")
    assert (got.data, got.type) == (b"abc", "image/jpeg")
    assert seen == [("93.184.216.34", "good.test", "good.test")]  # connects to what was checked, and says the name
    assert fetch("https://good.test/on").url == "https://good.test/a.jpg"
    seen.clear()
    for url in ("http://home.test/", "http://both.test/", "http://tail.test/", "http://loop.test/", "http://mapped.test/",
                "http://meta.test/", "https://good.test:8443/", "https://unknown.test/", "ftp://good.test/a.jpg"):
        with pytest.raises(FetchError):
            fetch(url)
    assert seen == []
    with pytest.raises(FetchError, match="isn't on the internet"):
        fetch("https://good.test/away")  # a redirect is checked like any address
    assert len(seen) == 1


def test_an_address_in_numbers_is_checked_too():
    for host in ("127.0.0.1", "10.1.2.3", "100.64.0.1", "[::1]", "0.0.0.0"):
        with pytest.raises(FetchError):
            Fetch(Guarded(net({})))(f"http://{host}/")


def test_what_is_too_large_or_refused():
    fetch = Fetch(net({"https://a.test/big": (200, {}, b"x" * 2000), "https://a.test/no": (403, {}, b"")}))
    with pytest.raises(FetchError, match="too large"):
        fetch("https://a.test/big", limit=1000)
    with pytest.raises(FetchError, match="403"):
        fetch("https://a.test/no")


def test_wikimedia_is_left_alone_after_a_refusal(monkeypatch):
    monkeypatch.setattr(fetching, "GAP", 0)
    monkeypatch.setattr(time, "sleep", lambda s: None)
    asked = []

    def handle(request):
        asked.append(1)
        return httpx.Response(429)
    fetch = Fetch(httpx.MockTransport(handle))
    for _ in range(3):
        with pytest.raises(FetchError):
            fetch.json("https://commons.test/api", {})
    assert len(asked) == 2  # once more at once, and then not for a while


def test_a_long_wait_is_respected(monkeypatch):
    monkeypatch.setattr(time, "sleep", lambda s: None)
    asked = []
    fetch = Fetch(httpx.MockTransport(lambda r: (asked.append(1), httpx.Response(429, headers={"retry-after": "50"}))[1]))
    with pytest.raises(FetchError):
        fetch.json("https://commons.test/api", {})
    assert len(asked) == 1 and 45 < fetch.resting - time.monotonic() <= 50


def test_only_wikimedia_learns_the_contact():
    told = {}

    def handle(request):
        told[request.url.host] = request.headers["user-agent"]
        leads = request.url.host == "en.wikipedia.org"
        return httpx.Response(302, headers={"location": "https://other.test/"}) if leads else httpx.Response(200)
    fetch = Fetch(httpx.MockTransport(handle), contact="owner@example.org")
    for host in ("en.wikipedia.org", "upload.wikimedia.org", "notwikimedia.org"):
        fetch(f"https://{host}/")
    assert {h for h, agent in told.items() if "owner@example.org" in agent} == {"en.wikipedia.org", "upload.wikimedia.org"}
    assert set(told) == {"en.wikipedia.org", "upload.wikimedia.org", "notwikimedia.org", "other.test"}


def test_too_busy_is_asked_again(monkeypatch):
    monkeypatch.setattr(time, "sleep", lambda s: None)
    answers = [{"error": {"code": "cirrussearch-too-busy-error"}}] * 2 + [{"query": {}}]
    fetch = Fetch(httpx.MockTransport(lambda r: httpx.Response(200, json=answers.pop(0))))
    assert fetch.json("https://commons.test/api", {}) == {"query": {}}


# --- the sources


def info(name, w=3000, h=2000, **more):
    base = "https://upload.wikimedia.org/wikipedia/commons"
    return {"title": f"File:{name}", "imageinfo": [{
        "width": w, "height": h, "mime": "image/jpeg", "url": f"{base}/a/ab/{name}?utm=1",
        "thumburl": f"{base}/thumb/a/ab/{name}/1280px-{name}?utm=1",
        "descriptionurl": f"https://commons.wikimedia.org/wiki/File:{name}",
        "extmetadata": {"Artist": {"value": '<a href="//x">Jo  Doe</a>'}, "LicenseShortName": {"value": "CC BY 4.0"}}}], **more}


class Played(Internet):
    """The sources with answers of our own: a part of the address -> what it says."""

    def __init__(self, answers, web=()):
        def handle(request):
            for part, said in answers.items():
                if part in str(request.url):
                    return httpx.Response(200, **(said if isinstance(said, dict) and "content" in said else {"json": said}))
            return httpx.Response(404)
        super().__init__(Fetch(httpx.MockTransport(handle)), lambda text: list(web))


def test_commons_and_wikipedia():
    pages = [info("Second.jpg", index=2), info("First.jpg", index=1), {**info("Plan.svg", index=3)}]
    pages[2]["imageinfo"][0]["mime"] = "image/svg+xml"
    thumb = {"source": "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Old_Mill.jpg/1280px-Old_Mill.jpg?x=1"}
    wiki = {"query": {"pages": [
        {"title": "Old Mill", "index": 1, "pageimage": "Old_Mill.jpg", "thumbnail": thumb},
        {"title": "Norland", "index": 2, "pageimage": "Norland.jpg", "thumbnail": thumb},
        {"title": "Old Mill (film)", "index": 3}]}}
    p = Played({"en.wikipedia.org": wiki, "titles=File%3AOld_Mill.jpg": {"query": {"pages": [info("Old_Mill.jpg")]}},
                "generator=search": {"query": {"pages": pages}}})
    q = Asked("Old Mill, Norland", [])
    first, second = p.commons(q)
    assert [first.title, second.title] == ["First", "Second"]
    assert first.url == "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/First.jpg/1280px-First.jpg"
    assert first.preview.endswith("/500px-First.jpg") and first.credit == "Jo Doe, CC BY 4.0"
    (only,) = p.wikipedia(q)  # a film without a picture and the country are left out
    assert (only.source, only.page) == ("Wikipedia", "https://commons.wikimedia.org/wiki/File:Old_Mill.jpg")


def test_the_places_own_site():
    page = b"""<html><head><title>x</title><meta property="og:title" content="The Old &amp; Mill">
      <meta property='og:image' content='/img/mill.jpg'><meta property="og:image:width" content="1200"></head>"""
    p = Played({"mill.test/visit": {"content": page, "headers": {"content-type": "text/html; charset=utf-8"}}})
    links = [("https://social.test/mill", "social"), ("https://en.wikipedia.org/wiki/Mill", "article"),
             ("https://gone.test/", None), ("https://www.mill.test/visit", "official")]
    (c,) = p.own(Asked("Old Mill", links))
    assert (c.url, c.source, c.title, c.width) == ("https://www.mill.test/img/mill.jpg", "mill.test", "The Old & Mill", 1200)
    with pytest.raises(FetchError):
        p.own(Asked("Old Mill", links[2:3]))


def test_the_web_search_is_asked_once():
    found = [{"image": f"https://a.test/{i}.jpg", "thumbnail": f"https://t.test/{i}", "url": "https://www.a.test/page",
              "title": f"<b>{i}</b>", "width": 900, "height": "600"} for i in range(20)]
    p, asked = Played({}), []
    p.images = lambda text: asked.append(text) or found
    rounds = [[c.title for c in p.web(Asked("Mill", [], None, r))] for r in range(4)]
    assert [len(r) for r in rounds] == [8, 8, 4, 0] and rounds[1][0] == "8" and asked == ["Mill"]


class Sources:
    def __init__(self, fetch=None, **lists):
        self.lists, self.fetch = lists, fetch

    def sources(self, q):
        return self.lists


def some(source, *names, width=900, preview=None):
    return [Candidate(f"https://{source}.test/{n}", preview or f"https://{source}.test/{n}", "https://page.test/", source, n,
                      width, width * 2 // 3) for n in names]


def test_sources_take_turns_and_one_may_fail():
    def fails(q):
        raise RuntimeError("anything")
    p = Pictures(source=Sources(a=lambda q: some("a", "1", "2") + some("b", "1"), b=lambda q: some("b", "1", "2"), bad=fails,
                                small=lambda q: some("s", "tiny", width=200)))
    r = p.search(Asked("Mill", []))
    assert [(c["source"], c["title"]) for c in r["found"]] == [("a", "1"), ("b", "1"), ("a", "2"), ("b", "2"), ("s", "tiny")]
    assert r["failed"] == ["bad"] and r["more"]


def test_a_slow_source_comes_with_the_next_round(monkeypatch):
    monkeypatch.setattr(pictures, "SOON", 0.05)

    def slow(q):
        time.sleep(0.3)
        return some("slow", f"round {q.round}")
    p = Pictures(source=Sources(fast=lambda q: some("fast", f"{q.round}"), slow=slow))
    r = p.search(Asked("Mill", []))
    assert [c["source"] for c in r["found"]] == ["fast"] and r["failed"] == []
    time.sleep(0.4)
    assert "round 0" in [c["title"] for c in p.search(Asked("Mill", [], None, 1))["found"]]


def test_the_same_photo_in_a_better_size_comes_first(tmp_path):
    has = {"other": photo(seed=5), "same": photo((1600, 1200)), "third": photo(seed=11)}
    p = Pictures(source=Sources(lambda url, **_: pictures.Got(has[url.rpartition("/")[2]], "", url), a=lambda q: some("a", *has)))
    mine = tmp_path / "mine"
    mine.write_bytes(photo((320, 240), "WEBP"))
    r = p.search(Asked("Mill", []), like=mine)["found"]
    assert [(c["title"], c["same"]) for c in r] == [("same", True), ("other", False), ("third", False)]


def test_taking_falls_back_to_the_preview():
    def fetch(url, **_):
        if url.endswith("/full"):
            raise FetchError("a.test doesn't hand it out (403)")
        return pictures.Got(photo((474, 300)), "image/jpeg", url)
    p = Pictures(source=Sources(fetch, a=lambda q: some("a", "full", preview="https://t.test/x")))
    got = p.take(p.search(Asked("Mill", []))["found"][0]["id"])
    assert opened(got["data"]).size == (474, 300) and got["source"] == "https://page.test/"
    with pytest.raises(FetchError) as e:
        p.take("unknown")
    assert e.value.status == 404


# --- from a device


def test_looking_and_taking(app, tmp_path):  # noqa: F811
    folder = tmp_path / "net"
    folder.mkdir()
    (folder / "a.jpg").write_bytes(photo())
    (folder / "b.png").write_bytes(photo((640, 480), "PNG", 5))
    (folder / "c broken.jpg").write_bytes(b"nothing")
    (folder / "page.html").write_text('<meta property="og:image" content="b.png">')
    (folder / "bare.html").write_text("<p>no picture</p>")
    app.state.pictures.source = Folder(folder)
    c = paired(app, "pad")
    r = c.post("/api/pictures/search", json={"text": "Mill", "links": [{"url": "https://x.test/", "kind": None}], "at": [60, 5]})
    a, _, broken = r.json()["found"]
    assert (a["title"], a["width"], a["source"]) == ("a", 1600, "pictures.test") and "url" not in a
    r = c.get(f"/api/pictures/preview/{a['id']}")
    assert opened(r.content).size == (480, 360) and "default-src 'none'" in r.headers["content-security-policy"]
    got = c.post("/api/pictures/take", json={"id": a["id"]}).json()
    assert (got["type"], got["width"], got["height"], got["credit"]) == ("image/webp", 800, 600, "Somebody")
    assert got["source"] == "https://pictures.test/a.jpg#page"
    assert c.get("/api/files").json() == [got["checksum"]]
    r = c.post("/api/pictures/take", json={"id": broken["id"]})
    assert r.status_code == 422 and "picture" in json.dumps(r.json())
    page = c.post("/api/pictures/take", json={"url": "https://pictures.test/page.html"}).json()
    assert (page["width"], page["source"]) == (640, "https://pictures.test/page.html")
    assert "doesn't say" in c.post("/api/pictures/take", json={"url": "https://pictures.test/bare.html"}).json()["message"]
    assert c.post("/api/pictures/take", json={"url": "not an address"}).status_code == 422
    assert c.get("/api/pictures/preview/unknown").status_code == 404
    assert TestClient(app).post("/api/pictures/search", json={"text": "Mill"}).status_code == 401
