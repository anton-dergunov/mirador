"""The server's settings, from MIRADOR_* environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass
class Settings:
    data: Path  # the database: data/mirador.db
    files: Path  # pictures and GPX files, by checksum
    snapshots: Path
    backup_work: Path  # the Git backup's working copy
    backup_repo: str | None = None  # https URL of the private repository; empty = no Git backup
    backup_token: str | None = None
    backup_at: str = "03:30"  # server time
    protomaps_key: str | None = None  # for the online map; handed to signed-in devices (D61)
    daily_at: str = "03:00"
    jobs: bool = True  # snapshots at start and daily, and the nightly backup
    version: str = "dev"
    web: Path = Path("web/dist")  # the built app

    @property
    def db_path(self) -> Path:
        return self.data / "mirador.db"

    @classmethod
    def from_env(cls, root: Path | None = None) -> Settings:
        env = os.environ
        root = Path(env.get("MIRADOR_ROOT") or root or "var")
        return cls(
            data=Path(env.get("MIRADOR_DATA") or root / "data"),
            files=Path(env.get("MIRADOR_FILES") or root / "files"),
            snapshots=Path(env.get("MIRADOR_SNAPSHOTS") or root / "snapshots"),
            backup_work=Path(env.get("MIRADOR_BACKUP_WORK") or root / "backup"),
            backup_repo=env.get("MIRADOR_BACKUP_REPO") or None,
            backup_token=env.get("MIRADOR_BACKUP_TOKEN") or None,
            backup_at=env.get("MIRADOR_BACKUP_AT") or "03:30",
            protomaps_key=env.get("MIRADOR_PROTOMAPS_KEY") or None,
            daily_at=env.get("MIRADOR_DAILY_AT") or "03:00",
            jobs=(env.get("MIRADOR_JOBS") or "on") != "off",
            version=env.get("MIRADOR_VERSION") or "dev",
            web=Path(env.get("MIRADOR_WEB") or "web/dist"),
        )
