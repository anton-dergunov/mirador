// Uses each direction as a person would, on a tablet and a phone: fold, open, rate, visit, note, trip, quick add, conflict, a test note.
//   node e2e/use.mjs [direction,...]    BROWSER=webkit    Uses the invented sample and a server of its own with a temporary folder, so real notes are never touched.
import { spawn } from "node:child_process"; import { mkdtempSync, readFileSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import assert from "node:assert/strict"; import * as pw from "playwright";
const port = 20000 + (process.pid % 20000), base = `http://127.0.0.1:${port}`, dirs = process.argv[2]?.split(",") ?? ["outline", "pictures", "map"], folder = mkdtempSync(`${tmpdir()}/mirador-`), file = `${folder}/feedback.jsonl`, mark = "test";
const server = spawn("uv", ["run", "-q", "serve.py"], { env: { ...process.env, PORT: port, MOCKUPS: folder }, stdio: "ignore", detached: true });
for (let i = 0; i < 50 && !(await fetch(base).catch(() => undefined))?.ok; i++) await new Promise((r) => setTimeout(r, 200));
const browser = await pw[process.env.BROWSER ?? "chromium"].launch(process.env.BROWSER ? {} : { args: ["--use-angle=metal", "--enable-gpu"] }); let failed = 0;
async function use(d, viewport) {
  const context = await browser.newContext({ viewport, hasTouch: true, isMobile: process.env.BROWSER !== "firefox" && viewport.width < 900 }), page = await context.newPage(), errors = []; page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.message)); let step = "";
  const say = (s) => (step = s), tap = (name, exact = false) => page.getByRole("button", { name, exact }).first().click(), full = async () => { if (d === "map" && viewport.width < 900) { const g = page.locator(".grip"); for (let i = 0; i < 2 && (await page.locator(".m-panel").boundingBox()).height < viewport.height * 0.7; i++) { await g.click(); await page.waitForTimeout(350); } } };
  const fits = async () => assert.ok(await page.locator("dialog").evaluate((d) => d.scrollWidth <= d.clientWidth && d.scrollLeft === 0), "the sheet is wider than the screen");
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("mirador-mockup-edits") ?? "{}")), place = (e, n) => Object.values(e[n] ?? {});
  try {
    await page.goto(`${base}/?d=${d}&sample&theme=light`); await full();
    say("open the country"); await page.getByRole("button", { name: d === "outline" ? "Open Norland" : /Norland/ }).first().click(); await page.locator("[data-title]", { hasText: "Norland" }).first().waitFor(); await full();
    say("fold an area"); const head = page.locator(".fold-it", { hasText: "Lower Lakes" }), was = await head.getAttribute("aria-expanded"); await head.click(); assert.notEqual(await head.getAttribute("aria-expanded"), was); if (was === "true") await head.click();
    say("names of every area"); await tap("Names", true); await page.getByText("Old Mill").first().waitFor();
    say("open the long area"); await page.getByRole("button", { name: "Open Capital & Nearby" }).click(); await full();
    say("grouped by category"); await page.locator(".node.group", { hasText: "Cafes" }).first().waitFor();
    say("open a place"); await page.locator('[data-id]', { hasText: "The Tin Museum" }).first().locator("button").or(page.locator('button[data-id]', { hasText: "The Tin Museum" })).first().click(); await page.locator("[data-title]", { hasText: "The Tin Museum" }).first().waitFor(); await full();
    say("rate it"); await tap("Great", true); assert.equal(place(await read(), "places")[0].rating, 4);
    say("undo"); await tap("Undo"); assert.equal(place(await read(), "places").length, 0); await tap("Great", true);
    say("visited"); await tap("Visited", true); assert.equal(place(await read(), "visits").length, 1); await page.locator(".been").waitFor();
    say("write a note"); await tap("Add a note"); await page.getByLabel("My note").fill("Go on a **rainy** day."); await tap("Save", true); await page.locator(".my-note strong").waitFor();
    say("back"); await page.goBack(); await page.locator("[data-title]", { hasText: "Capital" }).first().waitFor();
    say("answer the conflict"); await page.goto(`${base}/?d=${d}&sample#/conflict/place/castle000000000`); await full(); await page.locator(".sides").getByRole("button").nth(1).click(); await page.getByText("Come early").first().waitFor(); assert.equal(place(await read(), "conflicts")[0].answered, true);
    say("tick a place in a trip"); await page.goto("about:blank"); await page.goto(`${base}/?d=${d}&sample#/trip/trip00000000000`); await full(); await page.getByRole("checkbox", { name: /Old Mill/ }).first().click(); assert.equal(place(await read(), "visits").filter((v) => v.tripId).length, 1);
    say("quick add"); await page.goto("about:blank"); await page.goto(`${base}/?d=${d}&sample#/`); await tap(d === "pictures" ? "Add" : "Add a place", d === "pictures"); await fits(); await page.getByLabel("Name, or a link").fill("https://example.org/reel A hidden courtyard"); await tap("Save", true); const e = await read(); assert.equal(place(e, "places").find((p) => p.state === "inbox").name, "A hidden courtyard"); assert.equal(place(e, "links").length, 1);
    say("find it in the inbox"); await tap(/Inbox/); await page.getByText("A hidden courtyard").first().waitFor();
    say("search"); await page.goto("about:blank"); await page.goto(`${base}/?d=${d}&sample#/`); await page.getByPlaceholder("Search places and notes").fill("havnen"); await page.getByText("Harbour Castle").first().waitFor();
    say("leave a note"); await tap("Leave a note about this screen"); await fits(); await page.getByLabel("Note", { exact: true }).fill(`${mark} ${d}`); await tap("Save the note"); await page.getByText("Saved.").waitFor(); assert.ok(readFileSync(file, "utf8").includes(`${mark} ${d}`));
    say("switch the direction"); await page.getByRole("button", { name: "Close" }).last().click(); await tap("Switch the mockup"); await fits(); await page.locator("dialog").getByRole("button", { name: d === "map" ? "Pictures" : "Map", exact: true }).click(); assert.equal(await page.evaluate(() => document.documentElement.dataset.d), d === "map" ? "pictures" : "map");
    assert.deepEqual(errors, []); console.log(`ok   ${d} ${viewport.width}`);
  } catch (e) { failed++; console.log(`FAIL ${d} ${viewport.width}, ${step}: ${e.message.split("\n").slice(0, 3).join(" ")} ${errors.join(" ")}`); await page.screenshot({ path: `../private/mockups/looks/fail-${d}-${viewport.width}.png`, timeout: 15000 }).catch(() => undefined); }
  await context.close();
}
await Promise.all(dirs.flatMap((d) => [{ width: 1376, height: 1032 }, { width: 390, height: 844 }].map((v) => use(d, v))));
await browser.close(); process.kill(-server.pid); rmSync(folder, { recursive: true });
process.exitCode = failed ? 1 : 0;
