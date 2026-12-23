// Turns OpenStreetMap hiking relations (Overpass "out geom" JSON) into GPX files in public/routes/.
// Usage: node scripts/make-routes.mjs overpass.json
//   Query: [out:json]; relation(id:1836303,9678362); out geom;
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const wanted = [
  { id: 1836303, file: "mole-gap-trail", name: "Mole Gap Trail" },
  { id: 9678362, file: "tour-du-mont-blanc-chamonix", name: "Tour du Mont Blanc (Chamonix valley part)", box: [6.75, 45.82, 7.05, 46.06] },
];
const elements = JSON.parse(readFileSync(process.argv[2], "utf8")).elements;
const key = (p) => `${p[0]},${p[1]}`;
mkdirSync("public/routes", { recursive: true });

for (const { id, file, name, box } of wanted) {
  const inside = (p) => !box || (p[0] >= box[0] && p[0] <= box[2] && p[1] >= box[1] && p[1] <= box[3]);
  // Clip every way to the box, then join ways that share an end point into longer lines.
  let lines = [];
  for (const way of elements.find((e) => e.id === id).members.filter((m) => m.type === "way" && m.geometry)) {
    let run = [];
    for (const g of way.geometry) {
      const p = [g.lon, g.lat];
      if (inside(p)) run.push(p);
      else { if (run.length > 1) lines.push(run); run = []; }
    }
    if (run.length > 1) lines.push(run);
  }
  for (let joined = true; joined; ) {
    joined = false;
    outer: for (let i = 0; i < lines.length; i++)
      for (let j = i + 1; j < lines.length; j++) {
        let [a, b] = [lines[i], lines[j]];
        if (key(a[0]) === key(b[0]) || key(a[0]) === key(b.at(-1))) a = a.toReversed();
        if (key(a.at(-1)) === key(b.at(-1))) b = b.toReversed();
        if (key(a.at(-1)) !== key(b[0])) continue;
        lines[i] = a.concat(b.slice(1));
        lines.splice(j, 1);
        joined = true;
        break outer;
      }
  }
  const segments = lines.map((l) => `<trkseg>\n${l.map((p) => `<trkpt lat="${p[1]}" lon="${p[0]}"/>`).join("\n")}\n</trkseg>`);
  writeFileSync(`public/routes/${file}.gpx`,
    `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="mirador-offline-map-test" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `<metadata><name>${name}</name><copyright author="OpenStreetMap contributors"><license>https://opendatacommons.org/licenses/odbl/1-0/</license></copyright></metadata>\n` +
    `<trk><name>${name}</name>\n${segments.join("\n")}\n</trk>\n</gpx>\n`);
  console.log(file, lines.length, "segments,", lines.reduce((n, l) => n + l.length, 0), "points");
}
