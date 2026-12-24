"""Snapshots of the database, and restoring one (docs/architecture.md, "Backups").

A snapshot is written with VACUUM INTO: a consistent copy read from the live database while it serves.
Copying a live WAL database with cp gives a backup that looks fine until it is needed.

Kinds, in the file name `mirador-<UTC time>-<kind>-s<schema>.db`:
- start: as the server starts, so before a new version has touched the data. The newest 5 are kept.
- daily: once a day if something changed. The newest 14 are kept, and the first of each of the 12 newest months.
- manual, before-restore: somebody asked for these; never pruned.
A start or daily snapshot is skipped when the data is the same as in the newest one of its kind.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import time
from datetime import UTC, datetime
from pathlib import Path

from .db import MIGRATIONS, new_id, now
from .models import SCHEMA_VERSION

KINDS = ("start", "daily", "manual", "before-restore")
NAME = re.compile(r"^mirador-(\d{8}T\d{6}Z)-(start|daily|manual|before-restore)-s(\d+)\.db$")
KEEP_START = 5
KEEP_DAILY = 14
KEEP_MONTHS = 12


class SnapshotError(Exception):
    pass


def _mark(path: Path) -> tuple[str, int] | None:
    """The dataset id and revision a database holds: equal marks mean the same records."""
    try:
        c = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            row = c.execute("SELECT id, revision FROM dataset").fetchone()
        finally:
            c.close()
    except sqlite3.Error:
        return None
    return (row[0], row[1]) if row else None


def listing(directory: Path) -> list[dict]:
    """Snapshots, newest first."""
    out = []
    if not directory.exists():
        return out
    for p in directory.iterdir():
        m = NAME.match(p.name)
        if not m:
            continue
        at = datetime.strptime(m.group(1), "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
        mark = _mark(p)
        out.append({"name": p.name, "kind": m.group(2), "at": at.isoformat().replace("+00:00", "Z"),
                    "schemaVersion": int(m.group(3)), "size": p.stat().st_size,
                    "datasetId": mark[0] if mark else None, "revision": mark[1] if mark else None})
    out.sort(key=lambda s: s["name"].split("-")[1], reverse=True)
    return out


def take(conn: sqlite3.Connection, directory: Path, kind: str, skip_unchanged: bool | None = None) -> dict | None:
    """Write a snapshot. Returns it, or None when skipped because nothing changed."""
    if kind not in KINDS:
        raise SnapshotError(f"kind is one of {', '.join(KINDS)}")
    if skip_unchanged is None:
        skip_unchanged = kind in ("start", "daily")
    directory.mkdir(parents=True, exist_ok=True)
    row = conn.execute("SELECT id, revision FROM dataset").fetchone()
    if skip_unchanged:
        same_kind = [s for s in listing(directory) if s["kind"] == kind]
        if same_kind and (same_kind[0]["datasetId"], same_kind[0]["revision"]) == (row[0], row[1]):
            return None
    while True:
        stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        name = f"mirador-{stamp}-{kind}-s{SCHEMA_VERSION}.db"
        final = directory / name
        if not final.exists():
            break
        time.sleep(0.25)  # two of a kind in the same second
    tmp = directory / f".{name}.part"
    if tmp.exists():
        tmp.unlink()
    conn.execute("VACUUM INTO ?", (str(tmp),))
    os.replace(tmp, final)
    prune(directory)
    return next(s for s in listing(directory) if s["name"] == final.name)


def prune(directory: Path) -> list[str]:
    """Remove start and daily snapshots beyond what is kept. Returns the names removed."""
    snaps = listing(directory)
    keep: set[str] = set()
    starts = [s for s in snaps if s["kind"] == "start"]
    keep.update(s["name"] for s in starts[:KEEP_START])
    dailies = [s for s in snaps if s["kind"] == "daily"]
    keep.update(s["name"] for s in dailies[:KEEP_DAILY])
    first_of_month: dict[str, dict] = {}
    for s in reversed(dailies):  # oldest first
        first_of_month.setdefault(s["at"][:7], s)
    for month in sorted(first_of_month, reverse=True)[:KEEP_MONTHS]:
        keep.add(first_of_month[month]["name"])
    removed = []
    for s in snaps:
        if s["kind"] in ("start", "daily") and s["name"] not in keep:
            (directory / s["name"]).unlink(missing_ok=True)
            removed.append(s["name"])
    return removed


def restore(db_path: Path, directory: Path, name: str) -> dict:
    """Put a snapshot in place of the database. The server must be stopped.

    The present database is saved first as a before-restore snapshot, and nothing changes if that fails.
    The restored database gets a new dataset id, so that every device notices and asks before syncing.
    """
    if "/" in name or "\\" in name or not NAME.match(name):
        raise SnapshotError(f"not a snapshot name: {name}")
    src = directory / name
    if not src.exists():
        raise SnapshotError(f"no snapshot {name} in {directory}")
    c = sqlite3.connect(f"file:{src}?mode=ro", uri=True)
    try:
        version = c.execute("PRAGMA user_version").fetchone()[0]
        row = c.execute("SELECT id, revision, schema_version FROM dataset").fetchone()
    finally:
        c.close()
    if version > len(MIGRATIONS) or row[2] != SCHEMA_VERSION:
        raise SnapshotError(f"{name} has schema version {row[2]}, this program {SCHEMA_VERSION}")

    saved = None
    if db_path.exists():
        live = sqlite3.connect(str(db_path), isolation_level=None)
        try:
            saved = take(live, directory, "before-restore")["name"]
        finally:
            live.close()

    tmp = db_path.with_name(db_path.name + ".restoring")
    shutil.copyfile(src, tmp)
    new_dataset = new_id()
    c = sqlite3.connect(str(tmp), isolation_level=None, uri=True)
    try:
        c.execute("PRAGMA journal_mode = DELETE")
        c.execute("UPDATE dataset SET id = ?", (new_dataset,))
        if db_path.exists():
            # Devices stay signed in: their tokens are not part of the data being restored.
            c.execute("ATTACH DATABASE ? AS present", (f"file:{db_path}?mode=ro",))
            c.execute("DELETE FROM pairing_codes")
            c.execute("DELETE FROM devices")
            c.execute("INSERT INTO devices SELECT * FROM present.devices")
            c.execute("INSERT INTO pairing_codes SELECT * FROM present.pairing_codes")
            c.execute("DETACH DATABASE present")
        c.execute("INSERT INTO meta (key, value) VALUES ('restoredFrom', ?) "
                  "ON CONFLICT (key) DO UPDATE SET value = excluded.value", (name,))
        c.execute("INSERT INTO meta (key, value) VALUES ('restored', ?) "
                  "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                  (json.dumps({"datasetId": row[0], "revision": row[1], "at": now()}),))
    finally:
        c.close()
    # The replaced database's write-ahead files would bring back what the restore removes.
    for suffix in ("-wal", "-shm"):
        Path(str(db_path) + suffix).unlink(missing_ok=True)
    os.replace(tmp, db_path)
    return {"restored": name, "savedAs": saved, "datasetId": new_dataset, "previousDatasetId": row[0],
            "revision": row[1]}
