// The page of a trail while planning: its profile and the spot on the map, my places along the way, the guide, and its line on
// the map of its area. The files and places are invented.
//   npm run build && node e2e/trail.mjs [chromium|webkit]
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import * as playwright from "playwright";
import { TestServer } from "../test/python.ts";
import { ask, check, deadline, fill, launch, mapService, sample, shots } from "./common.mjs";
import { routeFiles } from "./route-files.mjs";

const engine = process.argv[2] ?? "chromium", id = (name) => sample.places.find((p) => p.name === name).id, trail = id("Three Passes Trail"), norland = id("Norland"), { days, beside, guide } = routeFiles;
deadline(60, () => "a trail's page");
const browser = await playwright[engine].launch(launch(engine));
async function begin() {
  const server = await new TestServer().start(), token = await fill(server), sums = days.map((f) => createHash("sha256").update(f.buffer).digest("hex"));
  for (const [i, f] of days.entries()) assert.ok((await fetch(`${server.url}/api/files/${sums[i]}`, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: f.buffer })).ok);
  const cafe = sample.categories.find((c) => c.name === "Cafes").id;
  await ask(server, "/api/changes", token, { ops: [{ op: "create", collection: "routes", fields: { placeId: trail, name: "Two days", parts: [{ file: sums[0], name: "To the hut", distanceKm: 15.2, ascentM: 710 }, { file: sums[1], name: "Over the pass", distanceKm: 17.4, ascentM: 690 }] } },
    ...beside.map(({ name, at: [lon, lat] }) => ({ op: "create", collection: "places", fields: { name, parentId: norland, categoryIds: [cafe], locations: [{ lat, lon }] } })),
    { op: "create", collection: "pages", fields: { placeId: trail, title: "How to do it", body: guide, position: 1 } }, { op: "create", collection: "pages", fields: { placeId: trail, title: "Packing list", body: "A rope.", position: 2 } }], message: "A trail", ownerAsked: true });
  return server;
}
/** Where the spot is on the map, if there is one. */
const dot = (page) => page.evaluate(() => globalThis.mapNow?.getSource("dot")?.serialize().data.features[0]?.geometry.coordinates);

async function read([width, height], theme) {
  const server = await begin(), context = await browser.newContext({ viewport: { width, height }, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: "block" }), page = await context.newPage(), errors = []; let step = "", n = 0;
  await mapService(context); page.setDefaultTimeout(8000); page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => /Content.Security|Refused to/i.test(m.text()) && !/apply a stylesheet/.test(m.text()) && errors.push(m.text()));
  const say = (s) => (step = s), tap = (name, exact = true) => page.getByRole("button", { name, exact }).first().click(), go = (h) => page.evaluate((x) => (location.hash = x), h), title = (name) => page.getByRole("heading", { level: 1, name }).waitFor(), says = () => page.locator(".profile-says").innerText();
  const shot = async (name) => { await page.waitForTimeout(300); assert.ok(!(await page.evaluate(() => [...document.querySelectorAll(".scroll")].some((s) => s.scrollWidth > s.clientWidth + 1))), `${name} is too wide`); await page.screenshot({ path: join(shots, `trail-${engine}-${width}-${theme}-${n++}-${name}.png`) }); };
  const still = () => page.waitForFunction(() => globalThis.mapNow && !globalThis.mapNow.isMoving());
  try {
    say("sign in"); await page.addInitScript((t) => { if (!localStorage.getItem("mirador-prefs")) localStorage.setItem("mirador-prefs", JSON.stringify({ theme: t })); }, theme);
    await page.goto(`${server.url.replace("127.0.0.1", "localhost")}/pair?code=${server.code("pad")}`); await tap("Sign in"); await page.getByText("Norland").first().waitFor();
    say("the profile of all of it"); await go(`#/place/${trail}`); await title("Three Passes Trail"); const profile = page.locator(".profile svg"); await profile.waitFor(); await still(); assert.match(await says(), /^From \d+ m to 1,000 m$/); assert.deepEqual(await page.locator(".profile .stage-n").allTextContents(), ["1", "2"]); assert.equal(await dot(page), undefined);
    say("the kilometres below it never touch, at any width"); assert.deepEqual(await page.evaluate(async () => {
      const box = document.querySelector(".profile"), bad = [];
      for (let w = 240; w <= 760; w += 13) {
        box.style.cssText = `width: ${w}px; max-width: none`; await new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(d, 0)))); const svg = box.querySelector("svg").getBoundingClientRect(), all = [...box.querySelectorAll(".far-of")].map((t) => t.getBoundingClientRect());
        if (Math.round(svg.width) !== w) bad.push(`${w}: still ${svg.width}`); if (all.length < 2) bad.push(`${w}: only ${all.length}`); if (all.some((t, i) => (i && t.left < all[i - 1].right + 6) || t.right > svg.right + 0.5)) bad.push(`${w}: ${all.map((t) => `${Math.round(t.left - svg.left)}-${Math.round(t.right - svg.left)}`)}`);
      }
      box.style.cssText = ""; await new Promise((d) => setTimeout(d, 100)); return bad;
    }), []);
    say("a touch shows the spot on the map"); await profile.evaluate((e) => e.scrollIntoView({ block: "center" })); const b = await profile.boundingBox(); await page.touchscreen.tap(b.x + b.width * 0.35, b.y + b.height / 2); await page.waitForFunction(() => /at \d/.test(document.querySelector(".profile-says").textContent)); const [x, y] = await dot(page); assert.ok(x > 5.99 && x < 6.21 && y > 60.99 && y < 61.07, `${x}, ${y}`); await shot("touched");
    say("dragging with a mouse"); await page.mouse.move(b.x + b.width * 0.6, b.y + 60); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.8, b.y + 60, { steps: 4 }); const there = await says(), [, north] = await dot(page); assert.ok(north > 61.06, there); assert.match(there, /^[\d,]+ m at 2\d\.\d km$/); await page.mouse.up(); await page.mouse.move(b.x + 20, b.y - 60); await page.waitForFunction(() => /^From/.test(document.querySelector(".profile-says").textContent)); assert.equal(await dot(page), undefined);
    say("the arrow keys, and out of view the map follows"); await page.evaluate(() => globalThis.mapNow.jumpTo({ center: [6.3, 61.18], zoom: 13 })); await profile.focus(); await page.keyboard.press("Home"); await page.waitForFunction(() => { const m = globalThis.mapNow, c = m.getCenter(); return !m.isMoving() && Math.abs(c.lng - 6) < 0.02 && Math.abs(c.lat - 61) < 0.02; }); await page.keyboard.press("Shift+ArrowRight"); assert.match(await profile.getAttribute("aria-valuetext"), / at 3\.\d km$/); await page.keyboard.press("Escape"); assert.equal(await dot(page), undefined);
    say("the profile of a stage"); await page.locator(".stages button", { hasText: "Over the pass" }).click(); await page.waitForFunction(() => !document.querySelector(".profile .stage-n") && +document.querySelector(".profile svg").getAttribute("aria-valuemax") < 25); await page.keyboard.press("Tab");
    say("my places near the stage"); const near = page.locator(".fold", { hasText: "My places near" }), listed = () => page.locator(".near b").allInnerTexts(); await near.locator(".fold-head").click(); assert.deepEqual(await listed(), ["Pass Chapel"]);
    say("and along all of it"); await page.locator(".stages button", { hasText: "Over the pass" }).click(); await page.waitForFunction(() => document.querySelectorAll(".near b").length === 3); assert.deepEqual(await listed(), ["Cold Spring Inn", "Tarn Mill", "Pass Chapel"]); assert.match((await page.locator(".near small").allInnerTexts())[0], /^at \d\.\d km · on the route/); assert.match((await page.locator(".near small").allInnerTexts())[1], /^at 1\d km · \d+ m off/); await near.evaluate((e) => e.scrollIntoView()); await shot("near the route");
    say("the guide stands open, the other text doesn't"); await page.getByRole("heading", { name: "How to do it" }).waitFor(); assert.ok(await page.getByText("Part 6 says").first().isVisible()); assert.equal(await page.getByText("A rope.").count(), 0); const contents = page.getByRole("navigation", { name: "Contents" }).getByRole("button"); assert.deepEqual(await contents.allInnerTexts(), ["Preparing", "How many days", "The season", "Where to sleep", "Water and food", "Getting there"]); await page.locator(".guide").evaluate((e) => e.scrollIntoView()); await shot("the guide");
    say("a heading to jump to"); await contents.nth(3).click(); await page.waitForFunction(() => { const h = [...document.querySelectorAll(".guide h2")].find((x) => x.textContent === "Where to sleep"), d = h.getBoundingClientRect().top - h.closest(".scroll").getBoundingClientRect().top; return d >= 0 && d < 40; }); await shot("jumped");
    say("editing it"); await tap("Edit"); await tap("Edit How to do it"); await page.locator(".cm-content").waitFor(); await page.locator(".field").getByRole("button", { name: "Cancel" }).click(); await tap("Done"); await page.getByRole("navigation", { name: "Contents" }).waitFor();
    say("its line on the map of the area"); await go(`#/area/${norland}`); await title("Norland"); await still(); const line = () => page.evaluate(() => { const m = globalThis.mapNow; return m.getLayer("trail") ? m.queryRenderedFeatures({ layers: ["trail"] }).length : -1; }), at = (zoom) => page.evaluate((z) => new Promise((done) => { const m = globalThis.mapNow; m.once("idle", () => done()); m.jumpTo({ center: [6.15, 61.09], zoom: z }); m.triggerRepaint(); }), zoom);
    await at(4); assert.equal(await line(), 0); await at(10); assert.ok(await line() > 0); assert.equal(await page.evaluate(() => globalThis.mapNow.getSource("ways").serialize().data.features.length), 0); await shot("in its area");
    say("a tap on it opens the trail"); await page.evaluate((c) => globalThis.mapNow.jumpTo({ center: c }), routeFiles.on); await page.waitForTimeout(200); const on = await page.evaluate(([x, y]) => { const m = globalThis.mapNow, p = m.project([x, y]), r = m.getCanvas().getBoundingClientRect(); return [p.x + r.x, p.y + r.y]; }, routeFiles.on); await page.touchscreen.tap(...on); await title("Three Passes Trail"); await page.waitForFunction(() => globalThis.mapNow.getSource("trails").serialize().data.features.length === 0);
    assert.deepEqual(errors, []); check(`${engine} ${width}x${height} ${theme}, a trail's page`, true);
  } catch (e) { check(`${engine} ${width}x${height} ${theme}, a trail's page: ${step}`, false, `${e.message.split("\n").slice(0, 6).join(" ")} ${errors.join(" ")}`); await page.screenshot({ path: join(shots, `trail-${engine}-${width}-failed.png`) }).catch(() => {}); }
  await context.close(); await server.remove();
}
const looks = engine === "chromium" ? [[[1180, 820], "light"], [[390, 844], "dark"], [[930, 1240], "contrast"]] : [[[1180, 820], "light"], [[390, 844], "light"]];
try { await Promise.all(looks.map((x) => read(...x))); } finally { await browser.close(); process.exit(); }
