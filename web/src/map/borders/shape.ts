// A country's shape out of the border file: rings to fill, and lines to draw. The lines leave out what isn't a border: the date
// line, where shapes are only cut in two, and the edges that the file leaves out itself.
import { feature, mesh } from "topojson-client";
import type { GeometryObject, Topology } from "topojson-specification";
import type { MultiPolygon, Polygon } from "geojson";

type At = number[];
export interface BorderFile { frames: Record<string, number[]>; lines: Record<string, number[]>; topology: Topology }
export interface Shape { polygons: At[][][]; rings: At[][]; lines: At[][] }

const cut = ([x, y]: At) => Math.abs(x) > 179.98 || y < -89.9;
/** A line without its parts along the date line and the pole. */
export function withoutCuts(line: At[]): At[][] {
  const out: At[][] = []; let now: At[] = [];
  line.forEach((p, i) => { if (i && cut(p) && cut(line[i - 1])) { if (now.length > 1) out.push(now); now = []; } now.push(p); });
  if (now.length > 1) out.push(now); return out;
}
export function shapeOf(file: BorderFile, code: string): Shape | undefined {
  const object = file.topology.objects[code]; if (!object) return undefined;
  const { geometry } = feature(file.topology, object as GeometryObject) as unknown as { geometry: Polygon | MultiPolygon }, polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const lines = mesh(file.topology, { type: "MultiLineString", arcs: file.lines[code].map((i) => [i]) } as never).coordinates;
  return { polygons, rings: polygons.flat(), lines: lines.flatMap(withoutCuts) };
}
