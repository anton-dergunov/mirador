// Fetches the map's fonts and icons, and packs each font into one file.
// A font comes as 256 small files, most of them empty; one pack per font installs much faster.
// Pack format: 4-byte length of the index, the index as JSON {range: [offset, length]}, then the data.
import { execFileSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const fonts = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic", "Noto Sans Devanagari Regular v1"];
const EMPTY = 200; // files below this size hold a font name and no letters
const temp = mkdtempSync(join(tmpdir(), "map-assets-"));
try {
  execFileSync("git", ["clone", "-q", "--depth", "1", "https://github.com/protomaps/basemaps-assets", temp]);
  mkdirSync("public/fonts", { recursive: true });
  mkdirSync("public/sprites", { recursive: true });
  for (const font of fonts) {
    const index = {};
    const parts = [];
    let offset = 0;
    for (const name of readdirSync(join(temp, "fonts", font)).filter((n) => n.endsWith(".pbf"))) {
      // The Devanagari font links to the regular one for all other letters; the app falls back by itself.
      if (lstatSync(join(temp, "fonts", font, name)).isSymbolicLink()) continue;
      const data = readFileSync(join(temp, "fonts", font, name));
      if (data.length < EMPTY) continue;
      index[name.replace(".pbf", "")] = [offset, data.length];
      parts.push(data);
      offset += data.length;
    }
    const head = Buffer.from(JSON.stringify(index));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(head.length);
    const file = `${font.replaceAll(" ", "-")}.pack`;
    writeFileSync(join("public/fonts", file), Buffer.concat([size, head, ...parts]));
    console.log(file, Object.keys(index).length, "ranges", (offset / 1e6).toFixed(2), "MB");
  }
  copyFileSync(join(temp, "fonts/OFL.txt"), "public/fonts/OFL.txt");
  for (const name of ["light.json", "light.png", "light@2x.json", "light@2x.png"])
    copyFileSync(join(temp, "sprites/v4", name), join("public/sprites", name));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
