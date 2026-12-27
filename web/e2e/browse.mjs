// Browsing as a person does it, on tablets and a phone: lists, places, search, filter, near, and the map beside them with its settings. Every size runs at the same time.
//   npm run build && node e2e/browse.mjs [chromium|webkit]
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import * as playwright from "playwright";
import { TestServer } from "../test/python.ts";
import { check, deadline, fill, launch, mapService, sample, shots } from "./common.mjs";

const engine = process.argv[2] ?? "chromium", sizes = [[1376, 1032], [1133, 744], [744, 1133], [390, 844]];
deadline(80, () => "browsing");
const server = new TestServer(); server.env.MIRADOR_PROTOMAPS_KEY = "invented-key"; await server.start(); await fill(server);
const url = server.url.replace("127.0.0.1", "localhost"), codes = sizes.map(([w]) => server.code(`d${w}`)), browser = await playwright[engine].launch(launch(engine));

async function use([width, height], code) {
  // No service worker: in WebKit the requests of a page it controls can't be intercepted, and would reach the real map
  // services. Opening the app without network is tried in edit.mjs.
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: "block" }), page = await context.newPage(), errors = [], asked = await mapService(context); page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => /Content.Security/i.test(m.text()) && errors.push(m.text()));
  let step = ""; const say = (s) => (step = s), wide = width >= 900;
  const tap = (name, exact = true) => page.getByRole("button", { name, exact }).first().click(), title = (name) => page.getByRole("heading", { level: 1, name }).waitFor({ state: "attached" }), row = (text) => page.locator("[data-id]", { hasText: text }).first();
  const box = (s) => page.locator(s).first().boundingBox(), scroll = () => page.locator(".scroll").evaluate((e) => e.scrollTop), hash = (h) => page.evaluate((x) => (location.hash = x), h);
  const still = () => page.waitForFunction(() => globalThis.mapNow?.getSource("places") && globalThis.mapNow.loaded() && !globalThis.mapNow.isMoving()), pins = () => page.evaluate(() => globalThis.mapNow?.getSource("places")?.serialize().data.features.map((f) => f.properties.name));
  const spot = () => page.evaluate(() => { const c = globalThis.mapNow.getCenter(); return [c.lng, c.lat, globalThis.mapNow.getZoom()]; });
  const place = (name) => sample.places.find((p) => p.name === name);
  try {
    say("sign in"); await page.goto(`${url}/pair?code=${code}`); await tap("Sign in"); await title("Places"); await row("Norland").waitFor();
    say("text and map share the screen"); await still(); const text = await box(".text-side"), map = await box(".map-side"), canvas = await box(".map canvas");
    assert.ok(wide ? map.x >= text.x + text.width - 1 : map.y + map.height <= text.y + 1, "the map is in the wrong place"); assert.ok(canvas.height > 150 && canvas.width > 150, "the map has no size");
    await page.waitForFunction(() => globalThis.mapNow.getLayer("sea")); assert.ok(asked.length > 0 && asked.every((u) => u.includes("/styles/")), asked.join());
    say("the arrow only folds"); await tap("Unfold Norland"); await row("Lower Lakes").waitFor(); await title("Places"); await tap("Fold Norland"); assert.equal(await row("Lower Lakes").count(), 0);
    say("the name opens"); await row("Norland").click(); await title("Norland"); await still(); const country = await spot();
    say("the map follows into an area"); await row("Lower Lakes").click(); await title("Lower Lakes"); await page.waitForFunction((lat) => Math.abs(globalThis.mapNow.getCenter().lat - lat) > 0.3, country[1]);
    say("about an area"); await tap("About"); await page.locator(".my-note").waitFor(); await tap("Ferry timetable"); await page.locator("td", { hasText: "South pier" }).waitFor(); await tap("Back"); await title("Norland");
    say("a long list is grouped, with its links"); await row("Capital & Nearby").click(); await title("Capital & Nearby"); await page.locator(".node.group", { hasText: "Cafes" }).getByRole("link", { name: /Ten cafes by the water/ }).waitFor();
    say("open a place far down the list"); const target = row("The Tin Museum"); await target.scrollIntoViewIfNeeded(); const scrolled = await scroll(); await target.click(); await title("The Tin Museum"); assert.equal(await page.locator(".node").count(), 0);
    say("back to the same spot in the list"); await tap("Back"); await title("Capital & Nearby"); assert.ok(Math.abs((await scroll()) - scrolled) < 90, "the list moved"); await page.locator(".row.last", { hasText: "The Tin Museum" }).waitFor();
    say("the place page"); await row("Harbour Castle").click(); await title("Harbour Castle"); await page.getByText("Visited twice").waitFor(); await page.getByText("about Summer 2015").waitFor(); assert.equal(await page.getByText("Tue to Sun").count(), 0); await tap("Practical details", false); await page.getByText("Tue to Sun").waitFor();
    assert.match(await page.getByRole("link", { name: "Open in Google Maps" }).getAttribute("href"), /query=60\.1%2C5\.2$/); assert.equal(await page.getByText("60.1000").count(), 0, "coordinates are shown"); assert.equal(await page.locator("ul.near").count(), 0); await tap("My places nearby", false); await page.locator("ul.near li").first().waitFor();
    await page.getByRole("link", { name: /The story of the tapestry/ }).waitFor(); await tap("Links"); assert.equal(await page.getByRole("link", { name: /The story of the tapestry/ }).count(), 0); await tap("Links");
    say("the map centres on it, among its neighbours"); const at = place("Harbour Castle").locations[0]; await page.waitForFunction((l) => { const m = globalThis.mapNow, c = m.getCenter(); return Math.abs(c.lng - l.lon) < 0.01 && Math.abs(c.lat - l.lat) < 0.01 && m.getZoom() > 11; }, at); assert.ok((await pins()).length > 1, "its neighbours are gone");
    say("a mention opens the place"); await page.locator(".my-note a", { hasText: "Tin Museum" }).click(); await title("The Tin Museum");
    say("a tapped pin opens its place"); await still(); const other = await page.evaluate(() => { const m = globalThis.mapNow, f = m.getSource("places").serialize().data.features.find((f) => f.properties.name !== document.querySelector("h1").textContent); m.jumpTo({ center: f.geometry.coordinates, zoom: 16 }); return f.properties.name; });
    await still(); const middle = await box(".map-side"); await page.waitForFunction(() => { const m = globalThis.mapNow, c = m.getCanvas(); return m.queryRenderedFeatures([c.clientWidth / 2, c.clientHeight / 2], { layers: ["one"] }).length; }); await page.mouse.click(middle.x + middle.width / 2, middle.y + middle.height / 2); await title(other);
    say("a place without a location says so"); await hash(`#/place/${place("The cafe with the blue door").id}`); await page.getByText("has no location yet").waitFor();
    say("the map can be hidden, and that is remembered"); await tap("Map"); assert.equal(await page.locator(".map-side").count(), 0); assert.ok((await box(".text-side")).width > width - 2); await page.reload(); await title("The cafe with the blue door"); assert.equal(await page.locator(".map-side").count(), 0); await tap("Map"); await page.locator(".map-side").waitFor();
    say("the border is dragged"); const side = async () => (await box(wide ? ".text-side" : ".map-side"))[wide ? "width" : "height"], near = (a, b) => Math.abs(a - b) < 3, usual = await side(), grip = await box(".divider"), gx = grip.x + grip.width / 2, gy = grip.y + grip.height / 2, by = wide ? [90, 0] : [0, 90];
    await page.mouse.move(gx, gy); await page.mouse.down(); await page.mouse.move(gx + by[0] / 2, gy + by[1] / 2, { steps: 4 }); await page.waitForFunction(() => document.querySelector(".dragging")); await page.mouse.move(gx + by[0], gy + by[1], { steps: 4 }); await page.mouse.up(); const larger = await side(); assert.ok(near(larger, usual + 90), `it went from ${usual} to ${larger}`);
    await page.reload(); await page.locator(".map-side").waitFor(); assert.ok(near(await side(), larger), "its place was forgotten"); await page.locator(".divider").dblclick(); assert.ok(near(await side(), usual), "a double tap doesn't put it back");
    await page.locator(".divider").press(wide ? "ArrowRight" : "ArrowDown"); assert.ok((await side()) > usual + 10, "the arrow keys do nothing"); await page.locator(".divider").press("Enter"); assert.ok(near(await side(), usual));
    say("tiles are all the same"); await hash("#/"); await tap("Tiles"); await row("Norland").click(); await title("Norland"); assert.equal(await page.locator(".row").count(), 0); await page.locator(".tile", { hasText: "Lower Lakes" }).waitFor(); await tap("Tiles"); await page.locator(".tile").first().waitFor({ state: "detached" });
    say("a filter changes list and map alike"); await tap(/^Filter/, false); await page.locator("dialog").getByRole("button", { name: "Food & drink", exact: true }).click(); await tap("Close"); const food = new Set(sample.categories.filter((c) => c.group === "Food & drink").map((c) => c.id)), cafes = sample.places.filter((p) => p.categoryIds?.some((c) => food.has(c)));
    assert.equal(parseInt(await page.locator(".filter-note").textContent()), cafes.length); const placed = cafes.filter((p) => p.locations).map((p) => p.name).sort(); await page.waitForFunction((n) => JSON.stringify(globalThis.mapNow?.getSource("places")?.serialize().data.features.map((f) => f.properties.name).sort()) === n, JSON.stringify(placed)); await tap("Show everything"); assert.equal(await page.locator(".filter-note").count(), 0);
    say("search, on the map too, and back to the results"); await hash("#/"); const field = page.getByPlaceholder("Search places and notes"); await field.fill("havnen"); await row("Harbour Castle").waitFor(); await page.waitForFunction(() => globalThis.mapNow?.getSource("places")?.serialize().data.features.length === 1); await row("Harbour Castle").click(); await title("Harbour Castle"); await tap("Back"); assert.equal(await field.inputValue(), "havnen");
    await field.fill("tapestry"); await page.getByText("Link: The story of the tapestry").waitFor(); await field.fill("nothing at all"); await page.getByText("Nothing found for").waitFor(); await tap("Clear");
    say("what's on"); await tap("What's on (2)"); await title("What's on"); assert.equal(await page.locator(".programme-of").count(), 2); assert.equal(await page.getByRole("link", { name: /Films this week/ }).getAttribute("href"), "https://example.org/films"); await tap("Back"); await title("Places");
    say("trips"); await tap("Trips"); await title("Trips"); await page.locator(".trip-row", { hasText: "Lower Lakes" }).click(); await title("Lower Lakes"); await page.waitForFunction(() => globalThis.mapNow?.getSource("places")?.serialize().data.features.some((f) => f.properties.name === "Old Mill")); await tap("Back"); await title("Trips"); await page.locator(".trip-row.last", { hasText: "Lower Lakes" }).waitFor();
    say("Back stays within its tab"); await hash("#/"); await tap("Places"); await row("Norland").click(); await title("Norland"); await tap("Trips"); await title("Trips"); await tap("Places"); await title("Norland"); await tap("Back"); await title("Places");
    say("group at another number"); await hash(`#/area/${place("Lower Lakes").id}`); await title("Lower Lakes"); assert.equal(await page.locator(".node.group").count(), 0); await hash("#/settings"); await page.getByRole("group", { name: /^Group lists/ }).getByRole("button", { name: "Never" }).click(); await page.locator('[aria-pressed="true"]', { hasText: "Never" }).waitFor(); await hash(`#/area/${place("Capital & Nearby").id}`); await title("Capital & Nearby"); assert.equal(await page.locator(".node.group").count(), 0);
    say("one list is grouped by its own button, and stays so"); const switched = page.getByRole("button", { name: "Group by category" }); await switched.click(); await page.locator(".node.group", { hasText: "Cafes" }).getByRole("link", { name: /Ten cafes by the water/ }).waitFor(); await page.reload(); await title("Capital & Nearby"); await page.locator(".node.group").first().waitFor(); assert.equal(await switched.getAttribute("aria-pressed"), "true"); await switched.click(); await page.locator(".node.group").first().waitFor({ state: "detached" });
    say("no heading is larger than the one above it"); await switched.click(); const sizes = await page.locator(".node .node").evaluateAll((all) => all.map((n) => [n.parentElement.closest(".node"), n].map((x) => parseFloat(getComputedStyle(x.querySelector(":scope > .head .name")).fontSize)))); assert.ok(sizes.length && sizes.every(([over, under]) => over > under), JSON.stringify(sizes)); await switched.click();
    say("the online map: Protomaps once chosen, OpenFreeMap when it doesn't answer"); await page.waitForFunction(() => localStorage.getItem("mirador-map-key") === "invented-key", null, { timeout: 15_000 });
    await hash("#/settings"); const online = page.getByRole("group", { name: "Online map" }); await online.getByRole("button", { name: "Protomaps" }).click(); await hash(`#/area/${place("Capital & Nearby").id}`); await title("Capital & Nearby");
    await page.waitForFunction(() => globalThis.mapNow?.getSource("protomaps") && globalThis.mapNow.getLayer("one"));
    say("OpenFreeMap steps in when Protomaps doesn't answer"); asked.down.add("protomaps"); await page.reload(); await title("Capital & Nearby"); await page.waitForFunction(() => globalThis.mapNow?.getLayer("sea") && globalThis.mapNow.getLayer("one") && !globalThis.mapNow.getSource("protomaps"));
    await hash("#/settings"); await page.getByText("Protomaps didn't answer").waitFor(); asked.down.delete("protomaps");
    say("and when only its tiles fail, without the map being touched"); asked.down.add("protomaps tiles"); await hash(`#/area/${place("Capital & Nearby").id}`); await page.reload(); await title("Capital & Nearby"); await page.waitForFunction(() => globalThis.mapNow?.getSource("protomaps"));
    await page.waitForFunction(() => globalThis.mapNow.getLayer("sea") && globalThis.mapNow.getLayer("one") && !globalThis.mapNow.getSource("protomaps"), null, { timeout: 25_000 }); asked.down.delete("protomaps tiles"); await hash("#/settings"); await online.getByRole("button", { name: "OpenFreeMap" }).click();
    say("the map's worker is named after the policy it came with"); const policy = (await fetch(server.url)).headers.get("content-security-policy"), mark = createHash("sha256").update(policy).digest("hex").slice(0, 8);
    const workers = readdirSync(join(import.meta.dirname, "../dist/assets")).filter((f) => f.startsWith("maplibre-gl-worker")); assert.ok(workers.length === 1 && workers[0].endsWith(`-${mark}.js`), `${workers} should end with ${mark}`);
    say("north stays up, unless set free"); await hash(`#/area/${place("Capital & Nearby").id}`); await title("Capital & Nearby"); await still();
    const turn = async () => { await page.locator(".map canvas").focus(); await page.keyboard.press("Shift+ArrowLeft"); await page.waitForTimeout(400); return page.evaluate(() => [globalThis.mapNow.getBearing(), globalThis.mapNow.dragRotate.isEnabled()]); };
    assert.deepEqual(await turn(), [0, false]); await hash("#/settings"); await page.getByRole("group", { name: "Turning" }).getByRole("button", { name: "Free" }).click(); await hash(`#/area/${place("Capital & Nearby").id}`); await title("Capital & Nearby"); await still();
    const [bearing, free] = await turn(); assert.ok(bearing !== 0 && free, `bearing ${bearing}`); await page.locator(".maplibregl-ctrl-compass").waitFor();
    await hash("#/settings"); await page.getByRole("group", { name: "Turning" }).getByRole("button", { name: "North up" }).click();
    say("only what is on the map"); await hash(`#/area/${place("Capital & Nearby").id}`); await title("Capital & Nearby"); await still(); const before = (await pins()).length;
    const c = await box(".map canvas"); await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2); for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(120); }
    // The button can be there already, from before Settings: the count is only right once the zoom has ended.
    await page.waitForTimeout(400); await still(); await tap("Only what is on the map"); await title("On the map"); const inView = await page.locator(".in-view [data-id]").count(); assert.ok(inView < before, `${inView} of ${before}`);
    const settingsAndBack = async (what) => {
      await still(); const at = await spot(); const page1 = page.url();
      await page.getByRole("button", { name: /^Settings and sync/ }).click(); await page.getByRole("heading", { name: "Maps on this device" }).waitFor(); await page.evaluate(() => { globalThis.mapNow = undefined; }); await tap("Back"); await still(); assert.equal(page.url(), page1); await page.waitForTimeout(900); await still();
      const now = await spot(); assert.ok(now.every((x, i) => Math.abs(x - at[i]) < 0.001), `${what}: ${at} became ${now}`);
    };
    say("Settings and back leave the map and the list as they were"); await settingsAndBack("moved, with the list following"); await title("On the map"); assert.equal(await page.locator(".in-view [data-id]").count(), inView);
    await tap("Show all"); await title("Capital & Nearby"); await settingsAndBack("moved"); await page.getByRole("button", { name: "Only what is on the map" }).waitFor();
    say("near a place"); await row("Harbour Castle").click(); await title("Harbour Castle"); await tap("My places nearby", false); await tap("All nearby, on the map"); await title("Near Harbour Castle");
    const km = await page.locator(".near-page [data-id]").allInnerTexts(); assert.ok(km.length > 1 && km.every((t) => /\d( m| km)/.test(t)), km.join("|"));
    say("near me"); const castle = place("Harbour Castle").locations[0]; await context.grantPermissions(["geolocation"]); await context.setGeolocation({ latitude: castle.lat + 0.01, longitude: castle.lon });
    await hash("#/"); await title("Places"); await tap("Near me"); await title("Near me"); await page.locator(".near-page [data-id]").first().waitFor();
    await page.waitForFunction(() => globalThis.mapNow.getSource("me")?.serialize().data.features.length === 1);
    say("directions in Google Maps"); await row("Harbour Castle").click(); await title("Harbour Castle"); assert.match(await page.getByRole("link", { name: "Directions in Google Maps" }).getAttribute("href"), /maps\/dir\/\?api=1&destination=/);
    await hash(`#/area/${place("Capital & Nearby").id}`); await title("Capital & Nearby");
    assert.deepEqual(errors, []); check(`${engine} ${width}x${height}`, true);
  } catch (e) { check(`${engine} ${width}x${height}, ${step}`, false, `${e.message.split("\n").slice(0, 4).join(" ")} ${errors.join(" ")}`); await page.screenshot({ path: join(shots, `browse-${engine}-${width}.png`) }).catch(() => {}); }
  await context.close();
}
try { await Promise.all(sizes.map((s, i) => use(s, codes[i]))); } finally { await browser.close(); await server.remove(); process.exit(); }
