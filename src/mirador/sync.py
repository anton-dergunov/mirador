"""One round trip with a device: its waiting changes in, everything newer than its cursor out
(docs/architecture.md, "Sync"). The caller holds the lock."""

from __future__ import annotations

import json
import logging
import re
import sqlite3
from typing import Any

from . import apply as changes_mod
from . import db
from .apply import Refused
from .models import SCHEMA_VERSION

log = logging.getLogger("mirador.sync")
CHANGE_ID = re.compile(r"^[A-Za-z0-9_-]{8,64}$")
INSTANT = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z$")


class Mismatch(Exception):
    """The device and the server can't exchange anything until this is settled. Nothing was applied."""

    def __init__(self, code: str, message: str, **details: Any):
        super().__init__(message)
        self.body = {"code": code, "message": message, **details}


def _op(op: Any) -> dict:
    """An operation as a device writes it ({note: {old, new}}) in the form apply() takes."""
    if not isinstance(op, dict):
        raise Refused("an operation is an object")
    out = {k: op[k] for k in ("op", "collection", "id", "seen") if op.get(k) is not None}
    if out.get("op") != "update":
        if op.get("fields"):
            out["fields"] = op["fields"]
        return out
    fields = op.get("fields")
    if not isinstance(fields, dict) or not all(isinstance(v, dict) and "new" in v for v in fields.values()):
        raise Refused("an update gives each field as {old, new}")
    out["fields"] = {k: v["new"] for k, v in fields.items()}
    out["old"] = {k: v["old"] for k, v in fields.items() if "old" in v}
    return out


def _one(conn: sqlite3.Connection, change: Any, author: str) -> dict:
    cid = change.get("id") if isinstance(change, dict) else None
    try:
        if not isinstance(cid, str) or not CHANGE_ID.match(cid):
            raise Refused("a change needs an id of 8 to 64 letters and digits")
        ops, at, message = change.get("ops"), change.get("at"), change.get("message")
        if not isinstance(ops, list):
            raise Refused("a change has a list of operations")
        out = changes_mod.apply(
            conn, [_op(o) for o in ops], author, message if isinstance(message, str) else None, change_id=cid,
            ask=True, made_at=at if isinstance(at, str) and INSTANT.match(at) else None)
        return {"id": cid, "status": out["status"], "conflicts": out.get("conflicts", [])}
    except Refused as e:
        return {**e.as_dict(), "id": cid, "record": e.op.get("id")}
    except sqlite3.Error:
        raise  # the server can't store anything now: the device keeps everything and tries again
    except Exception:  # one bad change must never keep the others from arriving
        log.exception("change %s could not be processed", cid)
        return {"id": cid, "status": "refused", "code": "error", "reason": "the server could not process this change"}


def grouped(recs: list[dict]) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {}
    for r in recs:
        out.setdefault(r.pop("_collection"), []).append(r)
    return out


def exchange(conn: sqlite3.Connection, body: dict, author: str) -> dict:
    ds = db.dataset(conn)
    if body.get("schemaVersion") != SCHEMA_VERSION:
        raise Mismatch("schema", "the app and the server have different versions", schemaVersion=SCHEMA_VERSION)
    cursor, known, waiting = body.get("cursor") or 0, body.get("datasetId"), body.get("changes") or []
    if not isinstance(cursor, int) or not isinstance(waiting, list):
        raise Refused("cursor is a number and changes is a list")
    # A cursor must never outlive the database it was counted in.
    if (known is not None and known != ds["datasetId"]) or cursor > ds["revision"]:
        raise Mismatch("dataset", "the server's data was restored or replaced", **about(conn))
    results = [_one(conn, c, author) for c in waiting]
    return {"datasetId": ds["datasetId"], "cursor": db.dataset(conn)["revision"],
            "records": grouped(changes_mod.records(conn, since=cursor if known else 0)), "results": results}


def about(conn: sqlite3.Connection) -> dict:
    """Which dataset this is, and which one it was restored from, up to which revision. A device compares
    that with what it holds."""
    ds, restored = db.dataset(conn), db.get_meta(conn, "restored")
    return {"datasetId": ds["datasetId"], "revision": ds["revision"],
            "restored": json.loads(restored) if restored else None}
