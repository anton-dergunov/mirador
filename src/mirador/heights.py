"""Heights from the terrain, for routes (docs/architecture.md, "Files").

Files say very different things about how much the same trail climbs, and some say nothing. So all routes are measured on
the same ground: Mapterhorn's height tiles, which the map's hills are drawn from too (D104). Tiles are only in memory, and
only a few of them are unpacked at a time, because the container has 512 MB.
"""

from __future__ import annotations

import io
import logging
import math
import mmap
import threading
import time
from collections import OrderedDict
from collections.abc import Callable, Iterable, Sequence
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx
from PIL import Image

from .fetch import AGENT

log = logging.getLogger("mirador.heights")

TILES = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"
SIZE = 512  # pixels on each side of a tile
FINEST, COARSEST = 12, 5  # zoom; the finest is about 12 m for each pixel in Britain
MOST = 150  # tiles for one file: a longer route is measured on coarser ones
AT_ONCE = 6
UNPACKED = 6  # tiles held unpacked, 0.8 MB each
LONGEST = 40.0  # seconds for all tiles of a file
REST = 300.0  # and how long the service is left alone after it failed

Tile = tuple[int, int, int]
Spot = Sequence[float]  # longitude, latitude, and whatever follows


class HeightError(Exception):
    """The heights can't be had now."""


def _pixel(spot: Spot, z: int) -> tuple[float, float]:
    """Where a spot is on the whole map, in pixels, counted between the middles of pixels."""
    whole = 2**z * SIZE
    lat = math.radians(max(-85.0, min(85.0, spot[1])))
    return (spot[0] + 180) / 360 * whole - 0.5, (1 - math.asinh(math.tan(lat)) / math.pi) / 2 * whole - 0.5


class Heights:
    """`source` is a local file in place of the internet, and `get` a way to ask for one tile; both are for tests."""

    def __init__(self, source: str | None = None, get: Callable[[Tile], bytes | None] | None = None):
        self.source, self._given = source, get
        self._until = -math.inf

    def of(self, spots: Sequence[Spot]) -> list[float]:
        """The height of every spot, in metres. Over the sea there are no tiles, and it is 0."""
        if time.monotonic() < self._until:
            raise HeightError("the service for heights didn't answer a moment ago")
        for z in range(FINEST, COARSEST - 1, -1):
            wanted = dict.fromkeys(t for s in spots for t in self._around(s, z))
            if len(wanted) <= MOST:
                break
        try:
            packed = self._fetch(list(wanted))
            if not any(packed.values()):
                raise HeightError("there are no heights for any part of it")
            return self._read(spots, z, packed)
        except (httpx.HTTPError, OSError, ValueError, SyntaxError) as e:
            self._until = time.monotonic() + REST
            log.info("no heights: %s", type(e).__name__)
            raise HeightError("the service for heights doesn't answer") from e

    @staticmethod
    def _around(spot: Spot, z: int) -> Iterable[Tile]:
        x, y = _pixel(spot, z)
        n = 2**z
        west, east = math.floor(x) // SIZE, (math.floor(x) + 1) // SIZE
        north, south = max(0, math.floor(y) // SIZE), min(n - 1, (math.floor(y) + 1) // SIZE)
        return ((z, west % n, north),) if west == east and north == south else (
            (z, a % n, b) for a in {west, east} for b in {north, south})

    # --- tiles -----------------------------------------------------------------------------------------------

    def _fetch(self, tiles: list[Tile]) -> dict[Tile, bytes | None]:
        if self._given:
            return {t: self._given(t) for t in tiles}
        if self.source:
            from pmtiles.reader import Reader
            with Path(self.source).open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as m:
                reader = Reader(lambda at, n: m[at:at + n])
                return {t: reader.get(*t) for t in tiles}
        end = time.monotonic() + LONGEST
        with (httpx.Client(timeout=10, headers={"User-Agent": AGENT}, transport=httpx.HTTPTransport(retries=1)) as client,
              ThreadPoolExecutor(AT_ONCE) as pool):
            failed = threading.Event()

            def one(t: Tile) -> bytes | None:
                if failed.is_set() or time.monotonic() > end:
                    raise TimeoutError("the heights take too long")
                try:
                    r = client.get(TILES.format(z=t[0], x=t[1], y=t[2]))
                    if r.status_code == 404:
                        return None
                    r.raise_for_status()
                    return r.content
                except httpx.HTTPError:
                    failed.set()  # the others needn't wait for the same
                    raise
            return dict(zip(tiles, pool.map(one, tiles), strict=True))

    @staticmethod
    def _read(spots: Sequence[Spot], z: int, packed: dict[Tile, bytes | None]) -> list[float]:
        open_ones: OrderedDict[tuple[int, int], bytes | None] = OrderedDict()
        n = 2**z

        def tile(x: int, y: int) -> bytes | None:
            key = (x % n, max(0, min(n - 1, y)))
            if key in open_ones:
                open_ones.move_to_end(key)
                return open_ones[key]
            data = packed[(z, *key)]
            if data is not None:
                with Image.open(io.BytesIO(data)) as im:
                    if im.size != (SIZE, SIZE):
                        raise ValueError("not a tile of heights")
                    data = im.convert("RGB").tobytes()
            open_ones[key] = data
            if len(open_ones) > UNPACKED:
                open_ones.popitem(last=False)
            return data

        def at(x: int, y: int) -> float:
            data = tile(x // SIZE, y // SIZE)
            if data is None:
                return 0.0
            i = (y % SIZE * SIZE + x % SIZE) * 3
            return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768

        out = []
        for s in spots:
            x, y = _pixel(s, z)
            left, top = math.floor(x), math.floor(y)
            a, b = x - left, y - top
            out.append((at(left, top) * (1 - a) + at(left + 1, top) * a) * (1 - b)
                       + (at(left, top + 1) * (1 - a) + at(left + 1, top + 1) * a) * b)
        return out
