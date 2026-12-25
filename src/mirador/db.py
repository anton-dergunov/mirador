"""The SQLite database: one file, the records in one generic table, history per field (docs/architecture.md)."""

from __future__ import annotations

import secrets
import sqlite3
import string
from datetime import UTC, datetime
from pathlib import Path

from .models import SCHEMA_VERSION

ID_ALPHABET = string.ascii_lowercase + string.digits

# Each entry moves the database from version i to i + 1 (PRAGMA user_version).
MIGRATIONS = [
    """
    CREATE TABLE records (
        collection TEXT NOT NULL,
        id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0,
        data TEXT NOT NULL,
        PRIMARY KEY (collection, id)
    );
    CREATE INDEX records_revision ON records (revision);

    CREATE TABLE changes (
        seq INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        at TEXT NOT NULL,
        author TEXT NOT NULL,
        message TEXT,
        revision INTEGER NOT NULL,
        undoes TEXT,
        owner_asked INTEGER NOT NULL DEFAULT 0,
        result TEXT NOT NULL
    );

    CREATE TABLE change_fields (
        change_seq INTEGER NOT NULL REFERENCES changes (seq),
        collection TEXT NOT NULL,
        record_id TEXT NOT NULL,
        field TEXT NOT NULL,
        before TEXT,
        after TEXT
    );
    CREATE INDEX change_fields_record ON change_fields (collection, record_id);

    CREATE TABLE dataset (
        one INTEGER PRIMARY KEY CHECK (one = 1),
        id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        schema_version INTEGER NOT NULL,
        created TEXT NOT NULL
    );

    CREATE TABLE files (
        checksum TEXT PRIMARY KEY,
        type TEXT,
        size INTEGER,
        width INTEGER,
        height INTEGER,
        added TEXT
    );

    CREATE TABLE devices (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        token_hash TEXT UNIQUE,
        created TEXT NOT NULL,
        last_seen TEXT,
        revoked TEXT
    );

    CREATE TABLE pairing_codes (
        code_hash TEXT PRIMARY KEY,
        device_id TEXT NOT NULL REFERENCES devices (id),
        expires TEXT NOT NULL
    );

    CREATE TABLE meta (
        key TEXT PRIMARY KEY,
        value TEXT
    );
    """,
    # `changes` is copied by position, because one of its columns had another name at first. `imports` remembers
    # where an imported record came from, and the values it was last given.
    """
    CREATE TABLE changes_renamed (
        seq INTEGER PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        at TEXT NOT NULL,
        author TEXT NOT NULL,
        message TEXT,
        revision INTEGER NOT NULL,
        undoes TEXT,
        owner_asked INTEGER NOT NULL DEFAULT 0,
        result TEXT NOT NULL
    );
    INSERT INTO changes_renamed SELECT * FROM changes;
    DROP TABLE changes;
    ALTER TABLE changes_renamed RENAME TO changes;

    CREATE TABLE imports (
        source TEXT NOT NULL,
        key TEXT NOT NULL,
        collection TEXT NOT NULL,
        record_id TEXT NOT NULL,
        came_from TEXT NOT NULL,
        version TEXT,
        fields TEXT NOT NULL,
        PRIMARY KEY (source, key)
    );
    CREATE UNIQUE INDEX imports_record ON imports (collection, record_id);
    """,
]


def now() -> str:
    """UTC time in ISO 8601, to the millisecond."""
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def new_id(n: int = 15) -> str:
    return "".join(secrets.choice(ID_ALPHABET) for _ in range(n))


def connect(path: Path | str) -> sqlite3.Connection:
    """Open the database, creating or upgrading it. Autocommit mode: callers open their own transactions."""
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), isolation_level=None, check_same_thread=False, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 30000")
    migrate(conn)
    conn.execute("PRAGMA foreign_keys = ON")  # after migrating, which may replace a table that others point to
    return conn


def migrate(conn: sqlite3.Connection) -> None:
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if version > len(MIGRATIONS):
        raise RuntimeError(f"the database is newer (version {version}) than this program ({len(MIGRATIONS)})")
    for i in range(version, len(MIGRATIONS)):
        conn.execute("BEGIN IMMEDIATE")
        for stmt in _statements(MIGRATIONS[i]):
            conn.execute(stmt)
        conn.execute(f"PRAGMA user_version = {i + 1}")
        conn.execute("COMMIT")
    if conn.execute("SELECT 1 FROM dataset").fetchone() is None:
        conn.execute(
            "INSERT INTO dataset (one, id, revision, schema_version, created) VALUES (1, ?, 0, ?, ?)",
            (new_id(), SCHEMA_VERSION, now()),
        )


def _statements(script: str) -> list[str]:
    return [s.strip() for s in script.split(";") if s.strip()]


def dataset(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT id, revision, schema_version, created FROM dataset").fetchone()
    return {"datasetId": row["id"], "revision": row["revision"], "schemaVersion": row["schema_version"],
            "created": row["created"]}


def get_meta(conn: sqlite3.Connection, key: str) -> str | None:
    row = conn.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def set_meta(conn: sqlite3.Connection, key: str, value: str | None) -> None:
    conn.execute("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                 (key, value))
