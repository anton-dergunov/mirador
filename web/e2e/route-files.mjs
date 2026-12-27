// Invented route files for the tests: two days over a pass, and the same trail in one go by another way.
const wave = (from, to, n, bend) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, s = Math.sin(t * Math.PI); return [from[0] + (to[0] - from[0]) * t + bend * s + 0.004 * Math.sin(t * 40), from[1] + (to[1] - from[1]) * t + 0.003 * Math.cos(t * 31) - 0.003, 300 + 700 * s]; });
const file = (name, line, points, named = "") => ({ name, mimeType: "application/gpx+xml", buffer: Buffer.from(`<?xml version="1.0"?>\n<gpx version="1.1" creator="invented" xmlns="http://www.topografix.com/GPX/1/1">${named}<trk><name>${line}</name><trkseg>${points.map(([x, y, z]) => `<trkpt lat="${y.toFixed(6)}" lon="${x.toFixed(6)}"><ele>${z.toFixed(1)}</ele></trkpt>`).join("")}</trkseg></trk></gpx>`) });
const a = [6, 61], b = [6.2, 61.06], c = [6.3, 61.18], one = wave(a, b, 160, 0.02), two = wave(b, c, 160, 0.05), other = wave(a, c, 260, -0.09);
const box = (points) => [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
export const routeFiles = {
  days: [file("day-1.gpx", "To the hut", one, '<wpt lat="61.03" lon="6.12"><name>Cold spring</name></wpt>'), file("day-2.gpx", "Over the pass", two)], whole: file("in one go.gpx", "The west side", other),
  map: { first: box(one), second: box(two), all: box([...one, ...two]) },
};
