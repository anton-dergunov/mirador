"""Map areas for devices to keep (docs/architecture.md, "Files"): cut out of the public world files, and served as files.

An area is one box, cut twice: the map itself, and the heights for hills. The world overview is one more entry without a
box. `pmtiles extract` reads only the parts it needs, so a cut takes seconds or minutes, and no world file is ever stored.
Everything about an area is in one JSON file beside its cuts. Nothing here is in the database or in a backup, because it
can always be cut again. Files are named after the build they come from and never change, so pieces of two builds can't mix.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import os
import re
import shutil
import subprocess
import threading
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from pathlib import Path

import httpx

from .db import new_id, now

log = logging.getLogger("mirador.maps")

BUILDS = "https://btrfs.openfreemap.com/"  # OpenFreeMap's world files, about one a week
HEIGHTS = "https://download.mapterhorn.com/planet.pmtiles"
PIECE = 4 * 1024 * 1024
MAX_BYTES = 2_000_000_000  # of one area
SPARE = 1_000_000_000  # what a cut must leave free on the disk
WORLD = "world"
OVERVIEW = 6  # the world overview goes up to this zoom, and areas start above it
ZOOMS = {"map": (OVERVIEW + 1, 14), "heights": (5, 12)}
NEWEST_FOR = 3600  # seconds until the world files are looked at again
TRY_AGAIN = 60  # and after a failure
FILE = re.compile(r"^[A-Za-z0-9_-]+\.pmtiles$")
BUILD = re.compile(r"^areas/planet/((\d{8})_[0-9a-z_]+)/(done|tiles\.pmtiles)$", re.MULTILINE)
SIZE = re.compile(r"archive size of ([\d.]+) ([kMGT]?B)")
UNITS = {"B": 1, "kB": 1e3, "MB": 1e6, "GB": 1e9, "TB": 1e12}


class MapError(Exception):
    """Why an area can't be cut, for people to read."""

    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status


class Removed(Exception):
    """The area was removed, or the server stops, while it was being cut."""


def check_box(box: list[float]) -> list[float]:
    """West, south, east, north. Rounded to about 10 m, so that the same box is recognized."""
    if len(box) != 4 or not all(math.isfinite(v) for v in box):
        raise MapError("a box is west, south, east and north")
    west, south, east, north = (round(v, 4) for v in box)
    if not (-180 <= west < east <= 180 and -85 <= south < north <= 85):
        raise MapError("this isn't a box on the map: west before east, south before north, and not across the date line")
    return [west, south, east, north]


class Maps:
    def __init__(self, directory: Path, map_source: str | None = None, height_source: str | None = None,
                 tool: str = "pmtiles"):
        self.directory, self.tool = directory, tool
        self.sources = {"map": map_source, "heights": height_source}  # files that stand in for the public ones
        self.lock = threading.RLock()
        self._areas: dict[str, dict] | None = None
        self._newest: dict[str, tuple[str, str]] = {}  # part: (address, date of the build as YYYYMMDD)
        self._looked = self._tried = -math.inf
        self._looking = threading.Lock()
        self._world_bytes: tuple[str, int] | None = None
        self._thread: threading.Thread | None = None
        self._process: subprocess.Popen | None = None
        self._cutting: str | None = None
        self._stopping = False

    # --- what there is ---------------------------------------------------------------------------------------

    @property
    def areas(self) -> dict[str, dict]:
        with self.lock:
            if self._areas is None:
                self._areas = {}
                for f in sorted(self.directory.glob("*.json")) if self.directory.is_dir() else []:
                    try:
                        area = json.loads(f.read_text(encoding="utf-8"))
                        # A file that is gone, as after moving to another server, is cut again.
                        if not all((self.directory / x["name"]).is_file() for x in area["files"]):
                            area.update(files=[], waiting=True)
                        self._areas[area["id"]] = area
                    except (OSError, ValueError, KeyError, TypeError):
                        log.warning("not an area, left alone: %s", f)
            return self._areas

    def _save(self, area: dict) -> None:
        self.directory.mkdir(parents=True, exist_ok=True)
        target = self.directory / f"{area['id']}.json"
        part = target.with_suffix(".part")
        part.write_text(json.dumps({k: v for k, v in area.items() if k != "progress"}, indent=1), encoding="utf-8")
        os.replace(part, target)

    def listing(self) -> dict:
        """Never waits for the internet: a newer build is looked for in the background."""
        if time.monotonic() - self._looked > NEWEST_FOR and time.monotonic() - self._tried > TRY_AGAIN:
            self._tried = time.monotonic()
            threading.Thread(target=self._look, name="mirador-maps-newest", daemon=True).start()
        with self.lock:
            newest = self._newest.get("map")
            return {"piece": PIECE, "overview": OVERVIEW, "newest": newest[1] if newest else None,
                    "areas": sorted((dict(a) for a in self.areas.values()), key=lambda a: (a["id"] != WORLD, a["name"]))}

    def file(self, name: str) -> Path | None:
        path = self.directory / name
        return path if FILE.match(name) and path.is_file() else None

    # --- where it is cut from --------------------------------------------------------------------------------

    def _look(self) -> None:
        try:
            self.newest()
        except MapError as e:
            log.info("newest map: %s", e)

    def newest(self) -> dict[str, tuple[str, str]]:
        """The address and the date of the newest world files."""
        with self._looking:
            if self._newest and time.monotonic() - self._looked < NEWEST_FOR:
                return self._newest
            try:
                found = {"map": self._newest_map(), "heights": self._newest_heights()}
            except (httpx.HTTPError, OSError, ValueError, TypeError) as e:
                if self._newest:
                    return self._newest
                raise MapError(f"the public map files can't be reached now ({type(e).__name__})", 503) from None
            with self.lock:
                self._newest, self._looked = found, time.monotonic()
            return found

    @staticmethod
    def _local(source: str) -> tuple[str, str]:
        return source, datetime.fromtimestamp(Path(source).stat().st_mtime, UTC).strftime("%Y%m%d")

    def _newest_map(self) -> tuple[str, str]:
        if self.sources["map"]:
            return self._local(self.sources["map"])
        r = httpx.get(BUILDS + "files.txt", timeout=20)
        r.raise_for_status()
        there: dict[str, set[str]] = {}
        for build, _, what in BUILD.findall(r.text):
            there.setdefault(build, set()).add(what)
        whole = [b for b, what in there.items() if len(what) == 2]  # `done` is written when all of it is there
        if not whole:
            raise ValueError("no finished build")
        return f"{BUILDS}areas/planet/{max(whole)}/tiles.pmtiles", max(whole)[:8]

    def _newest_heights(self) -> tuple[str, str]:
        if self.sources["heights"]:
            return self._local(self.sources["heights"])
        r = httpx.head(HEIGHTS, timeout=20)
        r.raise_for_status()
        return HEIGHTS, parsedate_to_datetime(r.headers["last-modified"]).strftime("%Y%m%d")

    # --- sizes -----------------------------------------------------------------------------------------------

    def _command(self, source: str, target: str, box: list[float] | None, zooms: tuple[int, int]) -> list[str]:
        where = [f"--bbox={','.join(str(v) for v in box)}"] if box else []
        return [self.tool, "extract", source, target, *where, f"--minzoom={zooms[0]}", f"--maxzoom={zooms[1]}"]

    def _size(self, source: str, box: list[float] | None, zooms: tuple[int, int]) -> int:
        try:
            r = subprocess.run([*self._command(source, "unused.pmtiles", box, zooms), "--dry-run"], capture_output=True,
                               text=True, timeout=90, check=False)
        except FileNotFoundError:
            raise MapError("the server can't cut maps: pmtiles isn't installed there", 503) from None
        except subprocess.TimeoutExpired:
            raise MapError("the public map files don't answer now", 503) from None
        found = SIZE.search(r.stdout + r.stderr)
        if r.returncode or not found:
            log.warning("no size: %s", (r.stdout + r.stderr)[-500:])
            raise MapError("the size can't be found out now", 503)
        return int(float(found[1]) * UNITS[found[2]])

    def world_bytes(self) -> int:
        world = self.areas.get(WORLD)
        if world and world["files"]:
            return sum(f["bytes"] for f in world["files"])
        source, build = self.newest()["map"]
        if not self._world_bytes or self._world_bytes[0] != build:
            self._world_bytes = (build, self._size(source, None, (0, OVERVIEW)))
        return self._world_bytes[1]

    def estimate(self, box: list[float]) -> dict:
        """About how large an area gets, and the overview that a device needs with its first one."""
        box, newest = check_box(box), self.newest()
        with ThreadPoolExecutor(3) as pool:
            sizes = {part: pool.submit(self._size, newest[part][0], box, zooms) for part, zooms in ZOOMS.items()}
            world = pool.submit(self.world_bytes)
            out = {part: f.result() for part, f in sizes.items()}
            return {**out, "bytes": sum(out.values()), "world": world.result(), "most": MAX_BYTES}

    # --- changing --------------------------------------------------------------------------------------------

    def add(self, name: str, box: list[float]) -> dict:
        """Cut an area, unless the same box is there already."""
        box = check_box(box)
        if same := self._same(box):
            self.world()
            return self.update(same["id"]) if same["error"] else dict(same)
        size = self.estimate(box)
        if size["bytes"] > MAX_BYTES:
            raise MapError(f"this area would take {size['bytes'] / 1e9:.1f} GB, and at most {MAX_BYTES / 1e9:.0f} GB "
                           "are possible: make the box smaller")
        self._room(size["bytes"] + size["world"])
        self.world()  # first, because every area needs it
        with self.lock:  # another device may have asked for the same one in the meantime
            return dict(self._same(box) or self._new(new_id(), " ".join(name.split())[:80] or "Area", box, size["bytes"]))

    def _same(self, box: list[float]) -> dict | None:
        with self.lock:
            return next((a for a in self.areas.values() if a["box"] == box), None)

    def _new(self, id: str, name: str, box: list[float] | None, about: int) -> dict:
        with self.lock:
            area = {"id": id, "name": name, "box": box, "added": now(), "about": about, "files": [], "waiting": True,
                    "error": None}
            self.areas[id] = area
            self._save(area)
            self._wake()
            return dict(area)

    def world(self) -> dict:
        """The world overview, cut when it is first asked for."""
        with self.lock:
            if there := self.areas.get(WORLD):
                if there["error"]:
                    self.update(WORLD)
                return dict(there)
        about = self.world_bytes()
        self._room(about)
        with self.lock:
            return dict(self.areas[WORLD]) if WORLD in self.areas else self._new(WORLD, "World overview", None, about)

    def update(self, id: str) -> dict:
        """Cut it again from the newest build. What is there stays until the new one is ready."""
        with self.lock:
            area = self.areas.get(id)
            if area is None:
                raise MapError("this area isn't on the server any more", 404)
            area.update(waiting=True, error=None)
            self._save(area)
            self._wake()
            return dict(area)

    def remove(self, id: str) -> None:
        with self.lock:
            area = self.areas.pop(id, None)
            if area is None:
                raise MapError("this area isn't on the server any more", 404)
            (self.directory / f"{id}.json").unlink(missing_ok=True)
            for f in area["files"]:
                (self.directory / f["name"]).unlink(missing_ok=True)
            if self._cutting == id and self._process:
                self._process.terminate()

    def _room(self, needed: int) -> None:
        self.directory.mkdir(parents=True, exist_ok=True)
        if shutil.disk_usage(self.directory).free < needed + SPARE:
            raise MapError("the server's disk is too full for this area", 507)

    # --- cutting, one at a time ------------------------------------------------------------------------------

    def resume(self) -> None:
        """At the start: whatever was still to be cut."""
        for part in self.directory.glob("*.part") if self.directory.is_dir() else []:
            part.unlink(missing_ok=True)
        self._stopping = False
        self._wake()

    def stop(self) -> None:
        with self.lock:
            self._stopping = True
            if self._process:
                self._process.terminate()
        if self._thread:
            self._thread.join(5)

    def _wake(self) -> None:
        with self.lock:
            if self._thread is None and not self._stopping and any(a["waiting"] for a in self.areas.values()):
                self._thread = threading.Thread(target=self._work, name="mirador-maps", daemon=True)
                self._thread.start()

    def _work(self) -> None:
        while True:
            with self.lock:
                # The overview first: every area needs it.
                waiting = sorted((a for a in self.areas.values() if a["waiting"]),
                                 key=lambda a: (a["id"] != WORLD, a["added"]))
                if not waiting or self._stopping:
                    self._thread = self._cutting = None
                    return
                area = waiting[0]
                self._cutting = area["id"]
            try:
                files = self._cut(area)
            except Removed:
                continue
            except Exception as e:  # a cut must never stop the server, nor the next cut
                if not isinstance(e, MapError):
                    log.exception("cutting %s failed", area["id"])
                self._finish(area, error=str(e) if isinstance(e, MapError) else "cutting this area failed")
            else:
                self._finish(area, files=files)

    def _finish(self, area: dict, files: list[dict] | None = None, error: str | None = None) -> None:
        with self.lock:
            if self.areas.get(area["id"]) is not area:  # removed meanwhile
                for f in files or []:
                    (self.directory / f["name"]).unlink(missing_ok=True)
                return
            old = {f["name"] for f in area["files"]} if files else set()
            area.update(waiting=False, error=error, **({"files": files} if files else {}))
            area.pop("progress", None)
            self._save(area)
            for name in old - {f["name"] for f in files or []}:
                (self.directory / name).unlink(missing_ok=True)
        log.info("area %s: %s", area["id"], error or f"{sum(f['bytes'] for f in area['files']) / 1e6:.1f} MB")

    def _cut(self, area: dict) -> list[dict]:
        newest = self.newest()
        parts = {"map": (0, OVERVIEW)} if area["id"] == WORLD else ZOOMS
        there = {f["name"]: f for f in area["files"]}
        out = []
        for i, (part, zooms) in enumerate(parts.items()):
            source, build = newest[part]
            name = f"{area['id']}-{part}-{build}.pmtiles"
            if name in there:  # this part has no newer build
                out.append(there[name])
                continue
            temporary = self.directory / f"{name}.part"

            def told(percent: int, i: int = i) -> None:
                area["progress"] = (i * 100 + percent) // len(parts)
            try:
                self._extract(area, self._command(source, str(temporary), area["box"], zooms), told)
                size, pieces = temporary.stat().st_size, checksums(temporary)
                if self.areas.get(area["id"]) is not area:
                    raise Removed
                os.replace(temporary, self.directory / name)
            finally:
                temporary.unlink(missing_ok=True)
            out.append({"part": part, "name": name, "build": build, "bytes": size, "pieces": pieces,
                        "minzoom": zooms[0], "maxzoom": zooms[1]})
        return out

    def _extract(self, area: dict, command: list[str], told: Callable[[int], None]) -> None:
        told(0)
        try:
            with self.lock:
                if self._stopping or self.areas.get(area["id"]) is not area:
                    raise Removed
                process = self._process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        except FileNotFoundError:
            raise MapError("the server can't cut maps: pmtiles isn't installed there") from None
        tail = b""
        assert process.stdout
        while chunk := process.stdout.read1(4096):  # its progress bar is one line that is written over
            tail = (tail + chunk)[-2000:]
            if percent := re.findall(rb"(\d+)% \|", tail):
                told(min(int(percent[-1]), 100))
        code = process.wait()
        with self.lock:
            self._process = None
            if self._stopping or self.areas.get(area["id"]) is not area:
                raise Removed
        if code:
            log.warning("pmtiles: %s", tail[-600:].decode(errors="replace"))
            raise MapError("the public map files stopped answering while the area was cut")


def checksums(path: Path) -> list[str]:
    """SHA-256 of every piece, so that a device can check each one as it arrives."""
    with path.open("rb") as f:
        return [hashlib.sha256(data).hexdigest() for data in iter(lambda: f.read(PIECE), b"")]
