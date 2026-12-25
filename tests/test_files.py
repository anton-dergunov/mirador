import hashlib
import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from test_api import app, paired  # noqa: F401


def picture(kind="PNG", size=(8, 6), colour="teal") -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, colour).save(out, kind)
    return out.getvalue()


def name(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


@pytest.mark.parametrize("kind,mime", [("PNG", "image/png"), ("JPEG", "image/jpeg"), ("WEBP", "image/webp"),
                                       ("GIF", "image/gif")])
def test_a_picture_comes_back_as_it_was(app, kind, mime):  # noqa: F811
    c, data = paired(app, "laptop", kind="cli"), picture(kind)
    url = f"/api/files/{name(data)}"
    r = c.put(url, content=data)
    assert r.json() == {"checksum": name(data), "type": mime, "size": len(data), "width": 8, "height": 6}
    assert c.put(url, content=data).status_code == 200  # again: nothing new
    assert c.get("/api/files").json() == [name(data)]
    r = c.get(url)
    assert r.content == data and r.headers["content-type"] == mime and "immutable" in r.headers["cache-control"]
    assert [p.name for p in app.state.settings.files.iterdir()] == [name(data)]


def test_what_isnt_a_picture_is_refused(app):  # noqa: F811
    c, data = paired(app, "laptop", kind="cli"), picture()
    for body, checksum in [(data[:-9], name(data)), (b"<svg/>", name(b"<svg/>")), (b"", name(b"")),
                           (data, "../../mirador.db"), (data, "x" * 64)]:
        assert c.put(f"/api/files/{checksum}", content=body).status_code in (400, 404, 405)
    assert c.get("/api/files").json() == []
    assert c.get(f"/api/files/{name(data)}").status_code == 404
    assert c.get("/api/files/..%2F..%2Fdata%2Fmirador.db").status_code == 404


def test_pictures_need_a_token(app):  # noqa: F811
    data = picture()
    url = f"/api/files/{name(data)}"
    paired(app, "laptop", kind="cli").put(url, content=data)
    c = TestClient(app)
    assert [c.get(url).status_code, c.put(url, content=data).status_code, c.get("/api/files").status_code] == [401] * 3


def test_an_older_database_still_serves_them(app):  # noqa: F811
    c, data = paired(app, "laptop", kind="cli"), picture()
    c.put(f"/api/files/{name(data)}", content=data)
    app.state.conn.execute("DELETE FROM files")
    assert c.get(f"/api/files/{name(data)}").headers["content-type"] == "image/png"
