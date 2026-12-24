"""Devices and how they sign in (D27).

The server is reachable only on the private network; on top of that every device has a token of its own,
which names it as the author of its edits and can be revoked alone. A device gets its token with a short
pairing code: `bin/mirador device add iPad` prints the code, the app asks for it once. A typed code works
inside an installed iPhone app, whose storage is separate from Safari's, where a link wouldn't.
"""

from __future__ import annotations

import hashlib
import secrets
import sqlite3
from datetime import UTC, datetime, timedelta

from .db import new_id, now

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O, 1/I: read off a screen and typed
CODE_LENGTH = 6
CODE_MINUTES = 10
KINDS = ("app", "cli")


class AuthError(Exception):
    pass


def _hash(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def normalize_code(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def add_device(conn: sqlite3.Connection, name: str, kind: str = "app") -> dict:
    """A pairing code for a new device, or for one that exists by that name (its old token stays valid until
    the code is used)."""
    name = name.strip()
    if not name:
        raise AuthError("a device needs a name")
    if kind not in KINDS:
        raise AuthError(f"kind is one of {', '.join(KINDS)}")
    row = conn.execute("SELECT id, kind FROM devices WHERE name = ? AND revoked IS NULL", (name,)).fetchone()
    if row:
        device_id = row["id"]
        if row["kind"] != kind:
            conn.execute("UPDATE devices SET kind = ? WHERE id = ?", (kind, device_id))
    else:
        device_id = new_id()
        conn.execute("INSERT INTO devices (id, name, kind, created) VALUES (?, ?, ?, ?)", (device_id, name, kind, now()))
    code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
    expires = (datetime.now(UTC) + timedelta(minutes=CODE_MINUTES)).isoformat(timespec="seconds")
    conn.execute("DELETE FROM pairing_codes WHERE device_id = ? OR expires < ?",
                 (device_id, datetime.now(UTC).isoformat(timespec="seconds")))
    conn.execute("INSERT INTO pairing_codes (code_hash, device_id, expires) VALUES (?, ?, ?)",
                 (_hash(code), device_id, expires))
    return {"id": device_id, "name": name, "kind": kind, "code": code, "expires": expires}


def pair(conn: sqlite3.Connection, code: str) -> dict:
    """Exchange a pairing code for the device's token. A code works once."""
    row = conn.execute(
        "SELECT p.device_id, p.expires, d.name, d.kind FROM pairing_codes p JOIN devices d ON d.id = p.device_id "
        "WHERE p.code_hash = ? AND d.revoked IS NULL", (_hash(normalize_code(code)),)).fetchone()
    if row is None or row["expires"] < datetime.now(UTC).isoformat(timespec="seconds"):
        raise AuthError("this code is unknown or has expired; make a new one with: mirador device add NAME")
    token = secrets.token_urlsafe(32)
    conn.execute("DELETE FROM pairing_codes WHERE device_id = ?", (row["device_id"],))
    conn.execute("UPDATE devices SET token_hash = ?, last_seen = ? WHERE id = ?",
                 (_hash(token), now(), row["device_id"]))
    return {"token": token, "device": {"id": row["device_id"], "name": row["name"], "kind": row["kind"]}}


def authenticate(conn: sqlite3.Connection, token: str | None) -> dict | None:
    if not token:
        return None
    row = conn.execute("SELECT id, name, kind, last_seen FROM devices WHERE token_hash = ? AND revoked IS NULL",
                       (_hash(token),)).fetchone()
    if row is None:
        return None
    t = now()
    if not row["last_seen"] or row["last_seen"][:16] != t[:16]:  # at most once a minute
        conn.execute("UPDATE devices SET last_seen = ? WHERE id = ?", (t, row["id"]))
    return {"id": row["id"], "name": row["name"], "kind": row["kind"]}


def devices(conn: sqlite3.Connection, include_revoked: bool = False) -> list[dict]:
    sql = "SELECT id, name, kind, created, last_seen, revoked, token_hash IS NOT NULL AS paired FROM devices"
    if not include_revoked:
        sql += " WHERE revoked IS NULL"
    return [{**dict(r), "paired": bool(r["paired"])} for r in conn.execute(sql + " ORDER BY created")]


def revoke(conn: sqlite3.Connection, ref: str) -> dict:
    row = conn.execute("SELECT id, name FROM devices WHERE (id = ? OR name = ?) AND revoked IS NULL",
                       (ref, ref)).fetchone()
    if row is None:
        raise AuthError(f"no device {ref!r}")
    conn.execute("UPDATE devices SET revoked = ?, token_hash = NULL WHERE id = ?", (now(), row["id"]))
    conn.execute("DELETE FROM pairing_codes WHERE device_id = ?", (row["id"],))
    return {"id": row["id"], "name": row["name"]}
