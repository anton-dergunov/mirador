// Routes: what a variant's stages add up to, the light copy of a route file, and writing GPX and KML again. All of it works
// on the device alone, without a server.
import type { Route, RoutePart } from "../model.gen";
import { count, km } from "./format";

/** [longitude, latitude], and the height where the file has one. */
export type RoutePoint = [lon: number, lat: number, height?: number];
export interface RouteLine { name: string | null; km: number; up: number | null; segments: RoutePoint[][] }
/** The light copy of a route file, as the server makes it (routes.py). */
export interface LightRoute { format: number; kind: "gpx" | "kml" | "kmz"; source: string | null; lines: RouteLine[]; named: { name: string; at: [number, number] }[] }
export type Files = ReadonlyMap<string, LightRoute>;
/** West, south, east and north. */
type Box = [number, number, number, number];

export const stages = (r: Pick<Route, "parts">) => r.parts.filter((p) => !p.detour), detours = (r: Pick<Route, "parts">) => r.parts.filter((p) => p.detour);
/** Without the detours. Nothing if it isn't known of every stage. */
const sum = (parts: RoutePart[], of: (p: RoutePart) => number | null | undefined) => (parts.length && parts.every((p) => of(p) != null) ? parts.reduce((n, p) => n + of(p)!, 0) : undefined);
export const lengthOf = (r: Pick<Route, "parts">) => sum(stages(r), (p) => p.distanceKm), climbOf = (r: Pick<Route, "parts">) => sum(stages(r), (p) => p.ascentM);
/** Two files of the same trail differ by a third in how much it climbs, so it is never said more exactly than this. */
export const metres = (m: number) => { const step = m < 300 ? 10 : m < 2000 ? 50 : 100; return `about ${(Math.round(m / step) * step).toLocaleString("en-GB")} m up`; };
export const measures = (length?: number | null, up?: number | null) => [length != null && km(length), up != null && (up < 10 ? "flat" : metres(up))].filter(Boolean).join(" · ");
/** What a variant is called: its own name, or what it is made of. */
export const called = (r: Pick<Route, "parts" | "name">) => { const n = stages(r).length; return r.name || (n > 1 ? count(n, "stage") : "One line"); };

/** One line of a variant that is drawn, with its place among the parts. */
export interface Drawn { index: number; detour: boolean; name?: string | null; segments: RoutePoint[][] }
/** The lines that are on this device. */
export const drawn = (r: Pick<Route, "parts">, files: Files): Drawn[] => r.parts.flatMap((p, index) => { const line = files.get(p.file)?.lines[p.line ?? 0]; return line ? [{ index, detour: !!p.detour, name: p.name, segments: line.segments }] : []; });
export function boxOf(lines: Pick<Drawn, "segments">[]): Box | undefined {
  let box: Box | undefined;
  for (const l of lines) for (const s of l.segments) for (const [x, y] of s) box = box ? [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)] : [x, y, x, y];
  return box;
}
/** The named points of the files of these parts, such as water or a hut, each once. */
export const namedOf = (parts: RoutePart[], files: Files) => [...new Map([...new Set(parts.map((p) => p.file))].flatMap((f) => files.get(f)?.named ?? []).map((n) => [`${n.name}|${n.at}`, n])).values()];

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
