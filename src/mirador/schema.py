"""The JSON Schema of every record type, for generating the app's TypeScript types (scripts/gen-types)."""

import hashlib
import json
import sys

from pydantic.json_schema import models_json_schema

from .models import SCHEMA_VERSION, TYPES


def _untitle(node):
    """Drop pydantic's per-field titles, which would become a named alias for every field in TypeScript."""
    if isinstance(node, dict):
        props = node.get("properties")
        if isinstance(props, dict):
            for v in props.values():
                if isinstance(v, dict):
                    v.pop("title", None)
        for v in node.values():
            _untitle(v)
    elif isinstance(node, list):
        for v in node:
            _untitle(v)
    return node


def schema() -> dict:
    _, top = models_json_schema([(t, "serialization") for t in TYPES.values()], ref_template="#/$defs/{model}")
    defs = _untitle(top["$defs"])
    return {
        "title": "MiradorRecords",
        "description": f"Generated from src/mirador/models.py, schema version {SCHEMA_VERSION}. Do not edit.",
        "type": "object",
        "properties": {name: {"type": "array", "items": {"$ref": f"#/$defs/{t.__name__}"}} for name, t in TYPES.items()},
        "required": list(TYPES),
        "additionalProperties": False,
        "$defs": defs,
    }


def fingerprint() -> str:
    """Written into the generated TypeScript, so a test can tell when it is stale."""
    return hashlib.sha256(json.dumps(schema(), sort_keys=True).encode()).hexdigest()[:16]


if __name__ == "__main__":
    if sys.argv[1:] == ["--fingerprint"]:
        print(fingerprint())
    else:
        json.dump(schema(), sys.stdout, indent=2, sort_keys=True)
        sys.stdout.write("\n")
