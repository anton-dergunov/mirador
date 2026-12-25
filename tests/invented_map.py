"""An invented world as PMTiles files, for the tests here and in web/e2e: python tests/invented_map.py DIRECTORY [KB].

The world is one sheet of water up to zoom 6. Around Harbour Town there is land up to zoom 14, and a hill in the heights.
Every shape carries the zoom level of its tile as `z`, so that a test can see from which tile a spot was drawn. KB adds
that much noise to each detailed tile, so that a download takes several pieces.
"""

import gzip
import io
import math
import random
import sys
from pathlib import Path

from PIL import Image
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer

BOX = (5.0, 60.0, 5.4, 60.2)  # west, south, east, north


def varint(n: int) -> bytes:
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    return bytes([*out, n])


def field(number: int, data: bytes | int) -> bytes:
    if isinstance(data, int):
        return varint(number << 3) + varint(data)
    return varint(number << 3 | 2) + varint(len(data)) + data


def vector_tile(layer: str, z: int, noise: bytes = b"") -> bytes:
    """One square over the whole tile, in the vector tile format."""
    def zigzag(n: int) -> int:
        return n << 1 if n >= 0 else (-n << 1) - 1
    square = [9, zigzag(0), zigzag(0), 26, *(zigzag(n) for n in (4096, 0, 0, 4096, -4096, 0)), 15]
    feature = field(2, varint(0) + varint(0)) + field(3, 3) + field(4, b"".join(varint(n) for n in square))
    body = (field(15, 2) + field(1, layer.encode()) + field(2, feature) + field(3, b"z") + field(4, field(5, z))
            + (field(3, b"noise") + field(4, field(1, noise.hex().encode())) if noise else b"") + field(5, 4096))
    return gzip.compress(field(3, body), mtime=0)


def tiles(z: int, box: tuple[float, float, float, float]):
    n = 2**z

    def at(lon: float, lat: float) -> tuple[int, int]:
        y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2
        return min(int((lon + 180) / 360 * n), n - 1), min(max(int(y * n), 0), n - 1)
    (west, north), (east, south) = at(box[0], box[3]), at(box[2], box[1])
    return [(x, y) for x in range(west, east + 1) for y in range(north, south + 1)]


def write(path: Path, made: dict[int, bytes], kind: TileType, compression: Compression, zooms: tuple[int, int]) -> None:
    with path.open("wb") as f:
        w = Writer(f)
        for id in sorted(made):
            w.write_tile(id, made[id])
        w.finalize({"tile_type": kind, "tile_compression": compression, "min_zoom": zooms[0], "max_zoom": zooms[1],
                    "min_lon_e7": -1800000000, "min_lat_e7": -850000000, "max_lon_e7": 1800000000,
                    "max_lat_e7": 850000000, "center_zoom": 0, "center_lon_e7": 0, "center_lat_e7": 0},
                   {"attribution": "Invented"})


def world(path: Path, noise_kb: int = 0) -> Path:
    chance, made = random.Random(1), {}
    for z in range(7):
        same = vector_tile("water", z)
        made.update({zxy_to_tileid(z, x, y): same for x in range(2**z) for y in range(2**z)})
    for z in range(7, 15):
        for x, y in tiles(z, BOX):
            made[zxy_to_tileid(z, x, y)] = vector_tile("landcover", z, chance.randbytes(noise_kb * 1024))
    write(path, made, TileType.MVT, Compression.GZIP, (0, 14))
    return path


def heights(path: Path) -> Path:
    """A round hill of 800 m in every tile, coded as Mapterhorn does it (terrarium)."""
    size, image = 128, Image.new("RGB", (128, 128))
    for x in range(size):
        for y in range(size):
            metres = max(0.0, 800 * (1 - math.hypot(x - 64, y - 64) / 64)) + 32768
            image.putpixel((x, y), (int(metres // 256), int(metres % 256), int(metres * 256 % 256)))
    out = io.BytesIO()
    image.resize((512, 512), Image.Resampling.NEAREST).save(out, "WEBP", lossless=True)
    made = {zxy_to_tileid(z, x, y): out.getvalue() for z in range(5, 13) for x, y in tiles(z, BOX)}
    write(path, made, TileType.WEBP, Compression.NONE, (5, 12))
    return path


if __name__ == "__main__":
    directory = Path(sys.argv[1])
    directory.mkdir(parents=True, exist_ok=True)
    world(directory / "world.pmtiles", int(sys.argv[2]) if len(sys.argv) > 2 else 0)
    heights(directory / "heights.pmtiles")
