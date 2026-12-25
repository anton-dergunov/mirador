import json
import shutil
import sqlite3
import subprocess
import threading
from datetime import datetime

import pytest

from mirador import auth, backup, db, snapshots
from mirador.apply import apply, get
from mirador.config import Settings
from mirador.jobs import Jobs

needs_git = pytest.mark.skipif(shutil.which("git") is None, reason="git is not installed")


def edit(conn, id, note):
    apply(conn, [{"op": "update", "collection": "places", "id": id, "fields": {"note": note}}], author="device:ipad")


# --- snapshots -------------------------------------------------------------------------------------------------


def test_a_snapshot_is_a_working_copy(conn, norland, tmp_path):
    snap = snapshots.take(conn, tmp_path / "s", "manual")
    copy = db.connect(tmp_path / "s" / snap["name"])
    assert get(copy, "places", norland["castle"])["name"] == "Harbour Castle"
    assert snap["revision"] == 1 and snap["datasetId"] == db.dataset(conn)["datasetId"]


def test_unchanged_start_and_daily_are_skipped(conn, norland, tmp_path):
    d = tmp_path / "s"
    assert snapshots.take(conn, d, "start") is not None
    assert snapshots.take(conn, d, "start") is None
    assert snapshots.take(conn, d, "daily") is not None
    edit(conn, norland["lakes"], "x")
    assert snapshots.take(conn, d, "start") is not None
    assert snapshots.take(conn, d, "manual") is not None
    assert snapshots.take(conn, d, "manual") is not None  # asked for: never skipped


def test_retention(tmp_path):
    d = tmp_path / "s"
    d.mkdir()
    names = []
    # 40 days of dailies over three months, 8 starts, 2 manual.
    for day in range(40):
        month, dom = (11, day + 1) if day < 30 else (12, day - 29)
        names.append(f"mirador-2026{month:02d}{dom:02d}T030000Z-daily-s1.db")
    names += [f"mirador-202612{dom:02d}T120000Z-start-s1.db" for dom in range(1, 9)]
    names += ["mirador-20260101T000000Z-manual-s1.db", "mirador-20260101T000000Z-before-restore-s1.db"]
    for n in names:
        (d / n).write_bytes(b"")
    snapshots.prune(d)
    left = sorted(p.name for p in d.iterdir())
    dailies = [n for n in left if "-daily-" in n]
    assert len([n for n in left if "-start-" in n]) == 5
    # The newest 14, plus the first of November (the first of December is among the 14... or not).
    assert "mirador-20261101T030000Z-daily-s1.db" in dailies
    assert "mirador-20261210T030000Z-daily-s1.db" in dailies
    assert len(dailies) == 14 + 1
    assert "mirador-20260101T000000Z-manual-s1.db" in left
    assert "mirador-20260101T000000Z-before-restore-s1.db" in left


def test_restore(conn, norland, tmp_path):
    settings_db = tmp_path / "mirador.db"
    d = tmp_path / "s"
    snap = snapshots.take(conn, d, "manual")
    phone = auth.add_device(conn, "Phone")  # paired after the snapshot: stays signed in
    token = auth.pair(conn, phone["code"])["token"]
    old_dataset = db.dataset(conn)["datasetId"]
    edit(conn, norland["lakes"], "changed after the snapshot")
    conn.close()
    assert settings_db.exists()

    out = snapshots.restore(settings_db, d, snap["name"])
    assert out["datasetId"] != old_dataset and out["previousDatasetId"] == old_dataset
    assert out["savedAs"] and "before-restore" in out["savedAs"]
    assert not (tmp_path / "mirador.db-wal").exists()

    restored = db.connect(settings_db)
    assert get(restored, "places", norland["lakes"])["note"] == "Best by car."
    assert db.dataset(restored)["datasetId"] == out["datasetId"]
    assert db.get_meta(restored, "restoredFrom") == snap["name"]
    assert auth.authenticate(restored, token)["name"] == "Phone"
    restored.close()
    # The database it replaced is kept, with the change.
    saved = db.connect(d / out["savedAs"])
    assert get(saved, "places", norland["lakes"])["note"] == "changed after the snapshot"


def test_restore_of_a_snapshot_from_before_a_migration(conn, norland, tmp_path):
    """It is migrated when the server starts, and the devices stay signed in."""
    path, d = tmp_path / "mirador.db", tmp_path / "s"
    d.mkdir()
    old = sqlite3.connect(d / "mirador-20260101T000000Z-manual-s1.db", isolation_level=None)
    for stmt in db._statements(db.MIGRATIONS[0].replace("owner_asked", "asked_before")):
        old.execute(stmt)
    old.execute("PRAGMA user_version = 1")
    old.execute("INSERT INTO dataset VALUES (1, 'd', 0, 1, 'then')")
    old.close()
    token = auth.pair(conn, auth.add_device(conn, "Phone")["code"])["token"]
    conn.close()

    snapshots.restore(path, d, "mirador-20260101T000000Z-manual-s1.db")
    restored = db.connect(path)
    assert restored.execute("PRAGMA user_version").fetchone()[0] == len(db.MIGRATIONS)
    assert restored.execute("SELECT count(*) FROM records").fetchone()[0] == 0
    assert auth.authenticate(restored, token)["name"] == "Phone"
    assert apply(restored, [{"op": "create", "collection": "places", "fields": {"name": "Osterland"}}],
                 author="import")["revision"] == 1
    restored.close()


def test_restore_refuses_what_isnt_a_snapshot(conn, tmp_path):
    with pytest.raises(snapshots.SnapshotError):
        snapshots.restore(tmp_path / "mirador.db", tmp_path / "s", "../mirador.db")
    with pytest.raises(snapshots.SnapshotError):
        snapshots.restore(tmp_path / "mirador.db", tmp_path / "s", "mirador-20260101T000000Z-manual-s1.db")


# --- the Git backup --------------------------------------------------------------------------------------------


@pytest.fixture
def remote(tmp_path):
    bare = tmp_path / "remote.git"
    subprocess.run(["git", "init", "--quiet", "--bare", "-b", "main", str(bare)], check=True)
    return bare


def git_log(bare):
    out = subprocess.run(["git", "--git-dir", str(bare), "log", "--format=%s", "main"], capture_output=True,
                         text=True, check=True)
    return out.stdout.splitlines()


@needs_git
def test_backup_commits_only_when_something_changed(conn, norland, tmp_path, remote):
    files = tmp_path / "files"
    files.mkdir()
    blob = "ab" * 32
    (files / blob).write_bytes(b"a picture")
    apply(conn, [
        {"op": "create", "collection": "pictures", "fields": {"placeId": norland["castle"], "file": blob}},
        {"op": "create", "collection": "visits", "fields": {"placeId": norland["castle"], "date": "2015-22~"}},
    ], author="device:ipad")
    work = tmp_path / "work"
    first = backup.run(conn, files, work, str(remote))
    assert first.status == "committed" and first.files == 1 and first.missing_files == 0
    again = backup.run(conn, files, work, str(remote))
    assert again.status == "unchanged"
    edit(conn, norland["lakes"], "By train is fine.")
    shutil.rmtree(work)  # a lost working copy costs a fetch
    third = backup.run(conn, files, work, str(remote))
    assert third.status == "committed" and "1 places changed" in third.summary
    assert len(git_log(remote)) == 2

    show = subprocess.run(["git", "--git-dir", str(remote), "show", "main:areas/Norland.md"], capture_output=True,
                          text=True, check=True).stdout
    assert "**Harbour Castle** ★★★★★" in show and "Visited: 2015-22~" in show
    assert "By train is fine." in show


@needs_git
def test_rebuild_from_the_tree(conn, norland, tmp_path, remote):
    apply(conn, [{"op": "delete", "collection": "places", "id": norland["museum"]}], author="device:ipad")
    backup.run(conn, tmp_path / "files", tmp_path / "work", str(remote))
    checkout = tmp_path / "checkout"
    subprocess.run(["git", "clone", "--quiet", str(remote), str(checkout)], check=True)
    out = backup.rebuild(checkout, tmp_path / "new" / "mirador.db")
    assert out["records"] == 8 and out["datasetId"] != db.dataset(conn)["datasetId"]
    new = db.connect(tmp_path / "new" / "mirador.db")
    assert get(new, "places", norland["museum"])["deleted"] is True
    assert get(new, "places", norland["castle"]) == get(conn, "places", norland["castle"])
    assert db.dataset(new)["revision"] == 2
    # And it takes changes as usual.
    edit(new, norland["lakes"], "after the rebuild")
    with pytest.raises(backup.BackupError, match="exists"):
        backup.rebuild(checkout, tmp_path / "new" / "mirador.db")


def test_backup_refuses_a_token_in_the_address(conn, tmp_path):
    with pytest.raises(backup.BackupError, match="MIRADOR_BACKUP_TOKEN"):
        backup.run(conn, tmp_path, tmp_path / "w", "https://user:secret@github.com/x/y.git")


# --- the timetable ---------------------------------------------------------------------------------------------


@needs_git
def test_the_timetable(conn, norland, tmp_path, remote):
    s = Settings(data=tmp_path, files=tmp_path / "files", snapshots=tmp_path / "s", backup_work=tmp_path / "w", maps=tmp_path / "maps",
                 backup_repo=str(remote), daily_at="03:00", backup_at="03:30")
    clock = {"now": datetime(2026, 12, 24, 2, 0)}
    j = Jobs(conn, threading.RLock(), s, clock=lambda: clock["now"])
    assert j.start_snapshot() is not None
    j.tick()
    assert [x["kind"] for x in snapshots.listing(s.snapshots)] == ["start"]
    clock["now"] = datetime(2026, 12, 24, 3, 40)
    j.tick()
    assert sorted(x["kind"] for x in snapshots.listing(s.snapshots)) == ["daily", "start"]
    assert json.loads(db.get_meta(conn, "backup"))["status"] == "committed"
    clock["now"] = datetime(2026, 12, 24, 23, 0)
    j.tick()  # nothing more today
    assert len(git_log(remote)) == 1
    clock["now"] = datetime(2026, 12, 25, 3, 45)
    j.tick()  # nothing changed: no commit
    assert len(git_log(remote)) == 1
    edit(conn, norland["lakes"], "x")
    clock["now"] = datetime(2026, 12, 26, 3, 45)
    j.tick()
    assert len(git_log(remote)) == 2


def test_a_failed_backup_is_retried_an_hour_later(conn, norland, tmp_path):
    s = Settings(data=tmp_path, files=tmp_path / "files", snapshots=tmp_path / "s", backup_work=tmp_path / "w", maps=tmp_path / "maps",
                 backup_repo=str(tmp_path / "missing.git"))
    clock = {"now": datetime(2026, 12, 24, 3, 40)}
    j = Jobs(conn, threading.RLock(), s, clock=lambda: clock["now"])
    j.tick()
    assert json.loads(db.get_meta(conn, "backup"))["status"] == "failed"
    assert j._backup_retry == datetime(2026, 12, 24, 4, 40)
