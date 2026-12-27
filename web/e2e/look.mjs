// Opens every screen on every size of device and puts the pictures on sheets, to be looked at. Fails on page errors, sideways scrolling and small targets.
//   npm run look [phone,light]      only some devices or themes      BROWSER=webkit      SHOTS=folder
import { createHash } from "node:crypto";
import { join } from "node:path";
import * as playwright from "playwright";
import { SCHEMA_VERSION } from "../src/model.gen.ts";
import { TestServer } from "../test/python.ts";
import { ask, check, deadline, fill, launch, mapService, sample, shots } from "./common.mjs";
import { routeFiles } from "./route-files.mjs";

const devices = { ipad: [1180, 820], upright: [744, 1133], phone: [390, 844], boox: [930, 1240] }, themes = ["light", "dark", "contrast"], only = process.argv[2]?.split(",") ?? [], wanted = (list) => { const some = list.filter((x) => only.includes(x)); return some.length ? some : list; };
deadline(75, () => "looking");
const server = await new TestServer().start(), at = () => new Date().toISOString(), call = (path, token, body) => ask(server, path, token, body); await fill(server);
const id = (name) => sample.places.find((p) => p.name === name).id, castle = id("Harbour Castle"), lakes = id("Lower Lakes");
// Another device with other ideas: questions of three kinds.
const phone = (await call("/api/pair", null, { code: server.code("Phone") })).token, { datasetId } = await call("/api/records?collection=settings", phone);
const change = (n, message, op) => ({ id: `look-change-${n}`, at: at(), message, ops: [op] });
const reply = await call("/api/sync", phone, { schemaVersion: SCHEMA_VERSION, datasetId, cursor: 0, changes: [
  change(1, "Harbour Castle: note", { op: "update", collection: "places", id: castle, fields: { note: { old: "an older note", new: "Go for the garden and the tower. Come early, before the ships arrive, and have lunch at the harbour." } } }),
  change(2, "Lower Lakes: deleted", { op: "delete", collection: "places", id: lakes, seen: 0 }),
  change(3, "Harbour Castle: area", { op: "update", collection: "places", id: castle, fields: { parentId: { old: "elsewhere000000", new: lakes } } }),
] });
{ // The route files, and the routes made of them.
  const { days, whole, beside, guide } = routeFiles, token = phone, put = async (f) => { const c = createHash("sha256").update(f.buffer).digest("hex"); const r = await fetch(`${server.url}/api/files/${c}`, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: f.buffer }); if (!r.ok) throw new Error(await r.text()); return c; }, [one, two, all] = await Promise.all([...days, whole].map(put)), placeId = id("Hill Farm");
  await call("/api/changes", token, { ops: [{ op: "create", collection: "routes", fields: { placeId, position: 1, name: "Two days", note: "With a night in the hut, which has to be booked.", source: "https://trails.example/tarn", parts: [{ file: one, name: "To the hut above the lake", distanceKm: 15.2, ascentM: 710 }, { file: two, name: "Over the pass", distanceKm: 17.4, ascentM: 690 }, { file: all, name: "The west side", distanceKm: 28.1, ascentM: 700, detour: true }] } }, { op: "create", collection: "routes", fields: { placeId, position: 2, name: "In one go, for runners", parts: [{ file: all, distanceKm: 28.1, ascentM: 700 }] } }].concat(beside.map(({ name, at: [lon, lat] }) => ({ op: "create", collection: "places", fields: { name, categoryIds: [sample.categories.find((c) => c.name === "Cafes").id], locations: [{ lat, lon }] } })), { op: "create", collection: "pages", fields: { placeId, title: "Guide", body: guide } }), message: "Routes", ownerAsked: true });
}
const questions = Object.fromEntries(reply.records.conflicts.map((q) => [q.kind === "delete" ? "delete" : q.field, q.id]));
check("three questions", Object.keys(questions).sort().join() === "delete,note,parentId", JSON.stringify(reply.results.map((r) => r.status)));

const screens = { home: "#/", country: `#/area/${id("Norland")}`, grouped: `#/area/${id("Capital & Nearby")}`, place: `#/place/${castle}`, programmes: "#/programmes", categories: "#/categories", near: `#/near/place/${castle}`, add: `#/add/area/${lakes}`, rejected: "#/rejected", trips: "#/trips", trip: "#/trips/trip/trip10000000000", stop: "#/trips/trip/trip10000000000/stop/j01000000000000", plans: "#/trips/trip/trip00000000000", "adding to a trip": "#/trips/trip/trip10000000000/stop/j07000000000000/pick", note: `#/question/${questions.note}`, delete: `#/question/${questions.delete}`, area: `#/question/${questions.parentId}`, settings: "#/settings" };
const engine = process.env.BROWSER ?? "chromium", browser = await playwright[engine].launch(launch(engine)), bad = [], taken = {};
async function look(name, theme, code) {
  const [width, height] = devices[name], context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: "block" }); const services = await mapService(context); const page = await context.newPage(); let where = "";
  // The server's maps, played: one that another device keeps, and the size of any box.
  const files = [{ part: "map", name: "lakes-map-20261220.pmtiles", build: "20261220", bytes: 193e6, pieces: [], minzoom: 7, maxzoom: 14 }]; await context.route("**/api/maps", (r) => r.fulfill({ json: { piece: 4194304, overview: 6, newest: "20261220", areas: [{ id: "lakes", name: "Lower Lakes and the hills around them", box: [7, 61, 8, 62], added: at(), about: 193e6, files, waiting: false, error: null }] } }));
  await context.route("**/api/maps/estimate", (r) => r.fulfill({ json: { map: 102e6, heights: 11e6, bytes: 113e6, world: 112e6, most: 2e9 } }));
  page.setDefaultTimeout(20_000); page.on("pageerror", (e) => bad.push(`${name} ${where}: ${e.message}`));
  const shot = async (theme, screen) => {
    where = screen; await page.waitForTimeout(120); await page.waitForFunction(() => [...document.querySelectorAll(".hero")].every((i) => i.complete)); // Before that a picture of unknown size has no height.
    bad.push(...(await page.evaluate(() => {
      const r = []; if (document.documentElement.scrollWidth > innerWidth) r.push("wider than the screen");
      for (const s of document.querySelectorAll(".scroll, .welcome")) if (s.scrollWidth > s.clientWidth + 1) r.push(`${s.scrollWidth - s.clientWidth} px too wide`);
      const small = [...document.querySelectorAll("button, select, input")].filter((b) => { const x = b.getBoundingClientRect(); return x.width && (x.height < 30 || x.width < 24) && !b.closest(".path"); });
      if (small.length) r.push(`small target: ${small[0].getAttribute("aria-label") || small[0].textContent || small[0].tagName} ${Math.round(small[0].getBoundingClientRect().width)}x${Math.round(small[0].getBoundingClientRect().height)}`); return r;
    })).map((x) => `${name} ${screen}: ${x}`));
    (taken[`${name}-${theme}`] ??= []).push([screen, await page.screenshot()]);
  };
  try {
  await page.goto(`${server.url}/pair?code=${code}`); await page.getByRole("button", { name: "Sign in" }).waitFor(); await shot(theme, "sign in");
  await page.getByRole("button", { name: "Sign in" }).click(); await page.getByText("Norland").first().waitFor();
  await page.evaluate((h) => (location.hash = h), `#/place/${castle}`); const tap = (name) => page.getByRole("button", { name, exact: true }).first().click();
  await tap("Edit"); await tap("Edit description"); await page.locator(".cm-content").waitFor(); await context.setOffline(true); /* what is changed now has to wait */ await page.locator(".cm-content").fill("A small castle above the harbour."); await tap("Save"); await page.locator(".cm-content").waitFor({ state: "detached" });
  await page.getByRole("button", { name: /1 waiting/ }).waitFor(); await page.route("**/api/sync", (r) => r.abort()); await context.setOffline(false);
    await page.evaluate((t) => localStorage.setItem("mirador-prefs", JSON.stringify({ theme: t })), theme); await page.evaluate(() => (location.hash = "#/")); await page.reload();
    for (const [screen, hash] of Object.entries(screens)) { await page.evaluate((h) => (location.hash = h), hash); await page.locator(".scroll").waitFor(); await shot(theme, screen); }
    // Editing: the marked page, and its largest fields.
    const top = () => page.locator(".scroll").evaluate((e) => (e.scrollTop = 0)), bring = (s) => page.locator(s).first().evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.evaluate((h) => (location.hash = h), screens.place); await tap("Edit"); await top(); await shot(theme, "editing"); if (theme !== "contrast") { await page.evaluate(() => (document.documentElement.dataset.marks = "line")); await shot(theme, "editing, outlined"); await page.evaluate(() => (document.documentElement.dataset.marks = "tint")); } await bring(".fold-head.held"); await shot(theme, "what is empty");
    await tap("Edit categories"); await bring(".field"); await shot(theme, "categories"); await page.locator(".field").getByRole("button", { name: "Done" }).click(); await tap("Season"); await bring(".field"); await shot(theme, "season"); await tap("Cancel"); await tap("Link"); await bring(".field"); await shot(theme, "a link"); await tap("Cancel");
    await tap("Edit the visit, about Summer 2015"); await bring(".field"); await shot(theme, "a visit"); await tap("Cancel"); await tap("Edit my note"); await page.locator(".cm-content").waitFor(); await bring(".field"); await shot(theme, "a note"); await tap("Larger"); await shot(theme, "a note, large"); await tap("Small again"); await tap("Cancel");
    await tap("Move to another area"); await shot(theme, "moving it"); await tap("Close"); await bring(".ending"); await shot(theme, "the end of the page"); await tap("Done"); await page.evaluate((h) => (location.hash = h), screens.grouped); await tap("Edit"); await bring(".node.group .links"); await shot(theme, "a list, editing"); await bring(".ordering"); await shot(theme, "a list, in order"); await tap("Done");
    await page.evaluate(() => (location.hash = "#/categories")); await page.locator(".category", { hasText: "Gardens & parks" }).click(); await tap("Merge into another"); await bring(".field"); await shot(theme, "a category"); await tap("Cancel");
    // Finding: what was found, the card, a spot, a location's field, and picking on the map.
    const go = (h) => page.evaluate((x) => (location.hash = x), h), results = page.locator(".found-list li button"), shown = async (n) => { await n.waitFor(); await page.waitForTimeout(400); };
    await go(`#/add/area/${id("Norland")}`); await page.getByLabel("Find a place to add").fill("castle"); await shown(results.nth(2)); await shot(theme, "found"); await results.first().click(); await shot(theme, "the card"); await go(`#/add/area/${id("Norland")}/at/60.13,5.21`); await shown(results.first()); await shot(theme, "at a spot");
    await go(`#/place/${id("Quay Theatre")}`); await page.getByRole("heading", { level: 1, name: "Quay Theatre" }).waitFor(); await shot(theme, "no location yet"); await tap("Edit"); await tap("Location"); await shown(results.first()); await results.first().click(); await bring(".field"); await shot(theme, "a location"); await tap("Pick on the map"); await shown(page.locator(".the-pin")); await shot(theme, "picking"); await page.locator(".map-bar").getByRole("button", { name: "Cancel" }).click(); await page.locator(".field").getByRole("button", { name: "Cancel" }).click(); await tap("Done");
    // A route with two variants, one of them in stages with a detour.
    await go(`#/place/${id("Hill Farm")}`); await page.locator(".stages button").first().waitFor(); await bring(".route"); await page.waitForTimeout(500); await shot(theme, "a route"); await page.locator(".stages button").nth(1).click(); await page.waitForTimeout(500); await shot(theme, "one stage"); await page.locator(".stages button").nth(1).click(); await bring(".profile"); await page.locator(".profile svg").focus(); for (let i = 0; i < 4; i++) await page.keyboard.press("Shift+ArrowRight"); await page.waitForTimeout(400); await shot(theme, "its profile"); await page.locator(".fold-head", { hasText: "My places near the route" }).click(); await bring(".near"); await shot(theme, "near the route"); await page.locator(".fold-head", { hasText: "My places near the route" }).click(); await bring(".guide"); await shot(theme, "the guide");
    await go("#/area/" + id("Lavender fields")); await page.waitForTimeout(300); await shot(theme, "a route in its area"); await go(`#/place/${id("Hill Farm")}`); await page.locator(".stages button").first().waitFor(); await tap("Send or save the route"); await shot(theme, "sending a route"); await tap("Close"); await tap("Edit"); await tap("Edit route"); await bring(".field"); await shot(theme, "editing a route"); await tap("Cancel"); await tap("Done");
    await go("#/settings"); await page.getByText("On the server, for other devices").waitFor(); await bring("h3:has-text('Maps on this device'), h2:has-text('Maps on this device')"); await shot(theme, "stored maps");
    await go(screens.grouped); await page.getByRole("heading", { level: 1, name: "Capital & Nearby" }).waitFor(); await tap("Keep a part of the map on this device"); await page.getByText("113 MB, and once 121 MB").waitFor(); await page.waitForTimeout(800); await shot(theme, "keeping a part of the map");
    const bar = await page.locator(".keeping").boundingBox(); const controls = await Promise.all((await page.locator(".maplibregl-ctrl-top-right button").all()).map((b) => b.boundingBox())); for (const c of await page.locator(".corner").all()) { const b = await c.boundingBox(); if (b.y < 0 || b.x < 0 || b.x + b.width > width || b.y + b.height > bar.y || controls.some((k) => k && k.x < b.x + b.width && b.x < k.x + k.width && k.y < b.y + b.height && b.y < k.y + k.height)) bad.push(`${name}: a corner of the box is out of reach`); } await tap("Cancel");
    await page.evaluate(() => (location.hash = "#/")); await page.getByPlaceholder("Search places and notes").fill("castle garden"); await page.locator(".rows.found .row").first().waitFor(); await shot(theme, "search"); await page.getByRole("button", { name: "Clear" }).click();
    await page.getByRole("button", { name: /^Filter/ }).click(); await page.locator("dialog").getByRole("button", { name: "Nature", exact: true }).click(); await shot(theme, "filter"); await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Tiles" }).click(); await page.evaluate((h) => (location.hash = h), screens.country); await shot(theme, "tiles");
    await page.getByRole("button", { name: "Map", exact: true }).click(); await page.evaluate((h) => (location.hash = h), screens.place); await shot(theme, "without the map");
    // Looking up details needs the server, so what waited is sent first.
    await page.unroute("**/api/sync"); await page.evaluate(() => (location.hash = "#/settings")); await tap("Sync now"); await page.getByText("In step with the server").waitFor(); await page.evaluate((h) => (location.hash = h), screens.place); await page.getByRole("heading", { level: 1, name: "Harbour Castle" }).waitFor();
    const row = (kind, value, more = {}) => ({ kind, value, source: "Google", url: "https://maps.example/7", quotes: [], byModel: false, sure: true, also: [], ...more }), own = { source: "its own site", url: "https://fort.example/visit", byModel: true }; services.details = { found: [row("site", "https://www.the-fort-above-the-harbour.example/visitors/"), row("opening", "Mon closed, Tue to Sun 10:00 to 16:00", { sure: false }), row("opening", "Mon to Sun 9:00 to 18:00 from April to September, and 10:00 to 16:00 otherwise", { source: "OpenStreetMap", sure: false }), row("price", "15 EUR for adults", { ...own, quotes: ["Adults 15 EUR, children free"] }), row("booking", "Advised in summer", { ...own, quotes: ["In summer we advise to book."] })], failed: [{ source: "its own site", why: "a.example doesn't let programs read it" }], closed: "for now" };
    await tap("Edit"); await tap("Look up details"); await page.locator(".lookup .by-model").first().click(); await bring(".field"); await shot(theme, "looked up"); await page.locator(".lookup").getByRole("button", { name: "Close" }).click(); await bring(".facts"); await shot(theme, "read by a model");
  } catch (e) { await page.screenshot({ path: join(shots, `look-stopped-${name}-${theme}.png`) }).catch(() => {}); throw new Error(`${name} ${theme}, after ${where}: ${e.message}`); }
  await context.close();
}
try {
  const codes = wanted(Object.keys(devices)).flatMap((d) => wanted(themes).map((t) => [d, t, server.code(`${d} ${t}`)]));
  await Promise.all(codes.map((x) => look(...x)));
  const paper = await browser.newPage({ viewport: { width: 1800, height: 900 } });
  for (const [name, list] of Object.entries(taken)) {
    await paper.setContent(`<body style="margin:8px;background:#888;font:600 14px sans-serif"><div style="display:grid;grid-template-columns:repeat(${name.startsWith("ipad") ? 3 : name.startsWith("phone") ? 6 : 4},1fr);gap:8px">${list.map(([s, png]) => `<div>${s}<img style="width:100%;display:block" src="data:image/png;base64,${png.toString("base64")}"></div>`).join("")}</div>`);
    await paper.screenshot({ path: join(shots, `sheet-${name}.png`), fullPage: true });
  }
  check("every screen fits, without errors", !bad.length, [...new Set(bad)].join("\n     "));
} catch (e) { check("looking stopped", false, `${e.message.split("\n").slice(0, 5).join(" ")} ${[...new Set(bad)].join(" | ")}`); } finally { await browser.close(); await server.remove(); process.exit(); }
