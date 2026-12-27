// Everything that needs a browser: npm run e2e. Two parts at a time, because more of them only wait for each other and then
// run out of time. Fails when any part of it fails.
import { execFileSync, spawn } from "node:child_process";
import { next } from "./common.mjs";

const build = (version, ...to) => execFileSync("npx", ["vite", "build", "--logLevel", "error", ...to], { stdio: "inherit", env: { ...process.env, MIRADOR_VERSION: version } });
build("one"); build("two", "--outDir", next, "--emptyOutDir");
const run = (...args) => new Promise((done) => {
  let out = ""; const p = spawn("node", args); p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  p.on("exit", (code) => { console.log(`== ${args.join(" ")}: ${code === 0 ? "passed" : "FAILED"}\n${out}`); done(code === 0); });
});
const engines = ["chromium", "webkit"], parts = [...["light", "dark", "contrast"].map((t) => ["e2e/look.mjs", t]), ...engines.flatMap((e) => [["e2e/browse.mjs", e], ["e2e/app.mjs", e], ["e2e/maps.mjs", e], ["e2e/borders.mjs", e], ["e2e/pictures.mjs", e], ["e2e/routes.mjs", e], ["e2e/trail.mjs", e], ["e2e/trips.mjs", e], ...["words", "details", "around", "proposed", "finding", "order", "categories", "links", "lookup"].map((p) => ["e2e/edit.mjs", e, p])])], passed = [];
await Promise.all([1, 2].map(async () => { for (let next; (next = parts.shift()); ) passed.push(await run(...next)); }));
process.exit(passed.every(Boolean) ? 0 : 1);
