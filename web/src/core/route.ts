// Routes: what a variant's stages add up to, the light copy of a route file, and writing GPX and KML again. All of it works
// on the device alone, without a server.
import type { Place, Route, RoutePart } from "../model.gen";
import { count, km } from "./format";
import { distance } from "./library";

/** [longitude, latitude], and the height where the file has one. */
export type RoutePoint = [lon: number, lat: number, height?: number];
export interface RouteLine { name: string | null; km: number; up: number | null; segments: RoutePoint[][] }
/** The light copy of a route file, as the server makes it (routes.py). */
export interface LightRoute { format: number; kind: "gpx" | "kml" | "kmz"; source: string | null; /** Where its heights are from: the terrain, or the file until the terrain could be asked. */ heights?: "terrain" | "file" | null; lines: RouteLine[]; named: { name: string; at: [number, number] }[] }
export type Files = ReadonlyMap<string, LightRoute>;
/** West, south, east and north. */
type Box = [number, number, number, number];

export const stages = (r: Pick<Route, "parts">) => r.parts.filter((p) => !p.detour), detours = (r: Pick<Route, "parts">) => r.parts.filter((p) => p.detour);
/** Without the detours. Nothing if it isn't known of every stage. */
const sum = (parts: RoutePart[], of: (p: RoutePart) => number | null | undefined) => (parts.length && parts.every((p) => of(p) != null) ? parts.reduce((n, p) => n + of(p)!, 0) : undefined);
export const lengthOf = (r: Pick<Route, "parts">) => sum(stages(r), (p) => p.distanceKm), climbOf = (r: Pick<Route, "parts">) => sum(stages(r), (p) => p.ascentM);
/** Every way to measure it gives another number, so it is never said more exactly than this. */
export const metres = (m: number) => { const step = m < 300 ? 10 : m < 2000 ? 50 : 100; return `about ${(Math.round(m / step) * step).toLocaleString("en-GB")} m up`; };
export const measures = (length?: number | null, up?: number | null) => [length != null && km(length), up != null && (up < 10 ? "flat" : metres(up))].filter(Boolean).join(" · ");
/** What a variant is called: its own name, or what it is made of. */
export const called = (r: Pick<Route, "parts" | "name">) => { const n = stages(r).length; return r.name || (n > 1 ? count(n, "stage") : "One line"); };

/** One line of a variant that is drawn, with its place among the parts. */
export interface Drawn { index: number; detour: boolean; name?: string | null; km: number; segments: RoutePoint[][] }
/** The lines that are on this device. */
export const drawn = (r: Pick<Route, "parts">, files: Files): Drawn[] => r.parts.flatMap((p, index) => { const line = files.get(p.file)?.lines[p.line ?? 0]; return line ? [{ index, detour: !!p.detour, name: p.name, km: line.km, segments: line.segments }] : []; });
/** Those that the page is about: the part that was chosen, or everything but the detours. */
export const looked = (lines: Drawn[], only?: number) => lines.filter((l) => (only === undefined ? !l.detour : l.index === only));
export function boxOf(lines: Pick<Drawn, "segments">[]): Box | undefined {
  let box: Box | undefined;
  for (const l of lines) for (const s of l.segments) for (const [x, y] of s) box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y];
  return box;
}
/** The named points of the files of these parts, such as water or a hut, each once. */
export const namedOf = (parts: RoutePart[], files: Files) => [...new Map([...new Set(parts.map((p) => p.file))].flatMap((f) => files.get(f)?.named ?? []).map((n) => [`${n.name}|${n.at}`, n])).values()];

// ---- along the line: the profile, and what lies near it
export interface Step { km: number; at: [lon: number, lat: number]; height?: number }
/** Lines one after another, with how far each point is from the start. `pieces` are what lies between pauses, `starts` where
 *  each line begins. */
export interface Walk { km: number; pieces: Step[][]; starts: number[] }
export function walk(lines: Pick<Drawn, "km" | "segments">[]): Walk {
  let from = 0; const pieces: Step[][] = [], starts: number[] = [];
  for (const l of lines) {
    let far = 0; const own = l.segments.map((s) => s.map(([x, y, height], i): Step => { if (i) far += distance([s[i - 1][0], s[i - 1][1]], [x, y]); return { km: far, at: [x, y], height }; }));
    // The light line cuts the smallest bends, so it is a little shorter than the file says.
    const k = far ? l.km / far : 1; for (const s of own) for (const p of s) p.km = from + p.km * k;
    pieces.push(...own); starts.push(from); from += l.km;
  }
  return { km: from, pieces, starts };
}
/** The lowest and the highest point. Nothing unless the height is known everywhere. */
export function heightsOf(w: Walk): { low: number; high: number } | undefined {
  let low = Infinity, high = -Infinity;
  for (const s of w.pieces) for (const { height } of s) { if (height === undefined) return undefined; low = Math.min(low, height); high = Math.max(high, height); }
  return low <= high ? { low, high } : undefined;
}
/** The spot so far along the line. */
export function spotAt(w: Walk, far: number): Step | undefined {
  const d = Math.min(Math.max(far, 0), w.km), piece = w.pieces.findLast((s) => s[0].km <= d) ?? w.pieces[0]; if (!piece) return undefined;
  let a = 0, b = piece.length - 1; while (b - a > 1) { const mid = (a + b) >> 1; if (piece[mid].km <= d) a = mid; else b = mid; }
  const p = piece[a], q = piece[b], t = q.km > p.km ? Math.min(1, Math.max(0, (d - p.km) / (q.km - p.km))) : 0, mix = (x: number, y: number) => x + (y - x) * t;
  return { km: d, at: [mix(p.at[0], q.at[0]), mix(p.at[1], q.at[1])], height: p.height === undefined || q.height === undefined ? undefined : mix(p.height, q.height) };
}
/** How far from the line a place still counts as near, in km: more for a long route and on wheels, or a walk in a city would
 *  list half of it. */
export const reach = (length: number, wheels: boolean) => Math.min(Math.max(length * 0.05, 0.5), wheels ? 5 : 2);
export interface Beside { place: Place; /** How far off the line, and how far along it. */ off: number; km: number }
/** On the way back past the same place, the first time counts, unless it is this much nearer then. */
const SAME = 0.02;
export function beside(w: Walk, places: { place: Place; at: [number, number] }[], within: number): Beside[] {
  const box = boxOf([{ segments: w.pieces.map((s) => s.map((p) => p.at)) }]); if (!box) return [];
  const high = within / 110.54, out: Beside[] = [];
  for (const { place, at: [x, y] } of places) {
    const east = 111.32 * Math.cos((y * Math.PI) / 180), wide = within / east; if (x < box[0] - wide || x > box[2] + wide || y < box[1] - high || y > box[3] + high) continue;
    let off = Infinity, there = Infinity, far = 0;
    for (const s of w.pieces) for (let i = 1; i < s.length; i++) {
      const ax = (s[i - 1].at[0] - x) * east, ay = (s[i - 1].at[1] - y) * 110.54, dx = (s[i].at[0] - x) * east - ax, dy = (s[i].at[1] - y) * 110.54 - ay, whole = dx * dx + dy * dy;
      const t = whole ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / whole)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < there - SAME) { there = d; far = s[i - 1].km + (s[i].km - s[i - 1].km) * t; }
      off = Math.min(off, d);
    }
    if (off <= within) out.push({ place, off, km: far });
  }
  return out.sort((a, b) => a.km - b.km || a.off - b.off);
}
/** "at 12 km · 300 m off" */
export const besideLine = ({ off, km: far }: Pick<Beside, "off" | "km">) => `${far < 0.05 ? "at the start" : `at ${km(far)}`} · ${off < 0.1 ? "on the route" : `${km(off)} off`}`;
/** The map's zoom from which a line is this many pixels long, so that it can be told apart from a dot. */
const SEEN = 60;
export const seenFrom = ([w, s, e, n]: Box) => Math.log2((SEEN * 360) / (512 * Math.max(e - w, (n - s) / Math.cos((((s + n) / 2) * Math.PI) / 180), 1e-6)));

// ---- out again, for other apps and devices
export type Format = "gpx" | "kml";
export const mime: Record<Format, string> = { gpx: "application/gpx+xml", kml: "application/vnd.google-earth.kml+xml" };
// Characters that XML can't hold at all are left out.
const text = (s: string) => s.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, "").replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
interface Out { name: string; lines: { name: string; segments: RoutePoint[][] }[]; named: LightRoute["named"] }
/** As tracks, never as a "route": many GPS devices take only a few points of those, and work out the way between them anew (D99). */
export const gpx = ({ name, lines, named }: Out) => `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Mirador" xmlns="http://www.topografix.com/GPX/1/1">
<metadata><name>${text(name)}</name></metadata>
${named.map((n) => `<wpt lat="${n.at[1]}" lon="${n.at[0]}"><name>${text(n.name)}</name></wpt>\n`).join("")}${lines.map((l) => `<trk><name>${text(l.name)}</name>${l.segments.map((s) => `<trkseg>\n${s.map(([x, y, z]) => `<trkpt lat="${y}" lon="${x}">${z === undefined ? "" : `<ele>${z}</ele>`}</trkpt>`).join("\n")}\n</trkseg>`).join("")}</trk>`).join("\n")}
</gpx>
`;
export const kml = ({ name, lines, named }: Out) => `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${text(name)}</name>
<Style id="route"><LineStyle><color>ff8f1ea8</color><width>4</width></LineStyle></Style>
${named.map((n) => `<Placemark><name>${text(n.name)}</name><Point><coordinates>${n.at.join()}</coordinates></Point></Placemark>\n`).join("")}${lines.map((l) => { const all = l.segments.map((s) => `<LineString><tessellate>1</tessellate><coordinates>${s.map((p) => p.join()).join(" ")}</coordinates></LineString>`).join(""); return `<Placemark><name>${text(l.name)}</name><styleUrl>#route</styleUrl>${l.segments.length > 1 ? `<MultiGeometry>${all}</MultiGeometry>` : all}</Placemark>`; }).join("\n")}
</Document></kml>
`;
/** A whole variant, or one part of it, as a file with a name that says what it is. Nothing while a line isn't on this device. */
export function write(format: Format, place: string, r: Pick<Route, "parts" | "name">, files: Files, only?: number): { name: string; type: string; body: string } | undefined {
  const parts = only === undefined ? r.parts : [r.parts[only]], lines = drawn({ parts: parts as Route["parts"] }, files); if (!parts[0] || lines.length !== parts.length) return undefined;
  const numbered = stages(r), one = (p: RoutePart) => (p.detour ? (p.name ?? "Detour") : numbered.length > 1 ? `${numbered.indexOf(p) + 1} ${p.name ?? "Stage"}` : (p.name ?? place));
  const title = [place, only !== undefined ? (numbered.length > 1 || parts[0].detour ? one(parts[0]) : undefined) : r.name !== place ? r.name : undefined].filter(Boolean).join(", ");
  const out = { name: title, lines: lines.map((l, i) => ({ name: numbered.length > 1 || parts[i].detour ? one(parts[i]) : title, segments: l.segments })), named: namedOf(parts, files) };
  return { name: `${title.replace(/[\p{Cc}\\/:*?"<>|]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100)}.${format}`, type: mime[format], body: (format === "gpx" ? gpx : kml)(out) };
}
