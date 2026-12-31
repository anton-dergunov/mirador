"""Copies notes and their pictures out of the vault, at one commit, into the folders of private/import. Reads the vault only.

    uv run python scripts/vault/copy_notes.py private/import [FOLDER...]

`sources.yaml` there says which note goes where, and for a note about several countries which lines are whose. A folder that
has no import.yaml yet gets one.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

import yaml

VAULT = Path.home() / "obsidian"


def git(*a: str) -> bytes:
    return subprocess.run(["git", "-C", str(VAULT), *a], capture_output=True, check=True).stdout


def names(at: str, folder: str) -> list[str]:
    return [x for x in git("ls-tree", "-r", "-z", "--name-only", at, "--", folder).decode().split("\0") if x]


def wanted(entry) -> tuple[str, str | None]:
    """The note, and which of its lines."""
    return next((n, str(lines)) for n, lines in entry.items()) if isinstance(entry, dict) else (entry, None)


def main() -> None:
    base = Path(sys.argv[1])
    cfg = yaml.safe_load((base / "sources.yaml").read_text(encoding="utf-8"))
    images = {Path(n).name: n for n in names(cfg["at"], "90 Meta/Images")}
    for name, entries in cfg["folders"].items():
        if sys.argv[2:] and name not in sys.argv[2:]:
            continue
        folder, only, trips, shown = base / name, {}, [], set()
        for d in ("notes", "pictures", "records"):
            (folder / d).mkdir(parents=True, exist_ok=True)
        for note, lines in map(wanted, entries):
            text = git("show", f"{cfg['at']}:{cfg['vault']}/{note}")
            (folder / "notes" / Path(note).name).write_bytes(text)
            if lines:
                only[Path(note).stem] = lines
            if note.startswith("Trips/"):
                trips.append(Path(note).name)
            shown |= {m.split("|")[0].strip() for m in re.findall(r"!\[\[(.+?)\]\]", text.decode())}
        for p in sorted(shown & images.keys()):
            (folder / "pictures" / p).write_bytes(git("show", f"{cfg['at']}:{images[p]}"))
        if missing := sorted(shown - images.keys()):
            print(f"{name}: no picture {missing}")
        if not (folder / "import.yaml").exists():
            about = {"source": name, "version": cfg["at"], "message": f"Notes: {name.replace('-', ' ').title()}",
                     "main": Path(wanted(entries[0])[0]).name, "trips": trips, "only": only}
            (folder / "import.yaml").write_text(yaml.safe_dump(about, allow_unicode=True, sort_keys=False, width=1000), encoding="utf-8")
        print(f"{name}: {len(entries)} notes, {len(shown)} pictures")


if __name__ == "__main__":
    main()
