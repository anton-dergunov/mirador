// Makes the countries' borders that the map highlights, src/map/borders/countries.json, out of Natural Earth 1:10m (public domain).
//   npm run borders [SHEET.png]      the sheet shows every country with its frame, to be looked at
// Disputed areas belong to nobody (D79): they are cut out of every country, and no line is drawn where a country meets one. Which
// areas those are says Natural Earth's own list, except for what stands in borders.json. The app only draws what is in the file.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import mapshaper from "mapshaper";
import { mainPart } from "../src/core/mainland.ts";

const here = import.meta.dirname, own = JSON.parse(readFileSync(join(here, "borders.json"), "utf8")), out = join(here, "../src/map/borders/countries.json");
const get = async (name) => { const r = await fetch(`https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${own.version}/geojson/ne_10m_admin_0_${name}.geojson`); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); };
const [all, listed] = await Promise.all([get("countries"), get("disputed_areas")]);
const clean = (s) => String(s ?? "").replace(/^\ufeff/, ""), code = (f) => f.properties.ISO_A2_EH, polygons = (g) => (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]);
const unknown = Object.keys(own.notDisputed).filter((n) => !listed.features.some((f) => clean(f.properties.BRK_NAME) === n)); if (unknown.length) throw new Error(`borders.json names what isn't on the list: ${unknown.join(", ")}`);

// The frame comes from the whole country, disputed parts included: what the map looks at takes no side.
// Several entries can have one code: Kazakhstan and Baikonur, France and Clipperton.
const pieces = Map.groupBy(all.features.filter((f) => /^[A-Z]{2}$/.test(code(f))), code), frames = new Map([...pieces].map(([c, list]) => [c, own.frames[c]?.box ?? mainPart(list.flatMap((f) => polygons(f.geometry)))]));
/** How far a line may be off, in metres: a small country is seen whole from near, so it needs more detail than a large one. */
const detail = ([, s, , n]) => Math.round(Math.min(800, Math.max(20, (n - s) * 111200 / 800)));
for (const [c, { box }] of Object.entries(own.frames)) frames.set(c, box);
const collection = (features) => JSON.stringify({ type: "FeatureCollection", features });
const countries = collection(all.features.filter((f) => frames.has(code(f))).map((f) => ({ type: "Feature", properties: { code: code(f), detail: detail(frames.get(code(f))) }, geometry: f.geometry })));
const disputed = collection(listed.features.filter((f) => !(clean(f.properties.BRK_NAME) in own.notDisputed)).map((f) => ({ type: "Feature", properties: {}, geometry: f.geometry })));
const made = await mapshaper.applyCommands("-i countries.json disputed.json combine-files snap -erase target=countries source=disputed remove-slivers -dissolve target=countries code copy-fields=detail -dissolve target=disputed -each target=disputed detail=800 -simplify target=countries variable interval=detail keep-shapes -filter-islands target=countries min-area=0.2km2 -clean target=countries -o target=* out.json format=topojson quantization=500000", { "countries.json": countries, "disputed.json": disputed });
const topology = JSON.parse(made["out.json"]), flat = (a) => (Array.isArray(a) ? a.flatMap(flat) : [a]), arc = (i) => (i < 0 ? ~i : i);
const nobodys = new Set(topology.objects.disputed.geometries.flatMap((g) => flat(g.arcs ?? []).map(arc))), lands = topology.objects.countries.geometries.filter((g) => g.arcs);
// Only what is used stays, under new numbers.
const numbers = new Map(), number = (i) => { const a = arc(i); if (!numbers.has(a)) numbers.set(a, numbers.size); return i < 0 ? ~numbers.get(a) : numbers.get(a); }, renumber = (a) => (Array.isArray(a) ? a.map(renumber) : number(a));
const objects = Object.fromEntries(lands.map((g) => [g.properties.code, { type: g.type, arcs: renumber(g.arcs) }]));
const lines = Object.fromEntries(lands.map((g) => [g.properties.code, [...new Set(flat(g.arcs).map(arc))].filter((a) => !nobodys.has(a)).map((a) => numbers.get(a))]));
const arcs = [...numbers.keys()].map((a) => topology.arcs[a]);
const file = { about: "Made by scripts/borders.mjs from Natural Earth (public domain). Don't edit.", version: own.version, frames: Object.fromEntries([...frames].sort().map(([k, b]) => [k, b.map((x) => +x.toFixed(3))])), lines, topology: { type: "Topology", transform: topology.transform, objects, arcs } };
mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify(file)); console.log(`${frames.size} countries, ${lands.length} with a border, ${Math.round(JSON.stringify(file).length / 1000)} kB. Only a frame: ${[...frames.keys()].filter((c) => !objects[c]).join(" ")}`);

if (process.argv[2]) {
  const { chromium } = await import("playwright"), { shapeOf } = await import("../src/map/borders/shape.ts"), size = 150;
  const cells = [...frames.keys()].sort().map((c) => {
    const [w, s, e, n] = file.frames[c], shape = shapeOf(file, c), k = Math.cos((((s + n) / 2) * Math.PI) / 180), scale = (size - 30) / Math.max((e - w) * k, n - s, 0.01), move = (lon) => (e > 180 && lon < w - 180 ? lon + 360 : lon), at = ([x, y]) => `${(15 + (move(x) - w) * k * scale).toFixed(1)},${(15 + (n - y) * scale).toFixed(1)}`;
    const path = (r) => `M${r.map(at).join("L")}`; return `<svg width="${size}" height="${size}">${shape ? `<path d="${shape.rings.map(path).join("")}" fill="#cfe0d8" fill-rule="evenodd"/><path d="${shape.lines.map(path).join("")}" fill="none" stroke="#2c5a6e"/>` : ""}<rect x="15" y="15" width="${(e - w) * k * scale}" height="${(n - s) * scale}" fill="none" stroke="#c66" stroke-dasharray="3"/><text x="4" y="12" font-size="12">${c}</text></svg>`;
  });
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 16 * size, height: 100 } }); await p.setContent(`<body style="margin:0;font-family:sans-serif;line-height:0">${cells.join("")}`); await p.screenshot({ path: process.argv[2], fullPage: true }); await b.close();
}
