"""The server's settings, from MIRADOR_* environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Settings:
    data: Path  # the database: data/mirador.db
    files: Path  # pictures and GPX files, by checksum
    snapshots: Path
    backup_work: Path  # the Git backup's working copy
    maps: Path  # map areas cut for the devices; can always be cut again
    backup_repo: str | None = None  # https URL of the private repository; empty = no Git backup
    backup_token: str | None = None
    backup_at: str = "03:30"  # server time
    protomaps_key: str | None = None  # for the online map; handed to signed-in devices (D61)
    map_source: str | None = None  # a local world file in place of OpenFreeMap's, and of Mapterhorn's: for tests
    height_source: str | None = None
    picture_source: Path | None = None  # a folder of pictures in place of the internet: for tests
    contact: str | None = None  # how Wikimedia can reach the owner; told to no one else. Without it, few questions are allowed
    gemini_key: str | None = field(default=None, repr=False)  # the model that reads places' own sites; none = they aren't read
    google_key: str | None = field(default=None, repr=False)  # none = Google isn't asked
    google_most: int = 900  # calls to Google in a month (google.py)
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
            maps=Path(env.get("MIRADOR_MAPS") or root / "maps"),
            backup_repo=env.get("MIRADOR_BACKUP_REPO") or None,
            backup_token=env.get("MIRADOR_BACKUP_TOKEN") or None,
            backup_at=env.get("MIRADOR_BACKUP_AT") or "03:30",
            protomaps_key=env.get("MIRADOR_PROTOMAPS_KEY") or None,
            map_source=env.get("MIRADOR_MAP_SOURCE") or None,
            height_source=env.get("MIRADOR_HEIGHT_SOURCE") or None,
            picture_source=Path(env["MIRADOR_PICTURE_SOURCE"]) if env.get("MIRADOR_PICTURE_SOURCE") else None,
            contact=env.get("MIRADOR_CONTACT") or None,
            gemini_key=env.get("GEMINI_API_KEY") or None,
            google_key=env.get("GOOGLE_MAPS_API_KEY") or None,
            google_most=int(env.get("MIRADOR_GOOGLE_MOST") or 900),
            daily_at=env.get("MIRADOR_DAILY_AT") or "03:00",
            jobs=(env.get("MIRADOR_JOBS") or "on") != "off",
            version=env.get("MIRADOR_VERSION") or "dev",
            web=Path(env.get("MIRADOR_WEB") or "web/dist"),
        )
