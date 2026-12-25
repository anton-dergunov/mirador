// Boxes on the map: around my places, and which tiles they touch.
/** West, south, east and north, in degrees. */
export type Box = [west: number, south: number, east: number, north: number];
type At = [lon: number, lat: number];

const KM = 1 / 111.2;
/** At least this much around the outermost places, in km, and this part of the box. */
const LEAST = 3, PART = 0.12;
const tidy = (b: Box): Box => { const t = (v: number, most: number) => +Math.min(most, Math.max(-most, v)).toFixed(4); return [t(b[0], 180), t(b[1], 85), t(b[2], 180), t(b[3], 85)]; };

/** The box of an area: its places and a margin. Nothing without a place. */
export function boxAround(places: At[]): Box | undefined {
  if (!places.length) return undefined;
  const x = places.map((p) => p[0]), y = places.map((p) => p[1]), [w, s, e, n] = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)];
  const up = Math.max(LEAST * KM, (n - s) * PART), aside = Math.max((LEAST * KM) / Math.max(0.1, Math.cos((((s + n) / 2) * Math.PI) / 180)), (e - w) * PART);
  return tidy([w - aside, s - up, e + aside, n + up]);
}
/** The middle part of what is in view, so that its corners can be seen and taken. */
export function boxWithin([w, s, e, n]: Box, part = 0.7): Box {
  const x = (w + e) / 2, y = (s + n) / 2, dx = ((e - w) / 2) * part, dy = ((n - s) / 2) * part;
  return tidy([x - dx, y - dy, x + dx, y + dy]);
}
/** One corner moved, by where it stands: west or east (0 or 2), south or north (1 or 3). The box never turns inside out. */
export function withCorner(b: Box, side: 0 | 2, end: 1 | 3, [lon, lat]: At): Box {
  const out: Box = [...b], gap = 0.002;
  out[side] = side === 0 ? Math.min(lon, b[2] - gap) : Math.max(lon, b[0] + gap); out[end] = end === 1 ? Math.min(lat, b[3] - gap) : Math.max(lat, b[1] + gap);
  return tidy(out);
}
export const holds = (b: Box, [lon, lat]: At) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];

/** The edges of a tile. */
export function tileBox(z: number, x: number, y: number): Box {
  const n = 2 ** z, lat = (row: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * row) / n))) * 180) / Math.PI;
  return [(x / n) * 360 - 180, lat(y + 1), ((x + 1) / n) * 360 - 180, lat(y)];
}
/** The tile that a spot is on. */
export function tileAt(z: number, [lon, lat]: At): [x: number, y: number] {
  const n = 2 ** z, within = (v: number) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  return [within(((lon + 180) / 360) * n), within(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n)];
}
/** Whether a file can hold a tile. A tile across a border is in both files, and whole in each. */
export function covers(file: { minzoom: number; maxzoom: number }, box: Box | null, z: number, x: number, y: number): boolean {
  if (z < file.minzoom || z > file.maxzoom) return false;
  if (!box) return true;
  const [w, s, e, n] = tileBox(z, x, y);
  return box[0] < e && box[2] > w && box[1] < n && box[3] > s;
}
