// What the map shows of a country or a town, and its highlight: whole without places, its places with a margin, what is above an
// empty area; the colours of the first page and their switch; and all of it without internet.
//   npm run build && node e2e/borders.mjs [chromium|webkit]
import assert from "node:assert/strict";
import { TestServer } from "../test/python.ts";
import { ask, check, deadline, device, fill, sample } from "./common.mjs";

const engine = process.argv[2] ?? "chromium"; let step = ""; deadline(75, () => step); const say = (s) => { check(`${s}: starting`, true); step = s; };
const server = await new TestServer().start(), token = await fill(server), category = (kind) => sample.categories.find((c) => c.builtIn === kind).id, named = (name) => sample.places.find((p) => p.name === name).id;
// A country without places, in it a town with a border and one with nothing; and a disputed area, which is only framed.
const [land, town, empty, nobodys, plain] = ["land", "town", "empty", "nobodys", "plain"].map((x) => `${x}000000000000`.slice(0, 15)), ring = [[2.2, 48.8], [2.5, 48.8], [2.5, 48.95], [2.2, 48.95], [2.2, 48.8]];
await ask(server, "/api/changes", token, { ownerAsked: true, message: "Countries", ops: [[land, { name: "Westmark", countryCode: "FR", categoryIds: [category("country")] }], [town, { name: "Glass City", parentId: land, categoryIds: [category("city")], border: { polygons: [[ring]] } }],
  [empty, { name: "Further away", parentId: land, categoryIds: [category("group")] }], [plain, { name: "Plainton", parentId: land, categoryIds: [category("city")], locations: [{ lat: 47, lon: 2 }] }], [nobodys, { name: "Isle", countryCode: "TW", categoryIds: [category("country")] }]].map(([id, fields]) => ({ op: "create", collection: "places", id, fields })) });
const url = server.url.replace("127.0.0.1", "localhost"), offline = engine === "chromium", pad = device(engine, url, { width: 1180, height: 820 }, offline ? {} : { serviceWorkers: "block" });
/** What is in view, whether the highlight shows, and how many countries are in colour. */
const seen = () => pad.page.evaluate(() => { const m = globalThis.mapNow, b = m.getBounds(), of = (id) => m.getSource(id).serialize().data.features, xs = of("edge").flatMap((f) => f.geometry.coordinates.map((p) => p[0])); return { view: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], edge: of("edge").length, west: Math.min(...xs), veil: JSON.stringify(m.getPaintProperty("veil", "fill-opacity")), mine: of("mine").length, places: of("places").map((f) => m.project(f.geometry.coordinates)), size: [m.getCanvas().clientWidth, m.getCanvas().clientHeight] }; });
const open = async (hash, ready) => { await pad.page.evaluate((h) => (location.hash = h), hash); await pad.page.waitForFunction(ready ?? (() => { const m = globalThis.mapNow; return m?.getSource("edge") && !m.isMoving(); })); };
const lit = (n) => () => pad.page.waitForFunction((n) => { const m = globalThis.mapNow; return m?.getSource("edge") && !m.isMoving() && (m.getSource("edge").serialize().data.features.length > 0) === n; }, n), settled = async (hash, on) => { await open(hash); await lit(on)(); await pad.page.waitForTimeout(250); await lit(on)(); return seen(); };
const holds = ([w, s, e, n], [x, y]) => x > w && x < e && y > s && y < n, area = (id) => `#/area/${id}`;
try {
  say("sign in"); await pad.open(`/pair?code=${server.code("iPad")}`); await pad.click("Sign in"); await pad.page.locator("[data-id]", { hasText: "Westmark" }).waitFor();
  say("the first page colours my countries"); await pad.page.waitForFunction(() => globalThis.mapNow?.getSource("mine")?.serialize().data.features.length === 3); assert.equal((await seen()).edge, 0); await pad.shot(`${engine}-borders-home`);

  say("a country without places is shown whole, its main part"); let now = await settled(area(land), true);
  for (const at of [[-4.7, 48.4], [8.2, 48.9], [9.4, 42], [2.5, 51]]) assert.ok(holds(now.view, at), `${at} is not in ${now.view}`); assert.ok(!holds(now.view, [-52.3, 4.9])); assert.equal(now.mine, 0); assert.match(now.veil, /0\.5/); await pad.shot(`${engine}-borders-country`);
  say("a town by its own border"); now = await settled(area(town), true); assert.ok(ring.every((p) => holds(now.view, p)) && now.view[2] - now.view[0] < 1, now.view.join()); assert.equal(now.west, 2.2); await pad.shot(`${engine}-borders-town`);
  say("a town without a border has no highlight"); now = await settled(area(plain), false); assert.ok(holds(now.view, [2, 47])); assert.equal(now.mine, 0);
  say("an area with nothing shows what is above it"); now = await settled(area(empty), true); assert.ok(holds(now.view, [9.4, 42]) && holds(now.view, [-4.7, 48.4])); assert.ok(now.west < -4);
  say("a country with places shows these, with a margin, and is highlighted"); now = await settled(area(named("Capital & Nearby")), true); assert.ok(now.places.length > 3);
  for (const { x, y } of now.places) assert.ok(x > now.size[0] * 0.13 && x < now.size[0] * 0.87 && y > now.size[1] * 0.13 && y < now.size[1] * 0.87, `a place at ${x}, ${y} of ${now.size}`);
  say("what is disputed is framed, and not highlighted"); now = await settled(area(nobodys), false); assert.ok(holds(now.view, [121.5, 25]) && holds(now.view, [120.8, 22.1]) && !holds(now.view, [100, 24]), now.view.join());

  say("no highlight while a box is chosen, and it comes back"); await settled(area(land), true); await pad.click("Keep a part of the map on this device"); await lit(false)(); await pad.page.locator(".keeping").getByRole("button", { name: "Cancel" }).click(); await lit(true)();
  say("the switch for the first page"); await pad.settings(); await pad.page.getByRole("group", { name: "My countries on the globe" }).getByRole("button", { name: "Off" }).click(); await open("#/", () => globalThis.mapNow?.getSource("places") && location.hash === "#/"); await pad.page.waitForTimeout(500); assert.equal((await seen()).mine, 0);
  await pad.settings(); await pad.page.getByRole("button", { name: "Tinted" }).click(); await open("#/"); await pad.page.waitForFunction(() => globalThis.mapNow?.getSource("mine")?.serialize().data.features.length === 3);
  say("on e-ink a line and nothing else"); await pad.settings(); await pad.click("E-ink"); now = await settled(area(land), true); assert.doesNotMatch(now.veil, /0\.5/);

  if (offline) {
    say("without internet and server"); await pad.page.evaluate(() => navigator.serviceWorker.ready); await pad.page.waitForFunction(async () => { for (const k of await caches.keys()) if ((await (await caches.open(k)).keys()).some((r) => r.url.includes("/assets/countries-"))) return true; return false; });
    await pad.page.evaluate(() => (location.hash = "#/")); await pad.context.setOffline(true); await pad.page.reload(); now = await settled(area(land), true); assert.ok(holds(now.view, [9.4, 42]) && holds(now.view, [-4.7, 48.4])); check("the borders are there", true);
  }
  check("no errors in the page", !pad.errors.length, pad.errors.join(" | "));
} catch (e) { check(step, false, e.stack?.split("\n").slice(0, 4).join(" ")); await pad.shot(`${engine}-borders-failed`).catch(() => {}); }
await pad.close(); await server.remove(); process.exit();
