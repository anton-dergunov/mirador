// The countries' borders, a file of the app itself: loaded when a map is first drawn, and stored for offline use with the rest.
import type { Feature, FeatureCollection, LineString, MultiPolygon, Position } from "geojson";
import type { Land } from "../../core/land";
import address from "./countries.json?url";
import { shapeOf, type BorderFile, type Shape } from "./shape";

let file: BorderFile | undefined, asking: Promise<BorderFile | undefined> | undefined;
export const borders = () => file;
/** Nothing when it can't be had now; it is asked for again the next time. */
export const loadBorders = (): Promise<BorderFile | undefined> => (asking ??= fetch(address).then(async (r) => (r.ok ? (file = (await r.json()) as BorderFile) : undefined)).catch(() => undefined).finally(() => { if (!file) asking = undefined; }));

const shapes = new Map<string, Shape | undefined>();
function shape(land: Land): Shape | undefined {
  if ("place" in land) { const { polygons } = land.place.border!, rings = polygons.flat(); return { polygons, rings, lines: rings }; }
  if (!file) return undefined; if (!shapes.has(land.code)) shapes.set(land.code, shapeOf(file, land.code)); return shapes.get(land.code);
}
const WORLD: Position[] = [[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]], nothing: FeatureCollection<never> = { type: "FeatureCollection", features: [] };
const lines = (list: Position[][]): FeatureCollection<LineString> => ({ type: "FeatureCollection", features: list.map((coordinates) => ({ type: "Feature", geometry: { type: "LineString", coordinates }, properties: {} })) });

/** The highlighted land (`land` 1) and everything else, to be veiled (`land` 0), and the line around the land. */
export function spotlight(land: Land | undefined): { veil: FeatureCollection<MultiPolygon>; edge: FeatureCollection<LineString> } | undefined {
  const s = land && shape(land); if (!s) return undefined;
  // The land's outer rings are holes in the veil, and its own holes (Lesotho in South Africa) are veiled again.
  const polygons = [[WORLD, ...s.polygons.map((p) => p[0])], ...s.polygons.flatMap((p) => p.slice(1).map((r) => [r]))];
  return { veil: { type: "FeatureCollection", features: [polygons, s.polygons].map((coordinates, land) => ({ type: "Feature", geometry: { type: "MultiPolygon", coordinates }, properties: { land } })) }, edge: lines(s.lines) };
}
export function tinted(codes: string[]): { land: FeatureCollection<MultiPolygon>; edge: FeatureCollection<LineString> } {
  const all = codes.flatMap((code) => shape({ code }) ?? []);
  return { land: all.length ? { type: "FeatureCollection", features: all.map((s): Feature<MultiPolygon> => ({ type: "Feature", geometry: { type: "MultiPolygon", coordinates: s.polygons }, properties: {} })) } : nothing, edge: lines(all.flatMap((s) => s.lines)) };
}
export { nothing };
