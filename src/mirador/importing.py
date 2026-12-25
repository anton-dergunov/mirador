"""Imports that can be run again: what changed in the notes comes in, and what the owner changed here stays.

Each imported record has a key made from its note and name, never from a line number, and its id follows from the
key. The table `imports` remembers for each key what the notes said last time, so a field is one of these:

- the notes say the same as last time: nothing to do, whatever the record says now;
- the notes changed, and the record still says what was imported: it is updated;
- both changed: the record stays as it is, and the difference is reported.

What was deleted here stays deleted, unless it went away by undoing the import. What is gone from the notes stays
here, and is reported.
"""

from __future__ import annotations

import hashlib
import json
import sqlite3
from typing import Any

from . import merge
from .apply import Refused, apply, get
from .db import ID_ALPHABET
from .models import OWNERS, REFERENCES, TYPES


def record_id(source: str, key: str) -> str:
    """The id of an imported record: the same key always gives the same record."""
    n, out = int(hashlib.sha256(f"{source}:{key}".encode()).hexdigest(), 16), ""
    while len(out) < 15:
        n, r = divmod(n, len(ID_ALPHABET))
        out += ID_ALPHABET[r]
    return out


def _wanted(source: str, records: list[dict]) -> dict[str, dict]:
    """The records by key, with their id and their values as they would be stored."""
    out: dict[str, dict] = {}
    for i, r in enumerate(records):
        key, collection = r["key"], r["collection"]
        where = f"record {i + 1} ({key})"
        if collection not in TYPES or collection in ("conflicts", "settings"):
            raise Refused(f"{where}: {collection!r} can't be imported")
        if key in out:
            raise Refused(f"{where}: the key is there twice")
        try:
            fields = {f: merge.check(collection, f, v) for f, v in r["fields"].items()}
        except ValueError as e:
            raise Refused(f"{where}: {e}") from None
        out[key] = {"key": key, "collection": collection, "id": record_id(source, key), "from": r.get("from") or [],
                    "fields": {f: v for f, v in fields.items() if v is not None}}
    return out


def run(conn: sqlite3.Connection, source: str, records: list[dict], version: str | None = None,
        message: str | None = None, dry_run: bool = False) -> dict:
    """Bring in all records of a source, as one change. `records` is always everything the source has."""
    wanted = _wanted(source, records)
    known = {r["key"]: r for r in conn.execute("SELECT * FROM imports WHERE source = ?", (source,))}
    now = {k: get(conn, w["collection"], w["id"]) for k, w in wanted.items()}
    kept: list[dict] = []
    left_out: list[dict] = []

    def undone(key: str) -> bool:
        return key in known and known[key]["fields"] == "null"

    # What isn't there to be pointed at: deleted here, and not coming back with this import.
    gone = {(w["collection"], w["id"]) for k, w in wanted.items() if now[k] and now[k].get("deleted") and not undone(k)}
    by_id = {(w["collection"], w["id"]): w for w in wanted.values()}

    def missing(collection: str, ref: str) -> bool:
        if (collection, ref) in gone:
            return True
        if (collection, ref) in by_id:
            return False
        rec = get(conn, collection, ref)
        return rec is not None and bool(rec.get("deleted"))

    def fitting(w: dict) -> dict | None:
        """The values of a new record, without references to what was deleted here. None if it has no owner left."""
        fields = dict(w["fields"])
        for f, target in REFERENCES.get(w["collection"], {}).items():
            v = fields.get(f)
            if isinstance(v, list):
                fields[f] = [x for x in v if not missing(target, x)]
            elif v is not None and missing(target, v):
                if w["collection"] == "places" and f == "parentId":  # one level up, as the app does it
                    while v is not None and missing(target, v):
                        above = by_id.get((target, v))
                        v = above["fields"].get("parentId") if above else None
                    fields[f] = v
                elif f in OWNERS.get(w["collection"], ()):
                    return None
                else:
                    fields[f] = None
        # A record that belongs to one that was left out has no place either.
        return {f: v for f, v in fields.items() if v is not None}

    ops: list[dict] = []
    counts = {"created": 0, "updated": 0, "revived": 0, "unchanged": 0}
    skipped: set[tuple[str, str]] = set()
    pending = list(wanted.values())
    # Owners before what belongs to them, so that a record without its owner is left out too.
    pending.sort(key=lambda w: list(TYPES).index(w["collection"]))
    for w in pending:
        key, collection, id, present = w["key"], w["collection"], w["id"], now[w["key"]]
        say = {"key": key, "collection": collection, "id": id, "name": w["fields"].get("name"), "from": w["from"]}
        if present is None or (present.get("deleted") and undone(key)):
            fields = fitting(w)
            owners = [(REFERENCES[collection][f], (fields or {}).get(f)) for f in OWNERS.get(collection, ())]
            if fields is None or any(o in skipped for o in owners):
                skipped.add((collection, id))
                gone.add((collection, id))
                left_out.append({**say, "why": "what it belongs to was deleted here"})
                continue
            if present is None:
                counts["created"] += 1
                ops.append({"op": "create", "collection": collection, "id": id, "fields": fields})
            else:
                counts["revived"] += 1
                ops.append({"op": "undelete", "collection": collection, "id": id})
                diff = {f: fields.get(f) for f in {*_fields(collection, present), *fields}
                        if merge.norm(collection, f, present.get(f)) != fields.get(f)}
                if diff:
                    ops.append({"op": "update", "collection": collection, "id": id, "fields": diff})
            continue
        row = known.get(key)
        last = (json.loads(row["fields"]) or {}) if row else None
        if present.get("deleted"):
            if last != w["fields"]:
                left_out.append({**say, "why": "it was deleted here"})
            continue
        change: dict[str, Any] = {}
        for f in sorted({*w["fields"], *(last or {})}):
            new, value = w["fields"].get(f), merge.norm(collection, f, present.get(f))
            if last is not None and new == last.get(f) or value == new:
                continue
            refs = new if isinstance(new, list) else [new]
            target = REFERENCES.get(collection, {}).get(f)
            lost = target and any(missing(target, x) for x in refs if x)
            # Without a memory of the last time, only what is empty here is filled in.
            if value == (last.get(f) if last is not None else None) and not lost:
                change[f] = new
            else:
                kept.append({**say, "field": f, "here": value, "notes": new})
        if change:
            counts["updated"] += 1
            ops.append({"op": "update", "collection": collection, "id": id, "fields": change})
        else:
            counts["unchanged"] += 1

    def remember(_: dict | None = None) -> None:
        conn.executemany(
            "INSERT INTO imports (source, key, collection, record_id, came_from, version, fields) "
            "VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (source, key) DO UPDATE SET collection = excluded.collection, "
            "came_from = excluded.came_from, version = excluded.version, fields = excluded.fields",
            [(source, w["key"], w["collection"], w["id"], json.dumps(w["from"], ensure_ascii=False), version,
              json.dumps(w["fields"], ensure_ascii=False, sort_keys=True))
             for w in wanted.values() if (w["collection"], w["id"]) not in skipped])

    change_made = None
    if ops:
        change_made = apply(conn, ops, f"import:{source}", message, dry_run=dry_run, within=remember)
    elif not dry_run:
        conn.execute("BEGIN IMMEDIATE")
        remember()
        conn.execute("COMMIT")
    not_in_notes = [{"key": k, "collection": r["collection"], "id": r["record_id"], "name": rec.get("name"),
                     "from": json.loads(r["came_from"])} for k, r in known.items() if k not in wanted
                    and (rec := get(conn, r["collection"], r["record_id"])) and not rec.get("deleted")]
    return {"source": source, "status": "dry-run" if dry_run else "applied" if ops else "unchanged", **counts,
            "change": {k: v for k, v in change_made.items() if k != "records"} if change_made else None,
            "kept": kept, "leftOut": left_out, "gone": not_in_notes}


def _fields(collection: str, rec: dict) -> set[str]:
    return {f for f in rec if f in TYPES[collection].model_fields} - {
        "id", "createdAt", "editedAt", "editedBy", "deleted", "revision"}


def undone(conn: sqlite3.Connection, change: dict, result: dict) -> None:
    """After an import was undone, its memory goes back too, so that the next run brings everything in again."""
    back = {(r["collection"], r["id"]): r for r in result["records"]}
    for r in change["records"]:
        done = back.get((r["collection"], r["id"]))
        row = conn.execute("SELECT source, key, fields FROM imports WHERE collection = ? AND record_id = ?",
                           (r["collection"], r["id"])).fetchone()
        if not row or not done:
            continue
        fields = json.loads(row["fields"]) or {}
        if done["op"] == "delete":
            fields = None
        else:
            for f, v in done["fields"].items():
                if v["after"] is None:
                    fields.pop(f, None)
                elif f != "deleted":
                    fields[f] = v["after"]
        conn.execute("UPDATE imports SET fields = ? WHERE source = ? AND key = ?",
                     (json.dumps(fields, ensure_ascii=False, sort_keys=True), row["source"], row["key"]))
