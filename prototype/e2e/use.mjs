// Uses the mockup as a person would, on tablets and a phone. Every screen size runs at the same time.
//   node e2e/use.mjs    BROWSER=webkit    Uses the invented sample and a server of its own with a temporary folder, so real notes are never touched.
import { spawn } from "node:child_process"; import { mkdtempSync, readFileSync, rmSync } from "node:fs"; import { tmpdir } from "node:os"; import assert from "node:assert/strict"; import * as pw from "playwright";
const port = 20000 + (process.pid % 20000), base = `http://127.0.0.1:${port}`, folder = mkdtempSync(`${tmpdir()}/mirador-`), file = `${folder}/feedback.jsonl`;
const server = spawn("uv", ["run", "-q", "serve.py"], { env: { ...process.env, PORT: port, MOCKUPS: folder }, stdio: "ignore", detached: true });
for (let i = 0; i < 50 && !(await fetch(base).catch(() => undefined))?.ok; i++) await new Promise((r) => setTimeout(r, 200));
const browser = await pw[process.env.BROWSER ?? "chromium"].launch(process.env.BROWSER ? {} : { args: ["--use-angle=metal", "--enable-gpu"] }); let failed = 0;

async function use(width, height) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: process.env.BROWSER !== "firefox" && width < 900 }), page = await context.newPage(), errors = []; page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.message)); let step = ""; const say = (s) => (step = s), wide = width >= 900;
  const tap = (name, exact = true) => page.getByRole("button", { name, exact }).first().click(), title = (text) => page.locator("[data-title]", { hasText: text }).first().waitFor(), row = (text) => page.locator("[data-id]", { hasText: text }).first();
  const edits = (n) => page.evaluate((n) => Object.values(JSON.parse(localStorage.getItem("mirador-mockup-edits") ?? "{}")[n] ?? {}), n);
  const still = () => page.waitForFunction(() => globalThis.mapNow?.loaded() && !globalThis.mapNow.isMoving()), box = (s) => page.locator(s).first().boundingBox();
  const drawn = () => page.evaluate(() => globalThis.mapNow.getSource("places").serialize().data.features.map((f) => f.properties.name));
  const spot = () => page.evaluate(() => { const c = globalThis.mapNow.getCenter(); return [c.lng, c.lat, globalThis.mapNow.getZoom()]; });
  try {
    await page.goto(`${base}/?sample&theme=light`);
    say("text and map share the screen"); await title("Places"); const text = await box(".text-side"), map = await box(".map-side"); assert.ok(wide ? map.x >= text.x + text.width - 1 : map.y + map.height <= text.y + 1, "the map is in the wrong place");
    say("the arrow only folds"); await tap("Unfold Norland"); await row("Lower Lakes").waitFor(); await title("Places"); await tap("Fold Norland"); assert.equal(await row("Lower Lakes").count(), 0);
    say("the name opens"); await row("Norland").click(); await title("Norland"); await still(); const country = await spot();
    say("the map follows into an area"); await row("Lower Lakes").click(); await title("Lower Lakes"); await still(); assert.ok(Math.abs((await spot())[1] - country[1]) > 0.3, "the map stayed where it was"); await tap("Back"); await title("Norland");
    say("open an area"); await row("Capital & Nearby").click(); await title("Capital & Nearby");
    say("grouped by category"); await page.locator(".node.group", { hasText: "Cafes" }).waitFor();
    say("open a place far down the list"); const target = row("The Tin Museum"); await target.scrollIntoViewIfNeeded(); const scroll = await page.locator(".scroll").evaluate((e) => e.scrollTop); await target.click(); await title("The Tin Museum");
    say("the list made room for it"); assert.equal(await page.locator(".node").count(), 0);
    say("previous and next"); const place = await page.locator("[data-title]").textContent(); await tap("Next place"); assert.notEqual(await page.locator("[data-title]").textContent(), place); await tap("Previous place"); await title("The Tin Museum");
    say("rate it"); await tap("4 of 5"); assert.equal((await edits("places"))[0].rating, 4); await tap("Undo"); assert.equal((await edits("places")).length, 0);
    say("visited"); await tap("Visited"); assert.equal((await edits("visits")).length, 1); await page.locator(".been").waitFor();
    say("write a note"); await tap("Add a note"); await page.getByLabel("My note").fill("Go on a **rainy** day."); await tap("Save"); await page.locator(".my-note strong").waitFor();
    say("back to the same spot in the list"); await tap("Back"); await title("Capital & Nearby"); assert.ok(Math.abs((await page.locator(".scroll").evaluate((e) => e.scrollTop)) - scroll) < 90, "the list moved"); await page.locator(".row.last", { hasText: "The Tin Museum" }).waitFor();
    say("the map centres on a place"); await row("Harbour Castle").click(); await title("Harbour Castle"); await still(); const at = await page.evaluate(async () => (await (await fetch("sample/data.json")).json()).places.find((p) => p.name === "Harbour Castle").locations[0]), now = await spot();
    assert.ok(Math.abs(now[0] - at.lon) < 0.01 && Math.abs(now[1] - at.lat) < 0.01 && now[2] > 11, `the map is at ${now}`); assert.ok((await drawn()).length > 1, "its neighbours are gone");
    say("a tapped pin opens its place"); const other = await page.evaluate(() => { const m = globalThis.mapNow, here = document.querySelector("[data-title]").textContent; const f = m.getSource("places").serialize().data.features.find((f) => f.properties.name !== here); m.jumpTo({ center: f.geometry.coordinates, zoom: 16 }); return f.properties.name; });
    await still(); const middle = await box(".map-side"); await page.mouse.click(middle.x + middle.width / 2, middle.y + middle.height / 2); await title(other);
    say("the map can be hidden"); await tap("Map"); assert.equal(await page.locator(".map-side").count(), 0); assert.ok((await box(".text-side")).width > width - 2, "the text doesn't get the room"); await page.reload(); await title(other); assert.equal(await page.locator(".map-side").count(), 0); await tap("Map"); await page.locator(".map-side").waitFor();
    say("the border is dragged"); const side = async () => (await box(wide ? ".text-side" : ".map-side"))[wide ? "width" : "height"], usual = await side(), grip = await box(".divider"), gx = grip.x + grip.width / 2, gy = grip.y + grip.height / 2, by = wide ? [90, 0] : [0, 90], near = (a, b) => Math.abs(a - b) < 3;
    await page.mouse.move(gx, gy); await page.mouse.down(); await page.mouse.move(gx + by[0] / 2, gy + by[1] / 2, { steps: 4 }); await page.waitForFunction(() => document.querySelector(".dragging")); await page.mouse.move(gx + by[0], gy + by[1], { steps: 4 }); await page.mouse.up(); const larger = await side(); assert.ok(near(larger, usual + 90), `it went from ${usual} to ${larger}`);
    await page.waitForFunction(() => { const c = document.querySelector(".map canvas"), m = document.querySelector(".map-side"); return Math.abs(c.clientWidth - m.clientWidth) < 2 && Math.abs(c.clientHeight - m.clientHeight) < 2; });
    say("its place is remembered"); await page.reload(); await title(other); assert.ok(near(await side(), larger), "the size was forgotten");
    say("both sides keep some room"); const g2 = await box(".divider"); await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2); await page.mouse.down(); await page.mouse.move(wide ? width - 2 : gx, wide ? gy : height - 2, { steps: 5 }); await page.mouse.up(); const t = await box(".text-side"), k = await box(".map-side"); assert.ok(wide ? k.width > 190 : t.height > 190, "one side is gone");
    say("a double tap puts it back"); await page.locator(".divider").dblclick(); assert.ok(near(await side(), usual), "it isn't back"); await page.locator(".divider").press(wide ? "ArrowRight" : "ArrowDown"); assert.ok((await side()) > usual + 10, "the arrow keys do nothing"); await page.locator(".divider").press("Enter"); assert.ok(near(await side(), usual));
    say("tiles are all the same"); await page.goto(`${base}/icon.svg`); await page.goto(`${base}/?sample#/`); await tap("Tiles"); await row("Norland").click(); await title("Norland"); assert.equal(await page.locator(".row").count(), 0); await row("Lower Lakes").click(); await title("Lower Lakes"); assert.equal(await page.locator(".row").count(), 0); await tap("Rows");
    say("a filter changes list and map alike"); await tap("Places", true); await row("Norland").click(); await title("Norland"); await tap(/^Filter/, false); await page.locator("dialog").getByRole("button", { name: "Food & drink", exact: true }).click(); await tap("Close"); const said = parseInt(await page.locator(".filter-note").textContent()); assert.ok(said > 0);
    const names = await page.evaluate(async () => { const d = await (await fetch("sample/data.json")).json(), food = new Set(d.categories.filter((c) => c.group === "Food & drink").map((c) => c.id)); return d.places.filter((p) => p.categoryIds?.some((c) => food.has(c))).map((p) => p.name); });
    await page.waitForFunction((n) => globalThis.mapNow.getSource("places").serialize().data.features.every((f) => n.includes(f.properties.name)), names); await tap("Show everything");
    say("trips"); await tap("Trips"); await title("Trips"); await page.getByRole("heading", { name: "Ideas" }).waitFor(); await page.locator(".trip-row").first().click(); await title("Lower Lakes"); await page.getByRole("checkbox", { name: /Old Mill/ }).first().click(); assert.equal((await edits("visits")).filter((v) => v.tripId).length, 1);
    say("the tabs remember where they were"); await tap("Places"); await title("Norland"); await tap("Trips"); await title("Lower Lakes"); await tap("Trips"); await title("Trips");
    say("search, and back to the results"); await tap("Places"); await tap("Places"); await title("Places"); await page.getByPlaceholder("Search places and notes").fill("havnen"); await row("Harbour Castle").click(); await title("Harbour Castle"); await tap("Back"); assert.equal(await page.getByPlaceholder("Search places and notes").inputValue(), "havnen");
    say("answer the conflict"); await page.goto(`${base}/icon.svg`); await page.goto(`${base}/?sample#/conflict/place/castle000000000`); await page.locator(".sides").getByRole("button").nth(1).click(); await page.getByText("Come early").first().waitFor(); assert.equal((await edits("conflicts"))[0].answered, true);
    say("leave a note"); await tap("Leave a note about this screen"); await page.getByLabel("Note", { exact: true }).fill(`test ${width}`); await tap("Save the note"); await page.getByText("Saved.").waitFor(); assert.ok(readFileSync(file, "utf8").includes(`test ${width}`));
    assert.deepEqual(errors, []); console.log(`ok   ${width}x${height}`);
  } catch (e) { failed++; console.log(`FAIL ${width}x${height}, ${step}: ${e.message.split("\n").slice(0, 3).join(" ")} ${errors.join(" ")}`); await page.screenshot({ path: `../private/mockups/looks/fail-${width}.png`, timeout: 15000 }).catch(() => undefined); }
  await context.close();
}
await Promise.all([[1376, 1032], [1133, 744], [744, 1133], [390, 844]].map(([w, h]) => use(w, h)));
await browser.close(); process.kill(-server.pid); rmSync(folder, { recursive: true });
process.exitCode = failed ? 1 : 0;
