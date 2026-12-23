// Writes src/data/catalog.json: every map file with its size and a checksum per 4 MB piece,
// so the app can check each piece as it arrives and resume an interrupted download.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const PIECE = 4 * 1024 * 1024;
const files = [
  { id: "world", name: "World overview", kind: "world", minzoom: 0, maxzoom: 6 },
  { id: "london", name: "Central London", kind: "detail", minzoom: 0, maxzoom: 15, bbox: [-0.2, 51.47, -0.03, 51.55] },
  { id: "boxhill", name: "Box Hill", kind: "detail", minzoom: 0, maxzoom: 15, bbox: [-0.38, 51.21, -0.22, 51.3] },
  { id: "chamonix", name: "Chamonix valley", kind: "detail", minzoom: 0, maxzoom: 15, bbox: [6.75, 45.82, 7.05, 46.06] },
  { id: "boxhill-terrain", name: "Box Hill: heights", kind: "terrain", minzoom: 0, maxzoom: 12, bbox: [-0.38, 51.21, -0.22, 51.3] },
  { id: "chamonix-terrain", name: "Chamonix valley: heights", kind: "terrain", minzoom: 0, maxzoom: 12, bbox: [6.75, 45.82, 7.05, 46.06] },
];
const catalog = {
  build: process.argv[2],
  piece: PIECE,
  files: files.map((file) => {
    const bytes = readFileSync(`maps/${file.id}.pmtiles`);
    const pieces = [];
    for (let at = 0; at < bytes.length; at += PIECE)
      pieces.push(createHash("sha256").update(bytes.subarray(at, at + PIECE)).digest("hex"));
    return { ...file, bytes: bytes.length, pieces };
  }),
};
writeFileSync("src/data/catalog.json", JSON.stringify(catalog, null, 1) + "\n");
for (const f of catalog.files) console.log(f.id.padEnd(18), (f.bytes / 1e6).toFixed(1), "MB");
