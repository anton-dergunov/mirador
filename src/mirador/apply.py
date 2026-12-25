"""apply(): the one way in for every change to the records, whoever makes it (docs/architecture.md).

One call is one transaction, one entry in `changes`, and one new revision for every record it touches.
An invalid operation refuses the whole change and says which one. A dry run does the same work and rolls
it back. Every field that changes is written to `change_fields` with its value before and after, which is
what undo and the history of a place read.

With `ask` (sync) a change is merged field by field. Where two devices changed the same field, the present
value stays and the other one is kept in a `conflicts` record, a question for the owner. Without it (agents, the
command line, imports) an outdated `old` value refuses the change, with what is needed to do it right.
"""

from __future__ import annotations

import json
import re
import sqlite3
from collections.abc import Callable, Iterable
from typing import Any

from pydantic import ValidationError

from . import merge
from .db import new_id, now
from .merge import UNKNOWN, at_path
from .models import ID_PATTERN, ORDER, OWNERS, REFERENCES, SERVER_FIELDS, TYPES, setting_id

_ID = re.compile(ID_PATTERN)
OPS = ("create", "update", "delete", "undelete")
TREES = ("places", "tripItems")
# Fields kept by the server and never part of a record's history.
UNTRACKED = frozenset({"id", "createdAt", "editedAt", "editedBy", "revision"})

# What a refusal means for whoever sent the change, by its code.
ADVICE = {
    "stale": "Somebody changed this since you read it. Read the record again, decide anew, and send the change "
             "with the present value as `old`, or the present revision as `seen`. Don't just repeat it.",
    "needs_owner": "Only the owner decides this. Ask, and use --owner-asked (ownerAsked) only if the answer was yes.",
    "not_found": "Check the id or the path; the record named here doesn't exist.",
    "deleted": "The record named here is deleted. Undelete it first, or leave it.",
    "exists": "It is there already. Update it instead of creating it.",
    "still_holds": "Move or delete what is inside it in the same change (delete --children up moves it one level up).",
    "loop": "Nothing can be inside itself. Choose another parent, or move the other record out first.",
    "invalid": "Correct the value or the operation named here.",
    "nothing_to_change": "Nothing to do: the records are already so.",
}


class Refused(Exception):
    """A change that can't be applied. Nothing of it was written. `code` is stable, for programs to act on."""

    def __init__(self, reason: str, index: int | None = None, op: dict | None = None, code: str = "invalid",
                 **details: Any):
        self.reason = reason
        self.index = index
        self.op = op or {}
        self.code = code
        self.details = details
        where = f"operation {index + 1}" if index is not None else "the change"
        target = ""
        if op and op.get("collection"):
            target = f" ({op.get('op')} {op['collection']}/{op.get('id') or 'new'})"
        super().__init__(f"{where}{target}: {reason}")

    def as_dict(self) -> dict:
        return {"status": "refused", "code": self.code, "reason": self.reason, "index": self.index,
                "collection": self.op.get("collection"), "id": self.op.get("id"), "message": str(self),
                "details": self.details, "advice": ADVICE[self.code]}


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
    """What an agent may not do unless the owner asked for it (D9). Returns the reason, or None."""
    if not _is_agent(author):
        return None
    collection, kind, fields = op["collection"], op["op"], op.get("fields") or {}
    if collection == "conflicts":
        return "an agent doesn't answer or change the owner's questions unless the owner asked for it"
    if collection == "visits":
        return "an agent doesn't add, change or remove visits unless the owner asked for it"
    if kind == "delete":
        return "an agent doesn't delete anything unless the owner asked for it"
    if collection == "places":
        was, state = (before or {}).get("state"), fields.get("state")
        if kind == "create" and state != "proposed":
            return "an agent proposes places (state: proposed) and doesn't add them unless the owner asked for it"
        if "rating" in fields and fields["rating"] != (before or {}).get("rating"):
            return "an agent doesn't set ratings unless the owner asked for it"
        if kind == "update" and "state" in fields and state != was:
            if state == "rejected":
                return "an agent doesn't reject places unless the owner asked for it"
            return "an agent doesn't accept, restore or withdraw places unless the owner asked for it"
    return None


def _diff(before: dict | None, after: dict) -> dict[str, dict]:
    before = before or {}
    out = {}
    for k in sorted(set(before) | set(after)):
        if k in UNTRACKED:
            continue
        b, a = before.get(k), after.get(k)
        if k == "deleted":
            b, a = bool(b), bool(a)
        if b != a:
            out[k] = {"before": b, "after": a}
    return out


class _Change:
    def __init__(self, conn: sqlite3.Connection, author: str, at: str, revision: int, id: str,
                 ask: bool = False, made_at: str | None = None, internal: bool = False):
        self.conn = conn
        self.author = author
        self.at = at
        self.revision = revision
        self.id = id
        self.ask = ask
        self.made_at = made_at
        self.internal = internal  # an undo may put back a question as it was
        self.touched: dict[tuple[str, str], dict] = {}  # (collection, id) -> {"before", "after"}
        self.questions: list[str] = []  # conflicts opened, updated or left open by this change

    def read(self, collection: str, id: str) -> dict | None:
        return get(self.conn, collection, id)

    def write(self, collection: str, id: str, before: dict | None, rec: dict) -> dict:
        """Check a record against the model and store it. Raises ValueError."""
        after = _validate(collection, {k: v for k, v in rec.items() if k not in UNTRACKED or k == "id"})
        after["createdAt"] = (before or {}).get("createdAt") or self.at
        after["editedAt"] = self.at
        after["editedBy"] = self.author
        data = {k: v for k, v in after.items() if k != "deleted"}
        self.conn.execute(
            "INSERT INTO records (collection, id, revision, deleted, data) VALUES (?, ?, ?, ?, ?) "
            "ON CONFLICT (collection, id) DO UPDATE SET revision = excluded.revision, deleted = excluded.deleted, "
            "data = excluded.data",
            (collection, id, self.revision, int(bool(after.get("deleted"))),
             json.dumps(data, ensure_ascii=False, sort_keys=True)),
        )
        self.touched.setdefault((collection, id), {"before": before, "after": after})["after"] = after
        if collection != "conflicts" and before is not None:
            self._follow(collection, id, after)
        return after

    def diff(self, key: tuple[str, str]) -> dict[str, dict]:
        t = self.touched.get(key)
        return _diff(t["before"], t["after"]) if t else {}

    # --- questions: who holds which version ------------------------------------------------------------------

    def mine(self, value: Any) -> dict:
        return {"value": value, "by": self.author, "at": self.made_at or self.at, "changeId": self.id}

    def side(self, collection: str, id: str, path: str) -> dict:
        """The present value at `path`, with who gave it that value and when."""
        rec = self.read(collection, id)
        value, head = at_path(rec, path), path.partition(".")[0]
        t = self.touched.get((collection, id))
        if t and at_path(t["before"], path) != value:
            return self.mine(value)
        key = path.partition(".")[2]
        for r in self.conn.execute(
                "SELECT c.id, c.author, c.at, json_extract(c.result, '$.madeAt') AS made, f.before, f.after "
                "FROM change_fields f JOIN changes c ON c.seq = f.change_seq "
                "WHERE f.collection = ? AND f.record_id = ? AND f.field = ? ORDER BY c.seq DESC, f.rowid DESC",
                (collection, id, head)):
            before, after = json.loads(r["before"]), json.loads(r["after"])
            if not key or (before or {}).get(key) != (after or {}).get(key):
                return {"value": value, "by": r["author"], "at": r["made"] or r["at"], "changeId": r["id"]}
        return {"value": value, "by": rec.get("editedBy"), "at": rec.get("editedAt")}

    def open_questions(self, collection: str, id: str, path: str | None = None) -> list[dict]:
        rows = self.conn.execute(
            "SELECT * FROM records WHERE collection = 'conflicts' AND deleted = 0 "
            "AND json_extract(data, '$.recordId') = ? AND json_extract(data, '$.collection') = ? ORDER BY revision, id",
            (id, collection)).fetchall()
        return [q for q in map(_row_to_record, rows) if path is None or q["field"] == path]

    def _question(self, q: dict, **sides: Any) -> None:
        self.write("conflicts", q["id"], self.read("conflicts", q["id"]), {**q, **sides})

    def question(self, collection: str, id: str, path: str, present: dict, other: dict) -> None:
        """Ask which of two versions to keep. One question per field and device: a further edit by the same
        device updates its side of the open one."""
        here = self.open_questions(collection, id, path)
        for q in here:
            if at_path(q["other"], "value") == other["value"]:
                return self._asked(q["id"])
        for q in here:
            if q["other"].get("by") == other["by"]:
                self._question(q, other=other)
                return self._asked(q["id"])
        qid = new_id()
        self.write("conflicts", qid, None, {
            "id": qid, "collection": collection, "recordId": id, "field": path,
            "kind": "delete" if path == "deleted" else "field", "present": present, "other": other})
        self._asked(qid)

    def _asked(self, id: str) -> None:
        if id not in self.questions:
            self.questions.append(id)

    def _follow(self, collection: str, id: str, after: dict) -> None:
        """Open questions about a record that was just written keep showing its present value, and close when
        it has become the other one."""
        for q in self.open_questions(collection, id):
            value = at_path(after, q["field"])
            if value == q["other"].get("value"):
                self._question(q, deleted=True)
            elif value != q["present"].get("value"):
                self._question(q, present=self.mine(value))

    def settle(self, collection: str, id: str, path: str, old: Any) -> None:
        """This device went on from its own side of a question to the present value: nothing is left to ask."""
        for q in self.open_questions(collection, id, path):
            if q["other"].get("by") == self.author and q["other"].get("value") == old:
                self._question(q, deleted=True)

    def changed_since(self, collection: str, id: str, field: str, new: Any, seen: int) -> tuple[bool, Any]:
        """Whether a field has another value than it had at revision `seen`, and the present value. A change that
        was undone since doesn't count. Of `facts` only the ones that this change touches matter."""
        t = self.touched.get((collection, id))
        present = ((t["before"] if t else self.read(collection, id)) or {}).get(field)
        row = self.conn.execute(
            "SELECT f.before FROM change_fields f JOIN changes c ON c.seq = f.change_seq WHERE f.collection = ? "
            "AND f.record_id = ? AND f.field = ? AND c.revision > ? ORDER BY c.seq, f.rowid LIMIT 1",
            (collection, id, field, seen)).fetchone()
        if row is None:
            return False, present
        was = json.loads(row["before"])
        if field == "facts":
            was, now_, new = was or {}, present or {}, new or {}
            touched = [k for k in {*now_, *new} if now_.get(k) != new.get(k)]
            return any(was.get(k) != now_.get(k) for k in touched), present
        return merge.norm(collection, field, was) != merge.norm(collection, field, present), present

    def changed_by_others(self, collection: str, id: str, seen: int) -> bool:
        """Whether somebody else changed the record, or something that belongs to it, after revision `seen`.
        This device's own earlier changes don't count, and neither does the order."""
        ids = [(collection, id)]
        for coll, fields in OWNERS.items():
            for f in fields:
                if REFERENCES[coll][f] == collection and f != "parentId":
                    ids += [(coll, r["id"]) for r in self.conn.execute(
                        f"SELECT id FROM records WHERE collection = ? AND deleted = 0 "
                        f"AND json_extract(data, '$.{f}') = ?", (coll, id))]
        return any(self.conn.execute(
            "SELECT 1 FROM change_fields f JOIN changes c ON c.seq = f.change_seq WHERE f.collection = ? "
            "AND f.record_id = ? AND c.revision > ? AND c.author != ? AND f.field NOT IN ('position', 'alsoPositions') LIMIT 1",
            (c, i, seen, self.author)).fetchone() for c, i in ids)

    def revive(self, collection: str, id: str, keeper: dict | None = None) -> dict:
        """A deleted record that somebody still works on stays visible, with the question whether to delete it."""
        deleter = self.side(collection, id, "deleted")
        rec = self.read(collection, id)
        rec.pop("deleted")
        after = self.write(collection, id, self.read(collection, id), rec)
        self.question(collection, id, "deleted", keeper or self.mine(False), deleter)
        return after


def _do_op(ch: _Change, i: int, op: dict, owner_asked: bool, exempt_agent: bool) -> None:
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
        raise Refused(f"{', '.join(bad)} can't be set by a change", i, op, field=bad[0])
    if kind in ("delete", "undelete") and fields:
        raise Refused(f"{kind} takes no fields", i, op)

    if kind == "create":
        if id is None:
            key = fields.get("key")
            id = op["id"] = setting_id(key) if collection == "settings" and isinstance(key, str) else new_id()
        if not isinstance(id, str) or not _ID.match(id):
            raise Refused("an id is 15 lowercase letters and digits", i, op)
        before = ch.read(collection, id)
        if before is not None and not ch.ask:
            raise Refused("a record with this id exists already", i, op, "exists")
    else:
        if not isinstance(id, str):
            raise Refused("the operation needs the record's id", i, op)
        before = ch.read(collection, id)
        if before is None:
            raise Refused("no such record", i, op, "not_found")

    if not owner_asked and not exempt_agent:
        reason = _agent_rule(op, before, ch.author)
        if reason:
            raise Refused(reason, i, op, "needs_owner", rule=reason)
    if collection == "conflicts" and kind == "update" and not ch.internal:
        raise Refused("a question is answered by changing the record and deleting the question", i, op)

    try:
        if ch.ask:
            _merge_op(ch, op, before)
        else:
            _strict_op(ch, i, op, before)
    except ValueError as e:
        raise Refused(str(e), i, op, field=str(e).partition(":")[0]) from None


def _put(rec: dict, name: str, value: Any) -> None:
    if value is None:
        rec.pop(name, None)
    else:
        rec[name] = value


def _strict_op(ch: _Change, i: int, op: dict, before: dict | None) -> None:
    kind, collection, id, fields = op["op"], op["collection"], op["id"], op.get("fields") or {}
    if kind == "create":
        rec = {k: v for k, v in fields.items() if v is not None}
        rec["id"] = id
    elif kind == "update":
        if before.get("deleted"):
            raise Refused("the record is deleted; undelete it first", i, op, "deleted")
        for f, v in (op.get("old") or {}).items():
            present = before.get(f)
            if merge.norm(collection, f, present) != merge.norm(collection, f, v):
                who = ch.side(collection, id, f)
                raise Refused(f"{f} has changed since it was read (now {present!r})", i, op, "stale", field=f,
                              present=present, changedBy=who.get("by"), changedAt=who.get("at"),
                              revision=before["revision"])
        seen = op.get("seen")
        if seen is not None:
            if not isinstance(seen, int) or seen >= ch.revision:
                raise Refused(f"seen names revision {seen}, and the newest is {ch.revision - 1}; it may be from before "
                              "a restore, so read again", i, op, field="seen")
            for f, v in fields.items():
                changed, present = ch.changed_since(collection, id, f, v, seen)
                if changed:
                    who = ch.side(collection, id, f)
                    raise Refused(f"{f} has changed since revision {seen} (now {present!r})", i, op, "stale", field=f,
                                  present=present, changedBy=who.get("by"), changedAt=who.get("at"),
                                  revision=before["revision"])
        rec = dict(before)
        for f, v in fields.items():
            _put(rec, f, v)
    elif kind == "delete":
        if before.get("deleted"):
            raise Refused("the record is deleted already", i, op, "deleted")
        seen = op.get("seen")
        if seen is not None and before["revision"] > seen:
            raise Refused("the record has changed since it was read", i, op, "stale", revision=before["revision"],
                          changedBy=before.get("editedBy"), changedAt=before.get("editedAt"))
        rec = dict(before, deleted=True)
    else:  # undelete
        if not before.get("deleted"):
            raise Refused("the record isn't deleted", i, op, "nothing_to_change")
        rec = dict(before)
        rec.pop("deleted", None)
    ch.write(collection, id, before, rec)


def _merge_op(ch: _Change, op: dict, before: dict | None) -> None:
    """One operation from a device, which may have been made long ago, on a record that has changed since."""
    kind, collection, id = op["op"], op["collection"], op["id"]
    gone = bool(before and before.get("deleted"))
    if kind == "delete":
        if gone:
            return
        seen = op.get("seen")
        if seen is not None and ch.changed_by_others(collection, id, seen):
            if collection == "conflicts":  # the question isn't the one that was answered: it stays open
                return ch._asked(id)
            return ch.question(collection, id, "deleted", _keeper(ch, collection, id), ch.mine(True))
        ch.write(collection, id, before, dict(before, deleted=True))
        return
    if kind == "undelete":
        if gone:
            rec = dict(before)
            rec.pop("deleted")
            ch.write(collection, id, before, rec)
        return

    fields = {f: merge.check(collection, f, v) for f, v in (op.get("fields") or {}).items()}
    if before is None:
        rec = {k: v for k, v in fields.items() if v is not None}
        if collection == "conflicts" and ch.read(str(rec.get("collection")), str(rec.get("recordId"))):
            # A question put back after a restore: about the value the record has now.
            present = ch.side(rec["collection"], rec["recordId"], rec["field"])
            if present["value"] == rec["other"].get("value"):
                return
            rec["present"] = present
        ch.write(collection, id, None, {**rec, "id": id})
        return
    if collection == "conflicts":  # put back after a restore, and it is here already
        return
    olds = (op.get("old") or {}) if kind == "update" else {}
    if gone:
        if not set(fields) - ORDER:
            return  # an order in a list it is no longer in
        before = ch.revive(collection, id)
    rec, clashes, settled = dict(before), [], []
    for f, new in fields.items():
        old = merge.norm(collection, f, olds[f]) if f in olds else UNKNOWN
        m = merge.merge(collection, f, merge.norm(collection, f, before.get(f)), old, new)
        _put(rec, f, m.value)
        clashes += m.clashes
        settled += m.settled
    if _diff(before, rec):
        ch.write(collection, id, before, rec)
    for path, _, new in clashes:
        ch.question(collection, id, path, ch.side(collection, id, path), ch.mine(new))
    for path, old in settled:
        ch.settle(collection, id, path, old)


def _keeper(ch: _Change, collection: str, id: str) -> dict:
    """Who worked on a record last, as the side that keeps it."""
    row = ch.conn.execute(
        "SELECT c.id, c.author, c.at, json_extract(c.result, '$.madeAt') AS made FROM change_fields f "
        "JOIN changes c ON c.seq = f.change_seq WHERE c.author != ? AND f.field NOT IN ('position', 'alsoPositions') AND "
        "((f.collection = ? AND f.record_id = ?) OR (f.field IN ('placeId', 'tripId', 'visitId', 'parentId') "
        "AND f.after = ?)) ORDER BY c.seq DESC LIMIT 1",
        (ch.author, collection, id, json.dumps(id))).fetchone()
    if row is None:
        return {**ch.side(collection, id, "deleted"), "value": False}
    return {"value": False, "by": row["author"], "at": row["made"] or row["at"], "changeId": row["id"]}


def _refs(value: Any) -> list[str]:
    if value is None:
        return []
    return list(value) if isinstance(value, list) else [value]


def _new_refs(t: dict, collection: str) -> list[tuple[str, str, str]]:
    """The references this change made: (field, collection, id). All of them for a new or undeleted record."""
    before, after = t["before"], t["after"]
    fresh = before is None or before.get("deleted")
    return [(f, target, ref) for f, target in REFERENCES.get(collection, {}).items()
            for ref in sorted(set(_refs(after.get(f))) - (set() if fresh else set(_refs(before.get(f)))))]


def _in_itself(conn: sqlite3.Connection, collection: str, rec: dict) -> bool:
    """Whether it is part of a loop. What only stands below one is fine: some other record closed that loop."""
    seen, cur = {rec["id"]}, rec
    while cur is not None and cur.get("parentId"):
        if cur["parentId"] in seen:
            return cur["parentId"] == rec["id"]
        seen.add(cur["parentId"])
        cur = get(conn, collection, cur["parentId"])
    return False


def _holds(conn: sqlite3.Connection, collection: str, id: str) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT id, json_extract(data, '$.name') AS name FROM records WHERE collection = ? AND deleted = 0 "
        "AND json_extract(data, '$.parentId') = ? LIMIT 1", (collection, id)).fetchone()


def _settle_whole(ch: _Change) -> None:
    """Where two devices' changes are fine alone but not together, keep what is there and ask."""
    for _ in range(100):
        if not any(_settle_one(ch, key) for key in list(ch.touched)):
            return
    raise Refused("the change can't be combined with what others changed")


def _settle_one(ch: _Change, key: tuple[str, str]) -> bool:
    collection, id = key
    if collection == "conflicts":
        return False
    t = ch.touched[key]
    before, after = t["before"], t["after"]
    diff = ch.diff(key)

    if after.get("deleted"):
        # Something was added to it on another device: the deletion becomes a question.
        child = _holds(ch.conn, collection, id) if collection in TREES and "deleted" in diff else None
        if child is None:
            return False
        ch.revive(collection, id, {**ch.side(collection, child["id"], "parentId"), "value": False})
        return True

    # Two moves that would put areas inside each other: the second one is undone and asked about.
    if collection in TREES and before and "parentId" in diff and _in_itself(ch.conn, collection, after):
        rec = dict(after)
        _put(rec, "parentId", before.get("parentId"))
        ch.write(collection, id, before, rec)
        ch.question(collection, id, "parentId", ch.side(collection, id, "parentId"), ch.mine(after["parentId"]))
        return True

    if not set(diff) - ORDER:
        return False
    named = [(REFERENCES[collection][f], after[f]) for f in OWNERS.get(collection, ()) if after.get(f)]
    named += [(target, ref) for _, target, ref in _new_refs(t, collection)]
    for target, ref in named:
        rec = ch.read(target, ref)
        if rec is not None and rec.get("deleted"):
            ch.revive(target, ref)
            return True
    return False


def _check_whole(ch: _Change, index_of: dict[tuple[str, str], int], ops: list[dict]) -> None:
    """Checks that look at the change as a whole: references, the tree, children of what was deleted."""
    conn = ch.conn
    for (collection, id), t in ch.touched.items():
        after, before = t["after"], t["before"] or {}
        i = index_of.get((collection, id))
        op = ops[i] if i is not None else None
        live = not after.get("deleted")

        if live:
            for field, target, ref in _new_refs(t, collection):
                rec = get(conn, target, ref)
                if rec is None:
                    raise Refused(f"{field} names {target}/{ref}, which doesn't exist", i, op, "not_found",
                                  field=field, record=f"{target}/{ref}")
                if rec.get("deleted"):
                    raise Refused(f"{field} names {target}/{ref}, which is deleted", i, op, "deleted",
                                  field=field, record=f"{target}/{ref}")
            if collection == "conflicts" and t["before"] is None and (
                    after.get("collection") not in TYPES or get(conn, after["collection"], after["recordId"]) is None):
                raise Refused("the conflict names a record that doesn't exist", i, op, "not_found")

        if collection in TREES and live and after.get("parentId"):
            if after["parentId"] == id:
                raise Refused("a record can't be inside itself", i, op, "loop", field="parentId")
            parent = get(conn, collection, after["parentId"])
            if collection == "tripItems" and parent is not None and parent.get("tripId") != after.get("tripId"):
                raise Refused("a trip item's parent is in another trip", i, op, field="parentId")
            if _in_itself(conn, collection, after):
                raise Refused("this would put a record inside itself", i, op, "loop", field="parentId",
                              record=f"{collection}/{after['parentId']}")

        if after.get("deleted") and not before.get("deleted") and collection in TREES:
            row = _holds(conn, collection, id)
            if row:
                what = f"{row['name']!r} ({row['id']})" if row["name"] else row["id"]
                raise Refused(f"it still holds {what}; move or delete what is inside it in the same change", i, op,
                              "still_holds", record=f"{collection}/{row['id']}")


def _kind(t: dict) -> str:
    if t["before"] is None:
        return "create"
    was, gone = bool(t["before"].get("deleted")), bool(t["after"].get("deleted"))
    return "update" if was == gone else "delete" if gone else "undelete"


def apply(conn: sqlite3.Connection, ops: Iterable[dict], author: str, message: str | None = None,
          dry_run: bool = False, owner_asked: bool = False, change_id: str | None = None,
          undoes: str | None = None, exempt_agent: bool = False, ask: bool = False,
          made_at: str | None = None, within: Callable[[dict], None] | None = None) -> dict:
    """Apply a list of operations as one change. Raises Refused, with nothing written, if any is invalid.

    Operations:
      {"op": "create", "collection": c, "id": optional, "fields": {...}}
      {"op": "update", "collection": c, "id": id, "fields": {f: new or None}, "old": {f: expected}, "seen": revision}
          (`old` and `seen` are optional; with `seen`, a field that has another value than at that revision refuses)
      {"op": "delete", "collection": c, "id": id, "seen": revision}  (seen optional)
      {"op": "undelete", "collection": c, "id": id}

    With `ask`, for changes from devices, what was changed on both sides becomes a question instead of a
    refusal: the status is then `partly`, and `conflicts` names the questions. A field without an `old` value
    is asked about whenever it differs. `made_at` is when the device made the change, by its own clock.
    `within` is called with the result before the transaction ends, to store something together with the change.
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
        cid = change_id or new_id()
        ch = _Change(conn, author, at, revision, cid, ask=ask, made_at=made_at, internal=undoes is not None)
        index_of: dict[tuple[str, str], int] = {}
        for i, op in enumerate(ops):
            _do_op(ch, i, op, owner_asked, exempt_agent)
            index_of[(op["collection"], op["id"])] = i
        if ask:
            _settle_whole(ch)
        _check_whole(ch, index_of, ops)

        out_records = []
        for (collection, id), t in ch.touched.items():
            fields = _diff(t["before"], t["after"])
            if fields:
                out_records.append({"op": _kind(t), "collection": collection, "id": id, "fields": fields})
        if not out_records and not ask:
            raise Refused("nothing would change", code="nothing_to_change")
        result = {"id": cid, "status": "dry-run" if dry_run else "partly" if ch.questions else "applied", "at": at,
                  "author": author, "message": message, "revision": revision if out_records else revision - 1,
                  "undoes": undoes, "ownerAsked": owner_asked, "records": out_records}
        if ask:
            result["conflicts"] = ch.questions
        if made_at:
            result["madeAt"] = made_at
        if dry_run:
            conn.execute("ROLLBACK")
            return result
        # A device's change that turned out to need nothing is remembered without a new revision. If its answer
        # is lost and it comes again after others have moved on, it must not raise a question.
        conn.execute("UPDATE dataset SET revision = ?", (result["revision"],))
        cur = conn.execute(
            "INSERT INTO changes (id, at, author, message, revision, undoes, owner_asked, result) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (cid, at, author, message, result["revision"], undoes, int(owner_asked),
             json.dumps(result, ensure_ascii=False)))
        seq = cur.lastrowid
        conn.executemany(
            "INSERT INTO change_fields (change_seq, collection, record_id, field, before, after) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            [(seq, r["collection"], r["id"], f, json.dumps(v["before"], ensure_ascii=False),
              json.dumps(v["after"], ensure_ascii=False))
             for r in out_records for f, v in r["fields"].items()])
        if within:
            within(result)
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
        row = conn.execute("SELECT * FROM changes WHERE revision = ? ORDER BY seq LIMIT 1", (int(ref),)).fetchone()
    return row


def undo(conn: sqlite3.Connection, ref: str, author: str, dry_run: bool = False, owner_asked: bool = False,
         message: str | None = None) -> dict:
    """Undo a change with a new change that puts back the values from before. A field that has changed again
    since is left alone and reported under `skipped`."""
    row = find_change(conn, ref)
    if row is None:
        raise Refused(f"no change {ref!r}", code="not_found")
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
        raise Refused("nothing to undo: " + (", ".join(_skip_text(s) for s in skipped) or "no changes left"),
                      code="nothing_to_change", skipped=skipped)
    # An agent may undo what an agent did without the owner's say, since that can't reach what is the owner's alone.
    exempt = _is_agent(row["author"]) and not row["owner_asked"]
    from . import importing  # it uses this module
    memory = (lambda r: importing.undone(conn, original, r)) if row["author"].startswith("import:") else None
    result = apply(conn, ops, author, message or f"undo {row['id']}", dry_run=dry_run,
                   owner_asked=owner_asked, undoes=row["id"], exempt_agent=exempt, within=memory)
    result["skipped"] = skipped
    return result


def _skip_text(s: dict) -> str:
    return f"{s['collection']}/{s['id']}" + (f".{s['field']}" if s.get("field") else "") + f" {s['reason']}"


def history(conn: sqlite3.Connection, collection: str, id: str) -> list[dict]:
    """The record's own field changes, oldest first, the records added to it or taken from it (links, visits,
    pictures, children), and the questions about it, whose `other` side holds the version that wasn't kept."""
    rows = conn.execute(
        """
        SELECT c.id AS change, c.at, json_extract(c.result, '$.madeAt') AS made, c.author, c.message, c.undoes, f.collection, f.record_id, f.field,
               f.before, f.after
        FROM change_fields f JOIN changes c ON c.seq = f.change_seq
        WHERE (f.collection = ? AND f.record_id = ?)
           OR (f.field IN ('placeId', 'tripId', 'visitId', 'parentId', 'alsoIn', 'areaIds')
               AND (f.before LIKE ? OR f.after LIKE ?))
           OR (f.collection = 'conflicts' AND f.field IN ('present', 'other', 'deleted') AND f.record_id IN (
               SELECT id FROM records WHERE collection = 'conflicts' AND json_extract(data, '$.recordId') = ?))
        ORDER BY c.seq, f.rowid
        """, (collection, id, f'%"{id}"%', f'%"{id}"%', id)).fetchall()
    out = []
    for r in rows:
        entry = {"change": r["change"], "at": r["at"], "author": r["author"], "message": r["message"],
                 "field": r["field"], "before": json.loads(r["before"]), "after": json.loads(r["after"])}
        if r["made"]:
            entry["madeAt"] = r["made"]
        if r["undoes"]:
            entry["undoes"] = r["undoes"]
        if (r["collection"], r["record_id"]) != (collection, id):
            entry["collection"], entry["id"] = r["collection"], r["record_id"]
        out.append(entry)
    return out


def changes(conn: sqlite3.Connection, limit: int = 20, before: int | None = None) -> list[dict]:
    sql = "SELECT result FROM changes WHERE json_array_length(result, '$.records') > 0"
    args: list[Any] = []
    if before is not None:
        sql += " AND revision < ?"
        args.append(before)
    sql += " ORDER BY seq DESC LIMIT ?"
    args.append(limit)
    return [json.loads(r["result"]) for r in conn.execute(sql, args)]
