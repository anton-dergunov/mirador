// The main part of a country, which the map shows whole: France without Guiana, the USA without Alaska (D77).
type Ring = number[][];
/** West, south, east and north. East is above 180 for what lies across the date line. */
export type Frame = [west: number, south: number, east: number, north: number];

const KM = 111.2, cos = (lat: number) => Math.cos((lat * Math.PI) / 180);
/** As large as this part of the largest piece, or this near to one that belongs: in km. */
const LARGE = 0.3, NEAR = 200;

/** In square kilometres, roughly. */
function area(ring: Ring): number {
  let sum = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) sum += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return (Math.abs(sum) / 2) * cos(ring.reduce((n, p) => n + p[1], 0) / ring.length) * KM * KM;
}
const boxOf = (ring: Ring): Frame => ring.reduce<Frame>((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
const join = (a: Frame, b: Frame): Frame => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
function gap(a: Frame, b: Frame): number {
  const x = Math.max(0, a[0] - b[2], b[0] - a[2]), y = Math.max(0, a[1] - b[3], b[1] - a[3]);
  return Math.hypot(x * cos((a[1] + a[3] + b[1] + b[3]) / 4), y) * KM;
}

/** The box around the largest piece, those nearly as large, and whatever is near one of these, step by step. */
export function mainPart(polygons: Ring[][]): Frame {
  const outer = polygons.map((p) => p[0]), wide = outer.map(boxOf);
  // Pieces on both sides of the date line belong side by side.
  const across = wide.some((b) => b[0] <= -179.9) && wide.some((b) => b[2] >= 179.9), pieces = outer.map((r) => (across ? r.map(([x, y]) => [x < 0 ? x + 360 : x, y]) : r)).map((r) => ({ km2: area(r), box: boxOf(r) })).sort((a, b) => b.km2 - a.km2);
  const main = pieces.filter((p) => p.km2 >= LARGE * pieces[0].km2).map((p) => p.box); let rest = pieces.filter((p) => p.km2 < LARGE * pieces[0].km2).map((p) => p.box);
  for (let i = 0; i < main.length; i++) { const near = rest.filter((b) => gap(b, main[i]) < NEAR); main.push(...near); rest = rest.filter((b) => !near.includes(b)); }
  return main.reduce(join);
}
