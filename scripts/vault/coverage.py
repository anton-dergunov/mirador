"""Whether every line of the travel notes went somewhere: into a record of some folder, or on a list with its reason.

    uv run python scripts/vault/coverage.py private/import

Each folder checks its own lines (records.py). This looks at the vault as a whole, so that no note and no line of a shared
note is forgotten between the folders. `leftovers.yaml` beside them holds what belongs to none.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

import yaml
from check import lines_of, lost
from copy_notes import git, names, wanted
from records import Builder


def main() -> int:
    base = Path(sys.argv[1])
    cfg = yaml.safe_load((base / "sources.yaml").read_text(encoding="utf-8"))
    root = cfg["vault"] + "/"
    left = yaml.safe_load((base / "leftovers.yaml").read_text(encoding="utf-8")) or {}
    # The UK was first, and copies its notes itself: whatever stands in its folder is its own.
    uk = {f.name for f in (base / "uk/notes").glob("*.md")}
    out: dict[str, set[int] | None] = {}  # None = the whole note
    for spec in left:
        note, _, lines = spec.rpartition(":")
        out.setdefault(note, set()).update(lines_of(lines))
    problems = 0
    for name, entries in cfg["folders"].items():
        for note, lines in map(wanted, entries):
            if lines is None:
                out[note] = None
            elif out.get(note, set()) is not None:
                if twice := out.setdefault(note, set()) & lines_of(lines):
                    print(f"{note}: {name} takes lines that are taken: {sorted(twice)}")
                out[note] |= lines_of(lines)
        if not list((base / name / "records").glob("*.yaml")):
            print(f"{name}: not described yet")
            problems += 1
        elif missing := lost(Builder(base / name).run()):
            print(f"{name}: {len(missing)} lines lost")
            problems += len(missing)
    for path in names(cfg["at"], cfg["vault"]):
        note = path.removeprefix(root)
        if not note.endswith(".md") or Path(note).name in uk or any(note == s or note.startswith(f"{s}/") for s in cfg["stays"]):
            continue
        if note not in out:
            print(f"{note}: in no folder")
            problems += 1
        elif out[note] is not None:
            text = git("show", f"{cfg['at']}:{path}").decode().split("\n")
            forgotten = [i for i, line in enumerate(text, 1) if re.search(r"\w", line) and not line.startswith("#") and i not in out[note]]
            if forgotten:
                print(f"{note}: nobody has lines {forgotten}")
                problems += len(forgotten)
    changed = [x for x in git("diff", "--name-only", f"{cfg['at']}..HEAD", "--", cfg["vault"]).decode().split("\n") if x]
    if changed:
        print(f"changed in the vault since {cfg['at']}: {changed}")
    print("everything is accounted for" if not problems else f"{problems} problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
