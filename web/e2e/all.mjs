// Everything that needs a browser, at the same time: npm run e2e. Fails when any part of it fails.
import { execFileSync, spawn } from "node:child_process";
import { next } from "./common.mjs";

const build = (version, ...to) => execFileSync("npx", ["vite", "build", "--logLevel", "error", ...to], { stdio: "inherit", env: { ...process.env, MIRADOR_VERSION: version } });
build("one"); build("two", "--outDir", next, "--emptyOutDir");
const run = (...args) => new Promise((done) => {
  let out = ""; const p = spawn("node", args); p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d));
  p.on("exit", (code) => { console.log(`== ${args.join(" ")}: ${code === 0 ? "passed" : "FAILED"}\n${out}`); done(code === 0); });
});
const passed = await Promise.all([run("e2e/app.mjs", "chromium"), run("e2e/app.mjs", "webkit"), run("e2e/browse.mjs", "chromium"), run("e2e/browse.mjs", "webkit"), run("e2e/edit.mjs", "chromium"), run("e2e/edit.mjs", "webkit"), run("e2e/look.mjs")]);
process.exit(passed.every(Boolean) ? 0 : 1);
