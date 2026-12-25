// The map without internet: an area is kept with a broken download in between, then drawn without internet and without the
// server; what was seen online; only stored maps; and removing everything. The server cuts from an invented world.
//   npm run build && node e2e/maps.mjs [chromium|webkit]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { TestServer } from "../test/python.ts";
import { check, deadline, device, fill, sample } from "./common.mjs";

const browser = process.argv[2] ?? "chromium", repo = resolve(import.meta.dirname, "../.."), world = mkdtempSync(join(tmpdir(), "mirador-world-")); let step = "";
process.on("exit", () => rmSync(world, { recursive: true, force: true })); deadline(110, () => step);
execFileSync(join(repo, ".venv/bin/python"), [join(repo, "tests/invented_map.py"), world, "90"]);
const server = new TestServer(); Object.assign(server.env, { MIRADOR_MAP_SOURCE: join(world, "world.pmtiles"), MIRADOR_HEIGHT_SOURCE: join(world, "heights.pmtiles") }); await server.start(); await fill(server);
const url = server.url.replace("127.0.0.1", "localhost"), say = (s) => { check(`${s}: starting`, true); step = s; }, id = (name) => sample.places.find((p) => p.name === name).id;
// Without a service worker: in WebKit the requests of a page that it controls can't be played.
const pad = device(browser, url, { width: 1180, height: 820 }, { tiles: true, serviceWorkers: "block" }), CASTLE = [5.2, 60.1], AWAY = [40, 30];
const hash = (h) => pad.page.evaluate((x) => (location.hash = x), h), 
  // With an event, as when a hand moved it: otherwise the map goes back to the open area when its size changes.
  look = (at, zoom) => pad.page.evaluate(([center, zoom]) => globalThis.mapNow.jumpTo({ center, zoom }, { originalEvent: {} }), [at, zoom]);
/** From which layer and which zoom the middle of the map is drawn. */
const drawn = (want, more = {}) => pad.page.waitForFunction((want) => { const m = globalThis.mapNow; if (!m?.getLayer("meadow")) return false; const c = m.getCanvas(), f = m.queryRenderedFeatures([c.clientWidth / 2, c.clientHeight / 2], { layers: ["meadow", "lake"] })[0]; globalThis.drawnNow = f && `${f.layer.id} ${f.properties.z}`; return globalThis.drawnNow === want; }, want, { timeout: 12_000, ...more })
  .catch(async () => { throw new Error(`wanted ${want}, but the map shows ${await pad.page.evaluate(() => `${globalThis.drawnNow} at ${globalThis.mapNow.getCenter()} zoom ${globalThis.mapNow.getZoom().toFixed(1)}`)}`); });
const row = (name) => pad.page.locator(".stored li", { hasText: name }), area = () => hash(`#/area/${id("Capital & Nearby")}`), maps = async () => { await hash("#/settings"); await pad.page.evaluate(() => { globalThis.mapNow = undefined; }); await pad.page.getByRole("heading", { name: "Maps on this device" }).waitFor(); };
const ready = () => pad.page.waitForFunction(() => { const m = globalThis.mapNow; return m?.getLayer("meadow") && !m.isMoving(); });
const files = () => pad.page.evaluate(async () => { const out = []; for await (const [name, h] of await (await navigator.storage.getDirectory()).getDirectoryHandle("maps", { create: true })) out.push([name, (await h.getFile()).size]); return out; });
try {
  say("sign in"); await pad.open(`/pair?code=${server.code("iPad")}`); await pad.click("Sign in"); await pad.page.locator("[data-id]", { hasText: "Norland" }).waitFor(); await area(); await ready(); await look(CASTLE, 12); await drawn("meadow 12");

  say("the box around the area says how large it is"); await pad.page.locator(".corner").first().waitFor({ state: "detached" }); await hash("#/"); await area(); await pad.click("Keep a part of the map on this device"); await pad.page.locator(".corner").nth(3).waitFor(); await pad.page.getByText(/MB, and once \d+ MB for the world/).waitFor({ timeout: 15_000 });
  const before = await pad.page.locator(".keeping p").first().textContent(), corner = await pad.page.locator(".corner").first().boundingBox(); await pad.shot(`${browser}-keep`);
  await pad.page.mouse.move(corner.x + 22, corner.y + 22); await pad.page.mouse.down(); await pad.page.mouse.move(corner.x + 90, corner.y + 80, { steps: 5 }); await pad.page.mouse.up(); await pad.page.getByText("Measuring").waitFor(); await pad.page.getByText(/MB, and once/).waitFor({ timeout: 15_000 }); check("a corner can be dragged", true, before);
  const bar = await pad.page.locator(".keeping").boundingBox(); for (const c of await pad.page.locator(".corner").all()) { const b = await c.boundingBox(); assert.ok(b.y + b.height <= bar.y, "a corner is under the bar"); } check("all corners are above the bar", true);
  const lines = (n) => pad.page.waitForFunction((n) => { const m = globalThis.mapNow; return m.getSource("boxes").serialize().data.features.length === n && (m.queryRenderedFeatures({ layers: ["box"] }).length > 0) === n > 0; }, n, { timeout: 5000 });
  say("Cancel takes the box away, lines and corners"); await lines(1); await pad.page.locator(".keeping").getByRole("button", { name: "Cancel" }).click(); await pad.page.locator(".corner").first().waitFor({ state: "detached" }); await lines(0); await pad.click("Keep a part of the map on this device"); await lines(1); await pad.page.getByText(/MB, and once/).waitFor({ timeout: 15_000 });

  say("a download that breaks off goes on"); let pieces = 0; const some = (r) => (r.request().url().includes("-map-") && !r.request().url().includes("world") && ++pieces === 2 ? r.abort() : r.continue()); await pad.context.route("**/api/maps/files/**", some);
  assert.equal(await pad.page.getByLabel("Name of this part of the map").inputValue(), "Capital & Nearby"); await pad.click("Keep on this device"); await pad.page.getByText(/is on its way/).waitFor(); await maps(); await row("Capital & Nearby").getByText("It goes on when the server can be reached").waitFor({ timeout: 25_000 }); await pad.shot(`${browser}-maps-waiting`);
  const broken = (await files()).find(([n]) => !n.startsWith("world") && n.includes("-map-")); assert.equal(broken[1], 4 * 1024 * 1024); await pad.page.reload(); await row("Capital & Nearby").getByText(/Map of/).waitFor({ timeout: 25_000 }); await row("World overview").getByText(/Map of/).waitFor(); check("after a reload it is complete", (await files()).length === 3, `${pieces} pieces asked`);
  await pad.page.waitForFunction(() => new Promise((done) => { const r = indexedDB.open("mirador-map"); r.onsuccess = () => { const q = r.result.transaction("facts").objectStore("facts").get("basics"); q.onsuccess = () => { r.result.close(); done(!!q.result); }; }; }), null, { timeout: 15_000 });

  say("without internet and server, detail inside and the overview outside"); pad.asked.down.add("internet"); await pad.context.route(/\/api\//, (r) => r.abort()); await maps(); await pad.click("Clear what was seen"); await pad.page.getByText("0 MB of at most 200 MB").waitFor();
  await area(); await pad.page.reload(); await ready(); await look(CASTLE, 14); await drawn("meadow 14"); await pad.shot(`${browser}-inside`); await look(AWAY, 11); await drawn("lake 6"); await look([5.2, 60.6], 13); await drawn("lake 6"); await look(AWAY, 2); await drawn("lake 2");
  await look(CASTLE, 13); await pad.page.waitForFunction(() => globalThis.mapNow.querySourceFeatures("contours", { sourceLayer: "contours" }).length > 0, null, { timeout: 12_000 }); check("height lines are drawn from the stored heights", true);
  check("no error is shown", !/error|fail/i.test(await pad.text()));

  say("the internet comes back"); pad.asked.down.clear(); await look(AWAY, 11); await pad.page.evaluate(() => dispatchEvent(new Event("online"))); await drawn("meadow 11"); check("what was coarse is drawn in detail", true);
  say("what was seen online stays"); await pad.page.waitForTimeout(700); pad.asked.down.add("internet"); await pad.page.reload(); await ready(); await look(AWAY, 11); await drawn("meadow 11"); await look([60, 30], 11); await drawn("lake 6");

  say("only stored maps"); pad.asked.down.clear(); await maps(); await pad.click("Only stored maps"); await area(); await ready(); pad.asked.length = 0; await look([80, 20], 11); await drawn("lake 6"); assert.deepEqual(pad.asked.filter(() => true), []); await maps(); await pad.shot(`${browser}-maps`); await pad.page.getByRole("button", { name: "Allowed" }).click();
  await area(); await ready(); await look([80, 20], 11); await drawn("meadow 11"); check("and the internet again when it is allowed", true);

  say("the internet, but no server, in an area never opened before"); await hash(`#/area/${id("Lower Lakes")}`); await pad.page.getByRole("heading", { name: "Lower Lakes" }).first().waitFor(); await ready(); await look([7.6, 61.2], 12); await drawn("meadow 12"); await pad.click("Keep a part of the map on this device"); await pad.page.getByText("The server can't be reached now").waitFor(); await pad.page.locator(".keeping").getByRole("button", { name: "Cancel" }).click();

  say("remove"); await pad.context.unroute(/\/api\//); await maps(); for (const name of ["Capital & Nearby", "World overview"]) { await row(name).getByRole("button", { name: "Remove", exact: true }).click(); await pad.click(`Remove ${name} from this device`); await pad.page.locator(".stored li", { hasText: name }).getByText(/Map of/).waitFor({ state: "detached" }); }
  await pad.page.waitForTimeout(300); assert.deepEqual(await files(), []); await pad.page.getByText("On the server, for other devices").waitFor({ timeout: 10_000 }); await pad.page.getByRole("group", { name: "Room for what was seen online" }).getByRole("button", { name: "Off", exact: true }).click(); await pad.page.getByText("Nothing is kept.").waitFor(); check("nothing is left on the device", true);
  check("no errors in the page", !pad.errors.length, pad.errors.join(" | "));

  if (browser === "chromium") {
    say("the closed app opens with its map, without any network"); const tablet = device(browser, url, { width: 1000, height: 700 }, { tiles: true }); const p = await tablet.open(`/pair?code=${server.code("Boox")}`); await tablet.click("Sign in"); await p.locator("[data-id]", { hasText: "Norland" }).waitFor(); await p.evaluate(() => navigator.serviceWorker.ready); await p.evaluate(() => (location.hash = "#/settings"));
    await tablet.click("Keep here too"); await p.locator(".stored li", { hasText: "Capital & Nearby" }).getByText(/Map of/).waitFor({ timeout: 25_000 }); await p.locator(".stored li", { hasText: "World overview" }).getByText(/Map of/).waitFor({ timeout: 25_000 }); await p.waitForTimeout(2500); await tablet.close();
    await server.stop(); tablet.asked.down.add("internet"); const q = await tablet.open(`/#/area/${id("Capital & Nearby")}`); await q.waitForFunction(() => globalThis.mapNow?.getLayer("meadow")); await q.evaluate(() => globalThis.mapNow.jumpTo({ center: [5.2, 60.1], zoom: 14 }));
    await q.waitForFunction(() => { const m = globalThis.mapNow, c = m.getCanvas(); return m.queryRenderedFeatures([c.clientWidth / 2, c.clientHeight / 2], { layers: ["meadow"] })[0]?.properties.z === 14; }); check("it does", !tablet.errors.length, tablet.errors.join(" | ")); await tablet.close();
  }
} catch (e) {
  check(`${step} stopped`, false, e.message.split("\n").slice(0, 5).join(" ")); if (pad.page && !pad.page.isClosed()) { console.log(`--- ${pad.page.url()}\n${(await pad.text().catch(() => "")).slice(0, 900)}\nerrors: ${pad.errors.join(" | ")}`); await pad.shot(`${browser}-maps-stopped`).catch(() => {}); }
} finally { await pad.context?.close().catch(() => {}); await server.remove(); process.exit(); }
