export type LngLat = [lng: number, lat: number];

export interface TrackPoint { t: number; lat: number; lng: number; accuracy: number; altitude: number | null }

const escape = (text: string) => text.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);

/** A GPX file with one segment per unbroken stretch, so that a gap isn't drawn as a straight line. */
export function writeGpx(name: string, segments: TrackPoint[][]): string {
  const point = (p: TrackPoint) =>
    `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">` +
    (p.altitude === null ? "" : `<ele>${p.altitude.toFixed(1)}</ele>`) +
    `<time>${new Date(p.t).toISOString()}</time></trkpt>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Mirador offline map test" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>${escape(name)}</name>
${segments.filter((s) => s.length).map((s) => `<trkseg>\n${s.map(point).join("\n")}\n</trkseg>`).join("\n")}
</trk>
</gpx>
`;
}

export function readGpx(text: string): { name: string; lines: LngLat[][] } {
  const xml = new DOMParser().parseFromString(text, "application/xml");
  const lines = [...xml.getElementsByTagName("trkseg")].map((segment) =>
    [...segment.getElementsByTagName("trkpt")].map((p): LngLat => [Number(p.getAttribute("lon")), Number(p.getAttribute("lat"))]));
  return { name: xml.getElementsByTagName("name")[0]?.textContent ?? "Route", lines };
}

export function metresBetween(a: LngLat, b: LngLat): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}
