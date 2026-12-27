"""The nightly Git backup: the copy that leaves the server (docs/architecture.md, "Backups"; D28).

The tree holds one JSON file per record, deleted ones included, to restore from (`rebuild`); every picture
and GPX file the records name, by checksum; and one readable Markdown file per top-level area, for people.
`git log -- records/places/<id>.json` is a place's history, and `git diff` shows the day something vanished.

The tree is written whole on every run and committed on top of the remote's head, so a run never merges and
a lost working copy costs one shallow fetch. Nothing is committed when nothing changed.

The token never reaches a command line, a URL, the working copy's configuration or a log: git asks for it
through an inline credential helper that reads it from the child's environment. After Acervo's backup.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import sqlite3
import subprocess
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

from . import db
from .apply import records as all_records
from .models import SCHEMA_VERSION, TYPES

FORMAT = 1
BRANCH = "main"
LOCAL_SECONDS = 600
_CREDENTIALS = '!f() { echo username=mirador; echo "password=$MIRADOR_BACKUP_TOKEN"; }; f'

README = """# Mirador backup

Written by the Mirador server every night when something changed. Edits made here are overwritten by the next backup.

- `mirador-backup.json`: the format of this tree, the schema version, the dataset id and revision.
- `records/<collection>/<id>.json`: one record each, deleted ones included. `bin/mirador restore --git` rebuilds a database from them.
- `files/<checksum>`: every picture and GPX file a record names.
- `areas/*.md`: the places of each top-level area, to read.
"""


class BackupError(RuntimeError):
    """A backup failed. The message is one sentence with no secret in it."""


@dataclass
class Outcome:
    status: str  # committed | unchanged
    commit: str
    records: int
    files: int
    missing_files: int
    summary: str

    def as_dict(self) -> dict:
        return self.__dict__.copy()


# --- git -------------------------------------------------------------------------------------------------------


def _env(token: str, home: Path) -> dict[str, str]:
    return {
        "PATH": os.environ.get("PATH", "/usr/bin:/bin"),
        "HOME": str(home),
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_TERMINAL_PROMPT": "0",
        "GIT_HTTP_LOW_SPEED_LIMIT": "1000",
        "GIT_HTTP_LOW_SPEED_TIME": "120",
        "LC_ALL": "C",
        "MIRADOR_BACKUP_TOKEN": token,
    }


def _sentence(stderr: str, token: str, remote: str) -> str:
    text = stderr.replace(token, "…") if token else stderr
    low = text.lower()
    host = urlsplit(remote).hostname or remote
    lines = [x.strip() for x in text.splitlines() if x.strip() and not x.strip().startswith("hint:")]
    last = (lines or ["no message"])[-1][:300]
    if any(s in low for s in ("authentication failed", "could not read username", "could not read password",
                              "403", "401", "invalid username or password", "permission to")):
        return f"{host} refused the token: check that it hasn't expired and may write the repository's contents."
    if "not found" in low and "remote ref" not in low:
        return f"there is no repository at {remote}, or the token can't see it."
    if any(s in low for s in ("could not resolve host", "failed to connect", "timed out", "unreachable")):
        return f"{host} could not be reached: {last}"
    return f"git failed: {last}"


def _git(where: Path, token: str, remote: str, *args: str, network: bool = False, check: bool = True) -> str:
    cmd = ["git", "-c", "credential.helper=", "-c", f"credential.helper={_CREDENTIALS}",
           "-c", "user.name=Mirador", "-c", "user.email=mirador@backup.invalid", "-c", "core.quotepath=off",
           "-c", f"init.defaultBranch={BRANCH}", "-c", "gc.auto=0", *args]
    try:
        done = subprocess.run(cmd, cwd=where, env=_env(token, where), capture_output=True, text=True,
                              timeout=None if network else LOCAL_SECONDS, check=False)
    except FileNotFoundError as e:
        raise BackupError("git is not installed where the server runs.") from e
    if done.returncode != 0 and check:
        raise BackupError(_sentence(done.stderr or done.stdout, token, remote))
    return done.stdout


# --- the tree --------------------------------------------------------------------------------------------------


def _json(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=1, sort_keys=True) + "\n").encode()


def _slug(text: str) -> str:
    keep = "".join(ch if ch.isalnum() or ch in " -_&" else " " for ch in text).strip()
    return "-".join(keep.split())[:80] or "unnamed"


def _stars(rating) -> str:
    return " " + "★" * rating if isinstance(rating, int) else ""


def _markdown(recs: dict[str, list[dict]]) -> dict[str, bytes]:
    """One readable file per top-level area: its places as a nested list. Deleted, proposed and rejected
    places are left out."""
    places = {p["id"]: p for p in recs.get("places", []) if not p.get("deleted") and not p.get("state")}
    children: dict[str | None, list[dict]] = {}
    for p in places.values():
        parent = p.get("parentId") if p.get("parentId") in places else None
        children.setdefault(parent, []).append(p)
    for v in children.values():
        v.sort(key=lambda p: (p.get("position") or math.inf, p["name"].lower()))
    visits: dict[str, list[dict]] = {}
    for v in recs.get("visits", []):
        if not v.get("deleted"):
            visits.setdefault(v["placeId"], []).append(v)
    links: dict[str, list[dict]] = {}
    for link in recs.get("links", []):
        if not link.get("deleted") and link.get("placeId"):
            links.setdefault(link["placeId"], []).append(link)

    def lines(p: dict, depth: int) -> list[str]:
        pad = "  " * depth
        text = f"{pad}- **{p['name']}**{_stars(p.get('rating'))}"
        if p.get("summary"):
            text += f": {p['summary']}"
        out = [text]
        vs = visits.get(p["id"], [])
        if vs:
            dates = sorted(v.get("date") or "?" for v in vs)
            out.append(f"{pad}  - Visited: {', '.join(dates)}")
        if p.get("note"):
            out.append(f"{pad}  - Note: " + " ".join(p["note"].split()))
        for link in sorted(links.get(p["id"], []), key=lambda x: x.get("position", 0)):
            out.append(f"{pad}  - [{link.get('title') or link['url']}]({link['url']})")
        for c in children.get(p["id"], []):
            out.extend(lines(c, depth + 1))
        return out

    files: dict[str, bytes] = {}
    loose: list[str] = []
    used: set[str] = set()
    for top in children.get(None, []):
        if children.get(top["id"]):
            name = _slug(top["name"])
            if name in used:
                name = f"{name}-{top['id']}"
            used.add(name)
            body = [f"# {top['name']}{_stars(top.get('rating'))}", ""]
            if top.get("summary"):
                body += [top["summary"], ""]
            if top.get("note"):
                body += [top["note"], ""]
            for c in children[top["id"]]:
                body.extend(lines(c, 0))
            files[f"areas/{name}.md"] = ("\n".join(body) + "\n").encode()
        else:
            loose.extend(lines(top, 0))
    if loose:
        files["areas/elsewhere.md"] = ("\n".join(["# Elsewhere", "", *loose]) + "\n").encode()
    return files


@dataclass
class Tree:
    files: dict[str, bytes]
    blobs: dict[str, Path]  # files/<checksum> -> where the server keeps it
    records: int
    missing: int


def tree(conn: sqlite3.Connection, files_dir: Path) -> Tree:
    ds = db.dataset(conn)
    recs: dict[str, list[dict]] = {c: [] for c in TYPES}
    for r in all_records(conn):
        recs.setdefault(r.pop("_collection"), []).append(r)
    out: dict[str, bytes] = {
        "README.md": README.encode(),
        "mirador-backup.json": _json({"format": FORMAT, "schemaVersion": SCHEMA_VERSION,
                                      "datasetId": ds["datasetId"], "revision": ds["revision"]}),
    }
    n = 0
    wanted_files: set[str] = set()
    for collection, items in recs.items():
        for r in items:
            out[f"records/{collection}/{r['id']}.json"] = _json(r)
            n += 1
            if r.get("deleted"):
                continue
            if collection == "pictures":
                wanted_files.add(r["file"])
            elif collection == "routes":
                wanted_files.update(part["file"] for part in r["parts"])
    out.update(_markdown(recs))
    blobs, missing = {}, 0
    for checksum in sorted(wanted_files):
        src = files_dir / checksum
        if src.is_file():
            blobs[f"files/{checksum}"] = src
        else:
            missing += 1
    return Tree(out, blobs, n, missing)


def _write(root: Path, wanted: Tree) -> None:
    """Make the working copy hold exactly `wanted`, touching only what differs."""
    for path in sorted(root.rglob("*"), reverse=True):
        rel = path.relative_to(root)
        if rel.parts[0] == ".git":
            continue
        if path.is_dir():
            if not any(path.iterdir()):
                path.rmdir()
            continue
        key = rel.as_posix()
        if key not in wanted.files and key not in wanted.blobs:
            path.unlink()
    for key, content in wanted.files.items():
        target = root / key
        if target.is_file() and target.read_bytes() == content:
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    for key, src in wanted.blobs.items():
        target = root / key
        if target.is_file():
            continue  # named by checksum: never changes
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, target)
    for path in sorted(root.rglob("*"), reverse=True):
        if path.is_dir() and path.relative_to(root).parts[0] != ".git" and not any(path.iterdir()):
            path.rmdir()


def _summary(name_status: str) -> str:
    counts: dict[tuple[str, str], int] = {}
    for line in name_status.splitlines():
        status, _, path = line.partition("\t")
        parts = path.split("/")
        if parts[0] == "records" and len(parts) == 3:
            key = (parts[1], {"A": "added", "D": "removed"}.get(status[:1], "changed"))
            counts[key] = counts.get(key, 0) + 1
    if not counts:
        return "Backup"
    return "Backup: " + ", ".join(f"{n} {c} {what}" for (c, what), n in sorted(counts.items()))


def run(conn: sqlite3.Connection, files_dir: Path, work: Path, remote: str, token: str = "") -> Outcome:
    """Write the tree into the working copy, commit if anything changed, and push."""
    if not remote:
        raise BackupError("no backup repository is set (MIRADOR_BACKUP_REPO)")
    if "@" in (urlsplit(remote).netloc or ""):
        raise BackupError("put the token in MIRADOR_BACKUP_TOKEN, not in the repository's address")
    work.mkdir(parents=True, exist_ok=True)

    def git(*args: str, network: bool = False, check: bool = True) -> str:
        return _git(work, token, remote, *args, network=network, check=check)

    if not (work / ".git").is_dir():
        git("init", "--quiet")
    git("config", "remote.origin.url", remote)
    try:
        git("fetch", "--quiet", "--depth=1", "origin", BRANCH, network=True)
        on_remote = True
    except BackupError as e:
        if "couldn't find remote ref" not in str(e).lower() and "remote ref" not in str(e).lower():
            raise
        on_remote = False
    if on_remote:
        git("reset", "--quiet", "--mixed", "FETCH_HEAD")
    else:
        git("update-ref", "-d", "HEAD", check=False)

    wanted = tree(conn, files_dir)
    _write(work, wanted)
    git("add", "--all")
    changed = git("diff", "--cached", "--name-status", "--no-renames")
    if not changed.strip():
        head = git("rev-parse", "--short", "HEAD").strip() if on_remote else ""
        return Outcome("unchanged", head, wanted.records, len(wanted.blobs), wanted.missing, "")
    message = _summary(changed)
    git("commit", "--quiet", "--no-verify", "-m", message)
    git("push", "--quiet", "origin", f"HEAD:refs/heads/{BRANCH}", network=True)
    return Outcome("committed", git("rev-parse", "--short", "HEAD").strip(), wanted.records, len(wanted.blobs),
                   wanted.missing, message)


# --- restoring from the tree -----------------------------------------------------------------------------------


def rebuild(tree_dir: Path, db_path: Path, files_dir: Path | None = None) -> dict:
    """A new database from a backup tree, with a new dataset id. Each record is checked against the model.
    The change history isn't in the tree; `git log` holds it. Refuses to overwrite a database."""
    if db_path.exists():
        raise BackupError(f"{db_path} exists; move it away first (or restore a snapshot instead)")
    info = json.loads((tree_dir / "mirador-backup.json").read_text())
    if info.get("format") != FORMAT or info.get("schemaVersion") != SCHEMA_VERSION:
        raise BackupError(f"the tree has format {info.get('format')} and schema {info.get('schemaVersion')}; "
                          f"this program reads {FORMAT} and {SCHEMA_VERSION}")
    tmp = db_path.with_name(db_path.name + ".rebuilding")
    for p in (tmp, Path(str(tmp) + "-wal"), Path(str(tmp) + "-shm")):
        p.unlink(missing_ok=True)
    conn = db.connect(tmp)
    try:
        n, top = 0, 0
        conn.execute("BEGIN")
        for collection, model in TYPES.items():
            folder = tree_dir / "records" / collection
            if not folder.is_dir():
                continue
            for f in sorted(folder.glob("*.json")):
                rec = json.loads(f.read_text())
                model.model_validate(rec)
                revision = int(rec.get("revision") or 0)
                data = {k: v for k, v in rec.items() if k not in ("revision", "deleted")}
                conn.execute("INSERT INTO records (collection, id, revision, deleted, data) VALUES (?, ?, ?, ?, ?)",
                             (collection, rec["id"], revision, int(bool(rec.get("deleted"))),
                              json.dumps(data, ensure_ascii=False, sort_keys=True)))
                n += 1
                top = max(top, revision)
        conn.execute("UPDATE dataset SET revision = ?", (max(top, int(info.get("revision") or 0)),))
        db.set_meta(conn, "rebuiltFrom", f"git tree of dataset {info.get('datasetId')}")
        db.set_meta(conn, "restored", json.dumps({
            "datasetId": info.get("datasetId"), "revision": db.dataset(conn)["revision"], "at": db.now()}))
        conn.execute("COMMIT")
        new = db.dataset(conn)
    finally:
        conn.close()
    os.replace(tmp, db_path)
    for suffix in ("-wal", "-shm"):
        Path(str(tmp) + suffix).unlink(missing_ok=True)
    copied = 0
    if files_dir is not None and (tree_dir / "files").is_dir():
        files_dir.mkdir(parents=True, exist_ok=True)
        for f in (tree_dir / "files").iterdir():
            if not (files_dir / f.name).exists():
                shutil.copyfile(f, files_dir / f.name)
                copied += 1
    return {"records": n, "datasetId": new["datasetId"], "previousDatasetId": info.get("datasetId"),
            "revision": new["revision"], "files": copied}
