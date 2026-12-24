import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as playwright from "playwright";

/** The same app with another version, for the test of an update. */
export const next = join(import.meta.dirname, "../node_modules/.e2e-next");
export const shots = process.env.SHOTS ?? join(tmpdir(), "mirador-shots");
mkdirSync(shots, { recursive: true });
const began = performance.now();
export function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${((performance.now() - began) / 1000).toFixed(1).padStart(5)} s  ${name}${detail === "" ? "" : `: ${detail}`}`);
  if (!ok) process.exitCode = 1;
}
/** Nothing may hang: after `seconds` the run ends as failed, and the servers and folders go with it. */
export function deadline(seconds, where) {
  setTimeout(() => { check(`took longer than ${seconds} s, at: ${where()}`, false); process.exit(1); }, seconds * 1000).unref();
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));
}
/** One device: a browser profile on disk, so that the app can be closed and opened again. */
export function device(browser, url, viewport, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), "mirador-e2e-"));
  process.on("exit", () => rmSync(directory, { recursive: true, force: true, maxRetries: 3 }));
  const d = { url, errors: [], context: undefined, page: undefined };
  d.open = async (path = "/") => {
    d.context = await playwright[browser].launchPersistentContext(directory, { viewport, ...options });
    d.context.setDefaultTimeout(10_000);
    const p = (d.page = d.context.pages()[0] ?? (await d.context.newPage()));
    p.on("pageerror", (e) => d.errors.push(e.message));
    // A request that fails without a server is noted by the browser itself; anything else is ours.
    p.on("console", (m) => m.type() === "error" && !/Failed to load resource|Could not connect|due to access control checks|ERR_|network connection was lost/.test(m.text()) && d.errors.push(m.text()));
    await p.goto(url + path);
    return p;
  };
  d.close = () => d.context.close();
  d.click = (name, role = "button") => d.page.getByRole(role, { name, exact: false }).first().click();
  d.settings = () => d.page.getByRole("button", { name: /^Settings and sync/ }).click();
  d.sync = async () => {
    const before = await d.page.evaluate(() => (location.hash = "#/settings"));
    await d.page.getByRole("button", { name: "Sync now" }).waitFor();
    const answered = d.page.waitForResponse((r) => r.url().endsWith("/api/sync"));
    await d.click("Sync now"); await answered; await d.page.waitForTimeout(250);
    return before;
  };
  d.text = () => d.page.locator("body").innerText();
  // For a picture Playwright adds a style to the page, and WebKit reports that our rules refused it.
  d.shot = async (name) => { const known = d.errors.length; await d.page.screenshot({ path: join(shots, `${name}.png`) }); d.errors.splice(known, Infinity, ...d.errors.slice(known).filter((e) => !/Refused to apply a stylesheet/.test(e))); };
  return d;
}
