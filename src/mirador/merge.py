"""Merging one field that two devices may both have changed (docs/architecture.md, "Merging").

Pure functions: three values go in, the present one, the one the device had seen (`old`) and the one it wrote
(`new`), and out come the value to store and what has to be asked. apply() does the reading and the writing.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import cache
from typing import Annotated, Any

from pydantic import TypeAdapter, ValidationError

from .models import COMBINED, TYPES


class _Unknown:
    def __repr__(self) -> str:
        return "UNKNOWN"


UNKNOWN: Any = _Unknown()  # the device can't say what it had seen: every difference is asked about


@cache
def _adapter(collection: str, name: str) -> TypeAdapter:
    info = TYPES[collection].model_fields[name]
    return TypeAdapter(Annotated[(info.annotation, *info.metadata)] if info.metadata else info.annotation)


def _empty(v: Any) -> bool:
    return v is None or v == [] or v == {}


def check(collection: str, name: str, value: Any) -> Any:
    """A field's value as it would be stored; None for an empty one or the default. Raises ValueError."""
    info = TYPES[collection].model_fields.get(name)
    if info is None:
        raise ValueError(f"{name}: there is no such field")
    if _empty(value):
        if info.is_required():
            raise ValueError(f"{name}: can't be empty")
        return None
    adapter = _adapter(collection, name)
    try:
        obj = adapter.validate_python(value)
    except ValidationError as e:
        raise ValueError("; ".join(
            f"{'.'.join([name, *(str(x) for x in err['loc'])])}: {err['msg']}" for err in e.errors())) from None
    out = adapter.dump_python(obj, mode="json", exclude_defaults=True)
    default = info.get_default(call_default_factory=True)
    same = out == default and isinstance(out, bool) == isinstance(default, bool)
    return None if _empty(out) or (same and not info.is_required()) else out


def norm(collection: str, name: str, value: Any) -> Any:
    """As check(), but a value that isn't valid (from an older app, say) is compared as it is."""
    if value is UNKNOWN:
        return value
    try:
        return check(collection, name, value)
    except ValueError:
        return None if _empty(value) else value


def combine(present: list | None, old: Any, new: list | None) -> list | None:
    """Additions and removals from both sides. The order is that of `new`, the later one to arrive: the first
    category is the main one, so a new order has to survive."""
    p, n = present or [], new or []
    o = [] if old is UNKNOWN else old or []
    if old is not UNKNOWN:
        n = [x for x in n if x in p or x not in o]
    return n + [x for x in p if x not in n and x not in o] or None


@dataclass
class Merged:
    value: Any
    clashes: list[tuple[str, Any, Any]] = field(default_factory=list)  # (field path, present, new)
    settled: list[tuple[str, Any]] = field(default_factory=list)  # (field path, old): new is the present value


def _but_for_the_mark(a: Any, b: Any) -> bool:
    """Whether two values are the same, except that one says that a model read it."""
    def bare(v: Any) -> Any:
        return {k: x for k, x in v.items() if k != "byModel"} if isinstance(v, dict) else v
    return a != b and bare(a) == bare(b)


def _one(path: str, present: Any, old: Any, new: Any) -> Merged:
    if old is not UNKNOWN and new == old:
        return Merged(present)  # the device left it as it was
    if present == new:
        return Merged(present, settled=[(path, old)])
    if present == old or (old is UNKNOWN and present is None):
        return Merged(new)
    if _but_for_the_mark(present, new):  # nothing to ask: somebody has looked at the one without it
        return Merged(new if present.get("byModel") else present)
    return Merged(present, clashes=[(path, present, new)])


def merge(collection: str, name: str, present: Any, old: Any, new: Any) -> Merged:
    """All three values normalized."""
    if old is not UNKNOWN and new == old:
        return Merged(present)
    if name == "position" or (collection == "places" and name == "border"):  # looked up, not written by anybody
        return Merged(new)
    if collection == "places" and name == "alsoPositions":  # each area by itself, and the later one wins
        o, n = {} if old is UNKNOWN else old or {}, new or {}
        moved = {k: v for k, v in n.items() if v != o.get(k)}
        return Merged({k: v for k, v in (present or {}).items() if k in n or k not in o} | moved or None)
    if name in COMBINED.get(collection, ()):
        return Merged(new if present == old else combine(present, old, new))
    if collection == "places" and name == "facts":
        p, n = present or {}, new or {}
        o = {} if old is UNKNOWN else old or {}
        out = Merged({})
        for key in [*p, *(k for k in [*n, *o] if k not in p)]:
            if old is UNKNOWN and key not in n:
                one = Merged(p.get(key))
            else:
                one = _one(f"facts.{key}", p.get(key), UNKNOWN if old is UNKNOWN else o.get(key), n.get(key))
            if one.value is not None:
                out.value[key] = one.value
            out.clashes += one.clashes
            out.settled += one.settled
        out.value = out.value or None
        return out
    return _one(name, present, old, new)


def at_path(record: dict | None, path: str) -> Any:
    """The value of `note` or `facts.opening` in a record. `deleted` is always a yes or no."""
    record = record or {}
    if path == "deleted":
        return bool(record.get("deleted"))
    head, _, key = path.partition(".")
    value = record.get(head)
    return (value or {}).get(key) if key else value
