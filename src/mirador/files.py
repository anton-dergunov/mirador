"""Pictures and route files, stored by their checksum: the same file is stored once, and never changes
(docs/architecture.md).

The bytes are kept exactly as they came. Pillow says what kind of picture it is, and how large as one sees it. Devices get
the picture itself when it is small, and otherwise a copy that is made once (`view`). Of a route file they get the light
copy (`light`), which routes.py makes.
"""

from __future__ import annotations

import hashlib
import io
import os
import re
import sqlite3
import threading
from pathlib import Path

from PIL import Image, ImageOps

from . import routes
from .db import new_id, now
from .heights import Heights

CHECKSUM = re.compile(r"^[0-9a-f]{64}$")
TYPES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp", "GIF": "image/gif",
         "AVIF": "image/avif"}
NOT_A_PICTURE = (OSError, ValueError, SyntaxError, Image.DecompressionBombError)  # what Pillow says about one
MAX_BYTES = 40 * 1024 * 1024
VIEW = 800  # pixels on the longer side of what devices keep, and of what is taken from the internet (D82)
MAX_PIXELS = 50_000_000  # of a picture that has to be unpacked whole: the server has little memory
EVERYWHERE = {"image/jpeg", "image/png", "image/webp", "image/gif"}  # what every browser shows
_converting = threading.Lock()  # one at a time, for the same reason
_measuring = threading.Lock()


class FileError(Exception):
    """A file that isn't stored, and why."""


def measured(im: Image.Image) -> tuple[int, int]:
    """Width and height as one sees them: phones store a picture lying on its side, and say how to turn it."""
    w, h = im.size
    return (h, w) if im.getexif().get(0x0112) in (5, 6, 7, 8) else (w, h)


def shrink(data: bytes | Path, longest: int = VIEW, quality: int = 80) -> bytes:
    """A WebP copy, turned the right way up, with at most `longest` pixels on its longer side. Never enlarged."""
    with _converting:
        try:
            with Image.open(io.BytesIO(data) if isinstance(data, bytes) else data) as im:
                if im.width * im.height > MAX_PIXELS and (im.format != "JPEG" or im.info.get("progressive")):
                    raise FileError("the picture is too large")
                im.draft(None, (longest * 2, longest * 2))  # a JPEG is unpacked at a fraction of its size
                colours = im.info.get("icc_profile") if im.mode in ("RGB", "RGBA") else None
                out = ImageOps.exif_transpose(im)
                if out.mode not in ("RGB", "RGBA"):
                    out = out.convert("RGBA" if out.has_transparency_data else "RGB")
                out.thumbnail((longest, longest), Image.Resampling.LANCZOS)
                buffer = io.BytesIO()
                out.save(buffer, "WEBP", quality=quality, method=4, icc_profile=colours or b"")
                return buffer.getvalue()
        except NOT_A_PICTURE as e:
            raise FileError("this isn't a picture that can be read") from e


def is_route(about: dict) -> bool:
    return about["type"] in routes.TYPES.values()


def light(directory: Path, checksum: str, heights: Heights | None = None) -> tuple[bytes, bool]:
    """The light copy of a stored route file (D98), and whether it is final. It is made when it is first asked for, and again
    if its form has changed. While the terrain can't be asked it has the file's own heights, and isn't kept."""
    target = directory / "view" / f"{checksum}.route{routes.LIGHT}.json"
    if target.is_file():
        return target.read_bytes(), True
    with _measuring:
        if target.is_file():  # made meanwhile
            return target.read_bytes(), True
        try:
            data, final = routes.packed((directory / checksum).read_bytes(), heights)
        except routes.RouteError as e:
            raise FileError(str(e)) from e
        if final:
            _write(target, data)
            for old in target.parent.glob(f"{checksum}.route*.json"):
                if old != target:
                    old.unlink(missing_ok=True)
        return data, final


def view(directory: Path, about: dict) -> tuple[Path, str]:
    """What a device shows and keeps: the file and its type. The copy is made when it is first asked for."""
    original = directory / about["checksum"]
    if about["type"] in EVERYWHERE and max(about["width"], about["height"]) <= VIEW:
        return original, about["type"]
    target = directory / "view" / f"{about['checksum']}.webp"
    if not target.is_file():
        try:
            data = shrink(original)
        except FileError:
            return original, about["type"]
        _write(target, data)
    return target, "image/webp"


def _write(target: Path, data: bytes) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.parent / f".{target.name}.{new_id(6)}.part"
    try:
        part.write_bytes(data)
        os.replace(part, target)
    finally:
        part.unlink(missing_ok=True)


def store(conn: sqlite3.Connection, directory: Path, checksum: str, data: bytes) -> dict:
    """Store a picture or a route file under its checksum. Storing it again changes nothing."""
    if hashlib.sha256(data).hexdigest() != checksum:
        raise FileError("the checksum isn't that of the file: it was changed or cut off on the way")
    kind = width = height = None
    if routes.looks_like_one(data):
        try:
            kind = routes.TYPES[routes.read(data)[0]]
        except routes.RouteError as e:
            raise FileError(str(e)) from e
    else:
        try:
            with Image.open(io.BytesIO(data)) as im:
                kind, (width, height) = TYPES.get(im.format or ""), measured(im)
        except NOT_A_PICTURE:
            pass
        if kind is None:
            raise FileError("this is neither a route (GPX, KML, KMZ) nor a picture (JPEG, PNG, WebP, AVIF, GIF)")
    target = directory / checksum
    if not target.is_file():
        _write(target, data)
    conn.execute("INSERT OR IGNORE INTO files (checksum, type, size, width, height, added) VALUES (?, ?, ?, ?, ?, ?)",
                 (checksum, kind, len(data), width, height, now()))
    return about(conn, directory, checksum)


def about(conn: sqlite3.Connection, directory: Path, checksum: str) -> dict | None:
    """What is known about a stored file; None if it isn't here. A route file has no width and height."""
    path = directory / checksum
    if not CHECKSUM.match(checksum) or not path.is_file():
        return None
    row = conn.execute("SELECT checksum, type, size, width, height FROM files WHERE checksum = ?", (checksum,)).fetchone()
    if row:
        return dict(row)
    # The file is here and the database doesn't know it: an older database was restored.
    try:
        with path.open("rb") as f:
            start = f.read(64)
        if routes.looks_like_one(start):
            kind = routes.TYPES[routes.read(path.read_bytes())[0]]
            return {"checksum": checksum, "type": kind, "size": path.stat().st_size, "width": None, "height": None}
        with Image.open(path) as im:
            width, height = measured(im)
            return {"checksum": checksum, "type": TYPES[im.format or ""], "size": path.stat().st_size,
                    "width": width, "height": height}
    except (KeyError, routes.RouteError, *NOT_A_PICTURE):
        return None


def held(directory: Path) -> list[str]:
    return sorted(p.name for p in directory.iterdir() if CHECKSUM.match(p.name)) if directory.is_dir() else []


def sizes(conn: sqlite3.Connection, directory: Path) -> dict[str, list[int]]:
    """Width and height of every stored picture, so that a page can leave room for one before it is there."""
    known = {r["checksum"]: r for r in conn.execute("SELECT checksum, width, height FROM files")}
    found = {c: known.get(c) or about(conn, directory, c) for c in held(directory)}
    return {c: [r["width"], r["height"]] for c, r in found.items() if r and r["width"]}
