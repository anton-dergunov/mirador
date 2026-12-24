"""apply(): the one way in for every change to the records, whoever makes it (docs/architecture.md).

One call is one transaction, one entry in `changes`, and one new revision for every record it touches.
An invalid operation refuses the whole change and says which one. A dry run does the same work and rolls
it back. Every field that changes is written to `change_fields` with its value before and after, which is
what undo and the history of a place read.
"""

from __future__ import annotations

import json
import re
import sqlite3
from collections.abc import Iterable
from typing import Any

from pydantic import ValidationError

from .db import new_id, now
from .models import ID_PATTERN, REFERENCES, SERVER_FIELDS, TYPES

_ID = re.compile(ID_PATTERN)
OPS = ("create", "update", "delete", "undelete")
# Fields kept by the server and never part of a record's history.
UNTRACKED = frozenset({"id", "createdAt", "editedAt", "editedBy", "revision"})


class Refused(Exception):
    """A change that can't be applied. Nothing of it was written."""

    def __init__(self, reason: str, index: int | None = None, op: dict | None = None):
        self.reason = reason
        self.index = index
        self.op = op or {}
        where = f"operation {index + 1}" if index is not None else "the change"
        target = ""
        if op and op.get("collection"):
            target = f" ({op.get('op')} {op['collection']}/{op.get('id') or 'new'})"
        super().__init__(f"{where}{target}: {reason}")

    def as_dict(self) -> dict:
        return {"status": "refused", "reason": self.reason, "index": self.index,
                "collection": self.op.get("collection"), "id": self.op.get("id"), "message": str(self)}


# --- reading ---------------------------------------------------------------------------------------------------


def _row_to_record(row: sqlite3.Row) -> dict:
    rec = json.loads(row["data"])
    rec["revision"] = row["revision"]
    rec["deleted"] = bool(row["deleted"])
    return rec


def get(conn: sqlite3.Connection, collection: str, id: str) -> dict | None:
    row = conn.execute("SELECT * FROM records WHERE collection = ? AND id = ?", (collection, id)).fetchone()
    return _row_to_record(row) if row else None


def records(conn: sqlite3.Connection, collection: str | None = None, since: int = 0,
            include_deleted: bool = True) -> list[dict]:
    sql = "SELECT * FROM records WHERE revision > ?"
    args: list[Any] = [since]
    if collection:
        sql += " AND collection = ?"
        args.append(collection)
    if not include_deleted:
        sql += " AND deleted = 0"
    sql += " ORDER BY revision, collection, id"
    out = []
    for row in conn.execute(sql, args):
        rec = _row_to_record(row)
        rec["_collection"] = row["collection"]
        out.append(rec)
    return out


def counts(conn: sqlite3.Connection) -> dict[str, int]:
    rows = conn.execute("SELECT collection, COUNT(*) AS n FROM records WHERE deleted = 0 GROUP BY collection")
    return {r["collection"]: r["n"] for r in rows}


# --- writing ---------------------------------------------------------------------------------------------------


def _compact(rec: dict) -> dict:
    """A record as stored: without empty values, so that a new optional field costs nothing."""
    return {k: v for k, v in rec.items() if v is not None and v != [] and v != {} and k not in ("revision",)}


def _validate(collection: str, rec: dict) -> dict:
    model = TYPES[collection]
    try:
        obj = model.model_validate(rec)
    except ValidationError as e:
        parts = []
        for err in e.errors():
            loc = ".".join(str(x) for x in err["loc"]) or "record"
            parts.append(f"{loc}: {err['msg']}")
        raise ValueError("; ".join(parts)) from None
    dumped = obj.model_dump(mode="json", exclude_defaults=True)
    dumped["id"] = obj.id
    if obj.deleted:
        dumped["deleted"] = True
    return _compact(dumped)


def _is_agent(author: str) -> bool:
    return author == "agent" or author.startswith("agent:")


def _agent_rule(op: dict, before: dict | None, author: str) -> str | None:
    """What an agent may not do unless Anton asked for it (D9). Returns the reason, or None."""
    if not _is_agent(author):
        return None
    collection, kind, fields = op["collection"], op["op"], op.get("fields") or {}
    if collection == "visits":
        return "an agent doesn't add, change or remove visits unless Anton asked for it"
    if kind == "delete":
        return "an agent doesn't delete anything unless Anton asked for it"
    if collection == "places":
        if "rating" in fields and fields["rating"] != (before or {}).get("rating"):
            return "an agent doesn't set ratings unless Anton asked for it"
        if fields.get("state") == "rejected" and (before or {}).get("state") != "rejected":
            return "an agent doesn't reject places unless Anton asked for it"
    return None


class _Change:
    def __init__(self, conn: sqlite3.Connection, author: str, at: str, revision: int):
        self.conn = conn
        self.author = author
        self.at = at
        self.revision = revision
        self.touched: dict[tuple[str, str], dict] = {}  # (collection, id) -> {"op", "before", "after"}

    def read(self, collection: str, id: str) -> dict | None:
        return get(self.conn, collection, id)

    def write(self, collection: str, id: str, op: str, before: dict | None, after: dict) -> None:
        after = dict(after)
        after["editedAt"] = self.at
        after["editedBy"] = self.author
        if before is None:
            after["createdAt"] = self.at
        data = {k: v for k, v in after.items() if k not in ("revision", "deleted")}
        self.conn.execute(
            "INSERT INTO records (collection, id, revision, deleted, data) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT (collection, id) DO UPDATE SET revision = excluded.revision, deleted = excluded.deleted, "
            "data = excluded.data",
            (collection, id, self.revision, int(bool(after.get("deleted"))), json.dumps(data, ensure_ascii=False,
                                                                                         sort_keys=True)),
        )
        key = (collection, id)
        if key in self.touched:
            self.touched[key]["after"] = after
            if self.touched[key]["op"] == "update" and op != "update":
                self.touched[key]["op"] = op
        else:
            self.touched[key] = {"op": op, "before": before, "after": after}


def _diff(before: dict | None, after: dict) -> dict[str, dict]:
    before = before or {}
    out = {}
    for k in sorted(set(before) | set(after)):
        if k in UNTRACKED:
            continue
        b, a = before.get(k), after.get(k)
        if k == "deleted":
            b, a = bool(b), bool(a)
            if b == a:
                continue
        if b != a:
            out[k] = {"before": b, "after": a}
    return out


def _do_op(ch: _Change, i: int, op: dict, anton_asked: bool, exempt_agent: bool) -> None:
    if not isinstance(op, dict):
        raise Refused("an operation is an object", i)
    kind, collection = op.get("op"), op.get("collection")
    if kind not in OPS:
        raise Refused(f"unknown operation {kind!r}; use one of {', '.join(OPS)}", i, op)
    if collection not in TYPES:
        raise Refused(f"unknown collection {collection!r}", i, op)
    id = op.get("id")
    fields = op.get("fields") or {}
    if not isinstance(fields, dict):
        raise Refused("fields must be an object", i, op)
    bad = sorted(set(fields) & SERVER_FIELDS)
    if bad:
        raise Refused(f"{', '.join(bad)} can't be set by a change", i, op)
    if kind in ("delete", "undelete") and fields:
        raise Refused(f"{kind} takes no fields", i, op)

    if kind == "create":
        if id is None:
            id = op["id"] = new_id()
        elif not isinstance(id, str) or not _ID.match(id):
            raise Refused("an id is 15 lowercase letters and digits", i, op)
        before = ch.read(collection, id)
        if before is not None:
            raise Refused("a record with this id exists already", i, op)
    else:
        if not isinstance(id, str):
            raise Refused("the operation needs the record's id", i, op)
        before = ch.read(collection, id)
        if before is None:
            raise Refused("no such record", i, op)

    if not anton_asked and not exempt_agent:
        reason = _agent_rule(op, before, ch.author)
        if reason:
            raise Refused(reason, i, op)

    if kind == "create":
        rec = {k: v for k, v in fields.items() if v is not None}
        rec["id"] = id
    elif kind == "update":
        if before.get("deleted"):
            raise Refused("the record is deleted; undelete it first", i, op)
        old = op.get("old") or {}
        for f, v in old.items():
            if before.get(f) != v:
                raise Refused(f"{f} has changed since it was read (now {before.get(f)!r})", i, op)
        rec = dict(before)
        for f, v in fields.items():
            if v is None:
                rec.pop(f, None)
            else:
                rec[f] = v
    elif kind == "delete":
        if before.get("deleted"):
            raise Refused("the record is deleted already", i, op)
        seen = op.get("seen")
        if seen is not None and before["revision"] > seen:
            raise Refused("the record has changed since it was read", i, op)
        rec = dict(before, deleted=True)
    else:  # undelete
        if not before.get("deleted"):
            raise Refused("the record isn't deleted", i, op)
        rec = dict(before)
        rec.pop("deleted", None)

    for f in ("createdAt", "editedAt", "editedBy", "revision"):
        rec.pop(f, None)
    try:
        clean = _validate(collection, rec)
    except ValueError as e:
        raise Refused(str(e), i, op) from None
    if before and before.get("createdAt"):
        clean["createdAt"] = before["createdAt"]
    ch.write(collection, id, kind, before, clean)


def _refs(value: Any) -> list[str]:
    if value is None:
        return []
    return list(value) if isinstance(value, list) else [value]


def _check_whole(ch: _Change, index_of: dict[tuple[str, str], int], ops: list[dict]) -> None:
    """Checks that look at the change as a whole: references, the tree, children of what was deleted."""
    conn = ch.conn
    for (collection, id), t in ch.touched.items():
        after, before = t["after"], t["before"] or {}
        i = index_of.get((collection, id))
        op = ops[i] if i is not None else None
        live = not after.get("deleted")

        if live:
            for field, target in REFERENCES.get(collection, {}).items():
                new = set(_refs(after.get(field))) - set(_refs(before.get(field))) if t["op"] == "update" else \
                    set(_refs(after.get(field)))
                for ref in sorted(new):
                    rec = get(conn, target, ref)
                    if rec is None:
                        raise Refused(f"{field} names {target}/{ref}, which doesn't exist", i, op)
                    if rec.get("deleted"):
                        raise Refused(f"{field} names {target}/{ref}, which is deleted", i, op)
            if collection == "conflicts" and t["op"] == "create" and (
                    after.get("collection") not in TYPES or get(conn, after["collection"], after["recordId"]) is None):
                raise Refused("the conflict names a record that doesn't exist", i, op)

        if collection in ("places", "tripItems") and live and after.get("parentId"):
            if after["parentId"] == id:
                raise Refused("a record can't be inside itself", i, op)
            parent = get(conn, collection, after["parentId"])
            if collection == "tripItems" and parent is not None and parent.get("tripId") != after.get("tripId"):
                raise Refused("a trip item's parent is in another trip", i, op)
            seen = {id}
            cur = parent
            while cur is not None:
                if cur["id"] in seen:
                    raise Refused("this would put a record inside itself", i, op)
                seen.add(cur["id"])
                cur = get(conn, collection, cur["parentId"]) if cur.get("parentId") else None

        if collection == "settings" and live:
            row = conn.execute(
                "SELECT id FROM records WHERE collection = 'settings' AND deleted = 0 AND id != ? "
                "AND json_extract(data, '$.key') = ?", (id, after["key"])).fetchone()
            if row:
                raise Refused(f"the setting {after['key']!r} exists already ({row['id']})", i, op)

        if after.get("deleted") and not before.get("deleted") and collection in ("places", "tripItems"):
            row = conn.execute(
                "SELECT id, json_extract(data, '$.name') AS name FROM records WHERE collection = ? AND deleted = 0 "
                "AND json_extract(data, '$.parentId') = ? LIMIT 1", (collection, id)).fetchone()
            if row:
                what = f"{row['name']!r} ({row['id']})" if row["name"] else row["id"]
                raise Refused(f"it still holds {what}; move or delete what is inside it in the same change", i, op)


def apply(conn: sqlite3.Connection, ops: Iterable[dict], author: str, message: str | None = None,
          dry_run: bool = False, anton_asked: bool = False, change_id: str | None = None,
          undoes: str | None = None, exempt_agent: bool = False) -> dict:
    """Apply a list of operations as one change. Raises Refused, with nothing written, if any is invalid.

    Operations:
      {"op": "create", "collection": c, "id": optional, "fields": {...}}
      {"op": "update", "collection": c, "id": id, "fields": {f: new or None}, "old": {f: expected}}  (old optional)
      {"op": "delete", "collection": c, "id": id, "seen": revision}  (seen optional)
      {"op": "undelete", "collection": c, "id": id}
    """
    ops = [dict(o) if isinstance(o, dict) else o for o in ops]
    if not author:
        raise Refused("a change needs an author")
    if not ops:
        raise Refused("a change needs at least one operation")
    if change_id is not None:
        row = conn.execute("SELECT result FROM changes WHERE id = ?", (change_id,)).fetchone()
        if row:
            return dict(json.loads(row["result"]), repeated=True)
    at = now()
    conn.execute("BEGIN IMMEDIATE")
    try:
        revision = conn.execute("SELECT revision FROM dataset").fetchone()[0] + 1
        ch = _Change(conn, author, at, revision)
        index_of: dict[tuple[str, str], int] = {}
        for i, op in enumerate(ops):
            _do_op(ch, i, op, anton_asked, exempt_agent)
            index_of[(op["collection"], op["id"])] = i
        _check_whole(ch, index_of, ops)

        out_records = []
        for (collection, id), t in ch.touched.items():
            fields = _diff(t["before"], t["after"])
            out_records.append({"op": t["op"], "collection": collection, "id": id, "fields": fields})
        if not any(r["fields"] for r in out_records):
            raise Refused("nothing would change")
        cid = change_id or new_id()
        result = {"id": cid, "status": "dry-run" if dry_run else "applied", "at": at, "author": author,
                  "message": message, "revision": revision, "undoes": undoes, "antonAsked": anton_asked,
                  "records": out_records}
        if dry_run:
            conn.execute("ROLLBACK")
            return result
        conn.execute("UPDATE dataset SET revision = ?", (revision,))
        cur = conn.execute(
            "INSERT INTO changes (id, at, author, message, revision, undoes, anton_asked, result) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (cid, at, author, message, revision, undoes, int(anton_asked), json.dumps(result, ensure_ascii=False)))
        seq = cur.lastrowid
        conn.executemany(
            "INSERT INTO change_fields (change_seq, collection, record_id, field, before, after) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            [(seq, r["collection"], r["id"], f, json.dumps(v["before"], ensure_ascii=False),
              json.dumps(v["after"], ensure_ascii=False))
             for r in out_records for f, v in r["fields"].items()])
        conn.execute("COMMIT")
        return result
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise


# --- undo and history ------------------------------------------------------------------------------------------


def find_change(conn: sqlite3.Connection, ref: str) -> sqlite3.Row | None:
    """A change by its id, or by its revision number."""
    row = conn.execute("SELECT * FROM changes WHERE id = ?", (ref,)).fetchone()
    if row is None and str(ref).isdigit():
        row = conn.execute("SELECT * FROM changes WHERE revision = ?", (int(ref),)).fetchone()
    return row


def undo(conn: sqlite3.Connection, ref: str, author: str, dry_run: bool = False, anton_asked: bool = False,
         message: str | None = None) -> dict:
    """Undo a change with a new change that puts back the values from before. A field that has changed again
    since is left alone and reported under `skipped`."""
    row = find_change(conn, ref)
    if row is None:
        raise Refused(f"no change {ref!r}")
    original = json.loads(row["result"])
    ops: list[dict] = []
    skipped: list[dict] = []
    for r in original["records"]:
        current = get(conn, r["collection"], r["id"])
        if current is None:
            continue
        if r["op"] == "create":
            if current.get("deleted"):
                skipped.append({"collection": r["collection"], "id": r["id"], "reason": "deleted already"})
            else:
                ops.append({"op": "delete", "collection": r["collection"], "id": r["id"]})
            continue
        fields = dict(r["fields"])
        deleted = fields.pop("deleted", None)
        if deleted is not None:
            if bool(current.get("deleted")) == deleted["after"]:
                ops.append({"op": "undelete" if deleted["after"] else "delete", "collection": r["collection"],
                            "id": r["id"]})
            else:
                skipped.append({"collection": r["collection"], "id": r["id"], "field": "deleted",
                                "reason": "changed since"})
        put_back = {}
        for f, v in fields.items():
            if current.get(f) == v["after"]:
                put_back[f] = v["before"]
            else:
                skipped.append({"collection": r["collection"], "id": r["id"], "field": f, "reason": "changed since"})
        if put_back:
            # A record that is being undeleted gets its fields back after the undelete.
            ops.append({"op": "update", "collection": r["collection"], "id": r["id"], "fields": put_back})
    # Deletions last, so that children are moved back out before their area is deleted; undeletions first.
    order = {"undelete": 0, "update": 1, "create": 1, "delete": 2}
    ops.sort(key=lambda o: order[o["op"]])
    if not ops:
        raise Refused("nothing to undo: " + (", ".join(_skip_text(s) for s in skipped) or "no changes left"))
    # An agent may undo what an agent did without Anton's say, since that can't reach what is his alone.
    exempt = _is_agent(row["author"]) and not row["anton_asked"]
    result = apply(conn, ops, author, message or f"undo {row['id']}", dry_run=dry_run,
                   anton_asked=anton_asked, undoes=row["id"], exempt_agent=exempt)
    result["skipped"] = skipped
    return result


def _skip_text(s: dict) -> str:
    return f"{s['collection']}/{s['id']}" + (f".{s['field']}" if s.get("field") else "") + f" {s['reason']}"


def history(conn: sqlite3.Connection, collection: str, id: str) -> list[dict]:
    """The record's own field changes, oldest first, and the records added to it or taken from it
    (links, visits, pictures, children)."""
    rows = conn.execute(
        """
        SELECT c.id AS change, c.at, c.author, c.message, c.undoes, f.collection, f.record_id, f.field,
               f.before, f.after
        FROM change_fields f JOIN changes c ON c.seq = f.change_seq
        WHERE (f.collection = ? AND f.record_id = ?)
           OR (f.field IN ('placeId', 'tripId', 'visitId', 'parentId', 'alsoIn', 'areaIds')
               AND (f.before LIKE ? OR f.after LIKE ?))
        ORDER BY c.seq, f.rowid
        """, (collection, id, f'%"{id}"%', f'%"{id}"%')).fetchall()
    out = []
    for r in rows:
        entry = {"change": r["change"], "at": r["at"], "author": r["author"], "message": r["message"],
                 "field": r["field"], "before": json.loads(r["before"]), "after": json.loads(r["after"])}
        if r["undoes"]:
            entry["undoes"] = r["undoes"]
        if (r["collection"], r["record_id"]) != (collection, id):
            entry["collection"], entry["id"] = r["collection"], r["record_id"]
        out.append(entry)
    return out


def changes(conn: sqlite3.Connection, limit: int = 20, before: int | None = None) -> list[dict]:
    sql = "SELECT result FROM changes"
    args: list[Any] = []
    if before is not None:
        sql += " WHERE revision < ?"
        args.append(before)
    sql += " ORDER BY seq DESC LIMIT ?"
    args.append(limit)
    return [json.loads(r["result"]) for r in conn.execute(sql, args)]
