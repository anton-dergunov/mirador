"""Pictures, stored by their checksum: the same picture is stored once, and never changes (docs/architecture.md).

The bytes are kept exactly as they came. Pillow only says what kind of picture it is, and how large.
"""

from __future__ import annotations

import hashlib
import io
import os
import re
import sqlite3
from pathlib import Path

from PIL import Image

from .db import new_id, now

CHECKSUM = re.compile(r"^[0-9a-f]{64}$")
TYPES = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp", "GIF": "image/gif"}
NOT_A_PICTURE = (OSError, ValueError, SyntaxError, Image.DecompressionBombError)  # what Pillow says about one
MAX_BYTES = 40 * 1024 * 1024


class FileError(Exception):
    """A file that isn't stored, and why."""


def store(conn: sqlite3.Connection, directory: Path, checksum: str, data: bytes) -> dict:
    """Store a picture under its checksum. Storing it again changes nothing."""
    if hashlib.sha256(data).hexdigest() != checksum:
        raise FileError("the checksum isn't that of the file: it was changed or cut off on the way")
    try:
        with Image.open(io.BytesIO(data)) as im:
            kind, (width, height) = TYPES.get(im.format or ""), im.size
    except NOT_A_PICTURE:
        kind = None
    if kind is None:
        raise FileError("only JPEG, PNG, WebP and GIF pictures are stored")
    target = directory / checksum
    if not target.is_file():
        directory.mkdir(parents=True, exist_ok=True)
        part = directory / f".{checksum}.{new_id(6)}.part"
        try:
            part.write_bytes(data)
            os.replace(part, target)
        finally:
            part.unlink(missing_ok=True)
    conn.execute("INSERT OR IGNORE INTO files (checksum, type, size, width, height, added) VALUES (?, ?, ?, ?, ?, ?)",
                 (checksum, kind, len(data), width, height, now()))
    return about(conn, directory, checksum)


def about(conn: sqlite3.Connection, directory: Path, checksum: str) -> dict | None:
    """What is known about a stored picture; None if it isn't here."""
    path = directory / checksum
    if not CHECKSUM.match(checksum) or not path.is_file():
        return None
    row = conn.execute("SELECT checksum, type, size, width, height FROM files WHERE checksum = ?", (checksum,)).fetchone()
    if row:
        return dict(row)
    # The file is here and the database doesn't know it: an older database was restored.
    try:
        with Image.open(path) as im:
            return {"checksum": checksum, "type": TYPES[im.format or ""], "size": path.stat().st_size,
                    "width": im.width, "height": im.height}
    except (KeyError, *NOT_A_PICTURE):
        return None


def held(directory: Path) -> list[str]:
    return sorted(p.name for p in directory.iterdir() if CHECKSUM.match(p.name)) if directory.is_dir() else []
