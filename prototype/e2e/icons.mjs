// Draws the test icon (deliberately not one of the proposals) as PNG files.
import { readFileSync } from "node:fs"; import { chromium } from "playwright";
const b = await chromium.launch(), svg = readFileSync("public/icon.svg", "utf8");
for (const n of [180, 512]) { const p = await b.newPage({ viewport: { width: n, height: n } }); await p.setContent(`<body style="margin:0">${svg}`); await p.screenshot({ path: `public/icon-${n}.png` }); }
await b.close();
