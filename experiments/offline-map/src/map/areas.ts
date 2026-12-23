import type { Box, MapFile } from "../storage/catalog";

/** The west, south, east and north edges of a map tile, in degrees. */
export function tileBox(z: number, x: number, y: number): Box {
  const n = 2 ** z;
  const lat = (row: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / n))) * 180) / Math.PI;
  return [(x / n) * 360 - 180, lat(y + 1), ((x + 1) / n) * 360 - 180, lat(y)];
}

/** The files that can hold a tile. A tile across a border is in both files, and whole in each of them. */
export function filesForTile<T extends Pick<MapFile, "minzoom" | "maxzoom" | "bbox">>(files: T[], z: number, x: number, y: number): T[] {
  const [west, south, east, north] = tileBox(z, x, y);
  return files.filter(({ minzoom, maxzoom, bbox }) =>
    z >= minzoom && z <= maxzoom && (!bbox || (bbox[0] < east && bbox[2] > west && bbox[1] < north && bbox[3] > south)));
}
