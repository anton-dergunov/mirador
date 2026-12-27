// Routes, as a person uses them: adding day files, choosing a stage and a variant, editing, saving for other apps, taking it
// back, and all of it again without the server. The files are invented.
//   npm run build && node e2e/routes.mjs [chromium|webkit]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as playwright from "playwright";
import { TestServer } from "../test/python.ts";
import { ask, check, deadline, device, fill, launch, mapService, sample, shots } from "./common.mjs";
import { routeFiles } from "./route-files.mjs";

const engine = process.argv[2] ?? "chromium", id = (name) => sample.places.find((p) => p.name === name).id, theatre = id("Quay Theatre"), castle = id("Harbour Castle");
deadline(60, () => "routes");
const { days, whole, map } = routeFiles;
async function begin() {
  const server = await new TestServer().start(), token = await fill(server);
  const routes = async () => ((await ask(server, "/api/records?collection=routes", token)).records.routes ?? []).filter((r) => !r.deleted);
  const until = async (ok) => { let all; for (let i = 0; i < 60; i++) { if (ok((all = await routes()))) return all; await new Promise((r) => setTimeout(r, 150)); } throw new Error(`the server has ${JSON.stringify(all).slice(0, 400)}`); };
  return { server, token, until };
}
const browser = await playwright[engine].launch(launch(engine));
/** What the map draws: how many lines, how many of them strong, the dots, and whether the box is in sight. */
const onMap = (page, lines, strong, box) => page.waitForFunction(([lines, strong, box]) => {
  const m = globalThis.mapNow, s = m?.getSource("ways"); if (!s || m.isMoving()) return false; const all = s.serialize().data.features, b = m.getBounds();
  return all.length === lines && all.filter((f) => f.properties.on).length === strong && (!box || (b.getWest() < box[0] && b.getSouth() < box[1] && b.getEast() > box[2] && b.getNorth() > box[3] && b.getEast() - b.getWest() < 8 * (box[2] - box[0]) + 0.1));
}, [lines, strong, box]).catch(async () => { throw new Error(`wanted ${lines} lines, ${strong} strong, in ${box}; the map has ${await page.evaluate(() => { const m = globalThis.mapNow; return JSON.stringify([m?.getSource("ways")?.serialize().data.features.map((f) => f.properties), m?.getBounds().toArray()]); })}`); });
const saved = async (page, tap) => { const [d] = await Promise.all([page.waitForEvent("download"), tap()]); return [d.suggestedFilename(), readFileSync(await d.path(), "utf8")]; };

async function use([width, height], theme) {
  const { server, token, until } = await begin(), context = await browser.newContext({ viewport: { width, height }, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: "block" }), page = await context.newPage(), errors = []; let step = "", n = 0;
  await mapService(context); page.setDefaultTimeout(8000); page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => /Content.Security|Refused to/i.test(m.text()) && !/apply a stylesheet/.test(m.text()) && errors.push(m.text()));
  const say = (s) => (step = s), tap = (name, exact = true) => page.getByRole("button", { name, exact }).first().click(), field = page.locator(".field"), stage = (name) => page.locator(".stages button", { hasText: name }), title = (name) => page.getByRole("heading", { level: 1, name }).waitFor(), closed = () => field.waitFor({ state: "detached" });
  const shot = async (name) => { await page.waitForTimeout(300); const wide = await page.evaluate(() => [...document.querySelectorAll(".scroll, .sheet")].some((s) => s.scrollWidth > s.clientWidth + 1)); assert.ok(!wide, `${name} is too wide`); await page.screenshot({ path: join(shots, `routes-${engine}-${width}-${theme}-${n++}-${name}.png`) }); };
  const mapped = async (...x) => { if (width > 700) await onMap(page, ...x); };
  try {
    say("sign in"); await page.addInitScript((t) => { if (!localStorage.getItem("mirador-prefs")) localStorage.setItem("mirador-prefs", JSON.stringify({ theme: t })); }, theme);
    await page.goto(`${server.url.replace("127.0.0.1", "localhost")}/pair?code=${server.code("pad")}`); await tap("Sign in"); await page.getByText("Norland").first().waitFor();
    say("a file that is none says so"); await page.evaluate((h) => (location.hash = h), `#/place/${theatre}`); await title("Quay Theatre"); assert.equal(await page.locator(".route").count(), 0); await tap("Edit"); await tap("Route");
    await page.getByLabel("Route files").setInputFiles({ name: "notes.gpx", mimeType: "", buffer: Buffer.from("only words") }); await page.locator(".problem").waitFor(); assert.match(await page.locator(".problem").innerText(), /^notes\.gpx: /); await shot("no route file");
    say("day files, the wrong way round"); await page.getByLabel("Route files").setInputFiles([days[1], days[0]]); await page.locator(".variant").waitFor(); assert.equal(await page.locator(".variant").count(), 1); assert.deepEqual(await page.locator(".stage-edit input").evaluateAll((all) => all.map((x) => x.value)), ["To the hut", "Over the pass"]); assert.equal(await page.locator(".problem").count(), 0);
    say("as routes of their own, and back"); await tap("Routes of their own"); await page.waitForFunction(() => document.querySelectorAll(".variant").length === 2); await tap("Stages of one route"); await page.waitForFunction(() => document.querySelectorAll(".variant").length === 1);
    await field.getByLabel(/Name of this variant/).fill("Two days"); await shot("adding"); await tap("Add it"); await closed(); await tap("Done");
    const [first] = await until((all) => all.length === 1); assert.deepEqual([first.name, first.placeId, first.parts.map((p) => p.name)], ["Two days", theatre, ["To the hut", "Over the pass"]]);
    say("the place got a location"); const { records } = await ask(server, "/api/records?collection=places", token); assert.ok(Math.abs(records.places.find((p) => p.id === theatre).locations[0].lat - 61) < 0.001);
    say("it is on the map, all of it"); await stage("To the hut").waitFor(); await mapped(2, 2, map.all); await shot("on its page");
    say("one stage, and all again"); await stage("Over the pass").click(); await mapped(2, 1, map.second); assert.equal(await stage("Over the pass").getAttribute("aria-pressed"), "true"); await shot("one stage");
    say("a stage for another app"); await tap("Send or save the route"); const [name, body] = await saved(page, () => tap("Save file")); assert.equal(name, "Quay Theatre, 2 Over the pass.gpx"); assert.equal(body.match(/<trk>/g).length, 1); await shot("sending");
    say("the whole of it as KML"); await tap("The whole route"); await tap("KML"); const [kml, inside] = await saved(page, () => tap("Save file")); assert.equal(kml, "Quay Theatre, Two days.kml"); assert.equal(inside.match(/<LineString>/g).length, 2); assert.equal(await page.getByRole("button", { name: /original/ }).count(), 0); await page.locator("dialog").getByRole("button", { name: "Close" }).click();
    await stage("Over the pass").click(); await mapped(2, 2, map.all);
    say("another variant"); await tap("Edit"); await tap("Another route"); await page.getByLabel("Route files").setInputFiles(whole); await page.locator(".variant").waitFor(); await tap("Add it"); await closed(); await until((all) => all.length === 2); await tap("Done");
    const chips = page.getByRole("group", { name: "Variants" }).getByRole("button"); assert.equal(await chips.count(), 2); await chips.nth(1).click(); await mapped(1, 1); await shot("another variant");
    say("its original file"); await tap("Send or save the route"); const [, original] = await saved(page, () => tap("Save the original file, as it was added")); assert.equal(original, whole.buffer.toString()); await page.locator("dialog").getByRole("button", { name: "Close" }).click();
    say("editing: a word, an order, a detour"); await chips.nth(0).click(); await tap("Edit"); await tap("Edit route"); await page.getByLabel("A word about it").fill("The hut is closed in winter."); await page.getByRole("button", { name: "Over the pass: a detour" }).click(); await shot("editing"); await tap("Save"); await closed();
    const [changed] = (await until((all) => all.some((r) => r.note))).filter((r) => r.note); assert.deepEqual(changed.parts.map((p) => !!p.detour), [false, true]); await page.getByText("The hut is closed in winter.").waitFor(); await page.locator(".stages .aside").waitFor(); await mapped(2, 2, map.first); await shot("with a detour");
    say("undo"); await page.locator(".toast button").click(); await until((all) => all.every((r) => !r.note && r.parts.every((p) => !p.detour)));
    say("removing one, and undo"); await tap("Edit route"); await tap("Remove this route"); await until((all) => all.length === 1); await page.locator(".toast button").click(); await until((all) => all.length === 2); await tap("Done");
    if (width > 700) { say("keeping the map around it"); await tap("Keep a part of the map on this device"); await page.waitForFunction(([w, s, e, n]) => { const f = globalThis.mapNow.getSource("boxes").serialize().data.features[0]?.geometry.coordinates; if (!f) return false; const x = f.map((p) => p[0]), y = f.map((p) => p[1]); return Math.min(...x) <= w && Math.max(...x) >= e && Math.min(...y) <= s && Math.max(...y) >= n && Math.max(...x) - Math.min(...x) < 1.5; }, map.all); await shot("keeping"); }
    assert.deepEqual(errors, []); check(`${engine} ${width}x${height} ${theme}, using routes`, true);
  } catch (e) { check(`${engine} ${width}x${height} ${theme}, using routes: ${step}`, false, `${e.message.split("\n").slice(0, 6).join(" ")} ${errors.join(" ")}`); await page.screenshot({ path: join(shots, `routes-${engine}-${width}-failed.png`) }).catch(() => {}); }
  await context.close(); await server.remove();
}

/** The installed app: a route that was never looked at is there without the server, can be saved, and a new one says what it needs. */
async function offline() {
  const { server, token } = await begin(), d = device(engine, server.url.replace("127.0.0.1", "localhost"), { width: 1180, height: 820 }); let step = "sign in";
  try {
    const { createHash } = await import("node:crypto"), sums = days.map((f) => createHash("sha256").update(f.buffer).digest("hex")); for (const [i, f] of days.entries()) assert.ok((await fetch(`${server.url}/api/files/${sums[i]}`, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: f.buffer })).ok);
    await ask(server, "/api/changes", token, { ops: [{ op: "create", collection: "routes", fields: { placeId: castle, parts: [{ file: sums[0], name: "To the hut" }, { file: sums[1], name: "Over the pass" }] } }], message: "A route" });
    let page = await d.open(`/pair?code=${server.code("pad")}`); await d.click("Sign in"); await page.getByText("Norland").first().waitFor();
    step = "everything is fetched"; await page.evaluate(() => navigator.serviceWorker.ready); await d.settings(); await page.getByText("All 2 on this device, for the map").waitFor(); await page.getByText("All 1 on this device").waitFor();
    step = "closed, opened without the server"; await d.close(); await server.stop(); page = await d.open(`/#/place/${castle}`); await page.getByRole("heading", { level: 1, name: "Harbour Castle" }).waitFor(); await onMap(page, 2, 2, map.all);
    step = "saved, offline"; await d.click("Send or save the route"); const [name, body] = await saved(page, () => d.click("Save file")); assert.equal(name, "Harbour Castle.gpx"); assert.equal(body.match(/<trk>/g).length, 2); await page.locator("dialog").getByRole("button", { name: "Close" }).click();
    step = "adding needs the server"; await page.getByRole("button", { name: "Edit", exact: true }).click(); await page.getByRole("button", { name: "Another route", exact: true }).click(); await page.getByText("It is needed to read route files").waitFor(); assert.ok(await page.getByRole("button", { name: "Choose files" }).isDisabled()); await d.shot(`routes-${engine}-offline`);
    assert.deepEqual(d.errors, []); check(`${engine}, offline`, true);
  } catch (e) { check(`${engine}, offline: ${step}`, false, `${e.message.split("\n").slice(0, 6).join(" ")} ${d.errors.join(" ")}`); await d.page?.screenshot({ path: join(shots, `routes-${engine}-offline-failed.png`) }).catch(() => {}); }
  await d.close().catch(() => {}); await server.remove();
}
const looks = engine === "chromium" ? [[[1180, 820], "light"], [[390, 844], "dark"], [[930, 1240], "contrast"]] : [[[1180, 820], "light"], [[390, 844], "light"]];
try { await Promise.all([...looks.map((x) => use(...x)), offline()]); } finally { await browser.close(); process.exit(); }
