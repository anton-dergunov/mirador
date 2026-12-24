"""The server's own timetable: a start snapshot, a daily snapshot, the nightly Git backup.

No host scheduler is involved, so every deployment has them without configuring anything. Times are the
server's local time (TZ). A failed backup is tried again an hour later, and its sentence is kept for status.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from collections.abc import Callable
from datetime import datetime, timedelta

from . import backup, db, snapshots
from .config import Settings

log = logging.getLogger("mirador.jobs")


def _due(now: datetime, at: str, last_day: str | None) -> bool:
    hh, mm = (int(x) for x in at.split(":"))
    return now.strftime("%Y-%m-%d") != last_day and (now.hour, now.minute) >= (hh, mm)


def run_backup(conn, lock: threading.RLock, settings: Settings) -> dict:
    """Run the Git backup now and remember how it went (meta `backup`)."""
    started = time.monotonic()
    with lock:
        revision = db.dataset(conn)["revision"]
    try:
        with lock:  # the tree is read under the lock; git itself runs on files only
            outcome = backup.run(conn, settings.files, settings.backup_work, settings.backup_repo or "",
                                 settings.backup_token or "")
        result = {"status": outcome.status, "at": db.now(), "revision": revision, "commit": outcome.commit,
                  "summary": outcome.summary, "records": outcome.records, "files": outcome.files,
                  "missingFiles": outcome.missing_files, "seconds": round(time.monotonic() - started, 1)}
    except backup.BackupError as e:
        result = {"status": "failed", "at": db.now(), "revision": revision, "error": str(e)}
    with lock:
        db.set_meta(conn, "backup", json.dumps(result))
        if result["status"] != "failed":
            db.set_meta(conn, "backup.revision", str(revision))
    log.info("backup %s", result)
    return result


class Jobs:
    def __init__(self, conn, lock: threading.RLock, settings: Settings,
                 clock: Callable[[], datetime] = datetime.now):
        self.conn, self.lock, self.settings, self.clock = conn, lock, settings, clock
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._backup_retry: datetime | None = None

    def start_snapshot(self) -> dict | None:
        with self.lock:
            snap = snapshots.take(self.conn, self.settings.snapshots, "start")
        log.info("start snapshot %s", snap["name"] if snap else "skipped: unchanged")
        return snap

    def tick(self) -> None:
        """One look at the timetable. Called every minute."""
        now = self.clock()
        today = now.strftime("%Y-%m-%d")
        with self.lock:
            last_daily = db.get_meta(self.conn, "daily.day")
        if _due(now, self.settings.daily_at, last_daily):
            with self.lock:
                snap = snapshots.take(self.conn, self.settings.snapshots, "daily")
                db.set_meta(self.conn, "daily.day", today)
            log.info("daily snapshot %s", snap["name"] if snap else "skipped: unchanged")
        if not self.settings.backup_repo:
            return
        with self.lock:
            last_day = db.get_meta(self.conn, "backup.day")
            done_revision = db.get_meta(self.conn, "backup.revision")
            revision = db.dataset(self.conn)["revision"]
        retry_due = self._backup_retry is not None and now >= self._backup_retry
        if _due(now, self.settings.backup_at, last_day) or retry_due:
            self._backup_retry = None
            if done_revision == str(revision):
                with self.lock:
                    db.set_meta(self.conn, "backup.day", today)
                return
            result = run_backup(self.conn, self.lock, self.settings)
            with self.lock:
                db.set_meta(self.conn, "backup.day", today)
            if result["status"] == "failed":
                self._backup_retry = now + timedelta(hours=1)

    def _loop(self) -> None:
        while not self._stop.wait(60):
            try:
                self.tick()
            except Exception:  # a job must never stop the server
                log.exception("a scheduled job failed")

    def start(self) -> None:
        try:
            self.start_snapshot()
        except Exception:
            log.exception("the start snapshot failed")
        self._thread = threading.Thread(target=self._loop, name="mirador-jobs", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
