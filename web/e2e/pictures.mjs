// Choosing pictures, as a person does it: from what was found, by an address, an own one, none, the rounds, and all of them
// offline. The server finds invented photos in a folder.
//   npm run build && node e2e/pictures.mjs [chromium|webkit]
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as playwright from "playwright";
import { TestServer } from "../test/python.ts";
import { ask, check, deadline, device, fill, launch, mapService, sample, shots } from "./common.mjs";

const engine = process.argv[2] ?? "chromium", id = (name) => sample.places.find((p) => p.name === name).id;
deadline(60, () => "pictures");
const photos = [["a harbour.jpg", 1600, 1200, 3], ["b castle.jpg", 1200, 1600, 7], ["c garden.jpg", 1400, 900, 11], ["d tower.jpg", 640, 480, 13], ["e bridge.jpg", 1600, 1000, 17], ["f mill.jpg", 300, 200, 19]];
async function begin() {
  const server = await new TestServer().start(), token = await fill(server), found = server.env.MIRADOR_PICTURE_SOURCE; server.photos(photos);
  writeFileSync(join(found, "c broken.jpg"), "no picture"); writeFileSync(join(found, "page.html"), '<title>A page</title><meta property="og:image" content="e bridge.jpg">');
  const record = async (collection, find, page) => { for (let i = 0; i < 60; i++) { const { records } = await ask(server, `/api/records?collection=${collection}`, token), r = (records[collection] ?? []).find(find); if (r) return r; await page.waitForTimeout(150); } throw new Error(`the server never had it: ${find}`); };
  return { server, token, found, record };
}
const browser = await playwright[engine].launch(launch(engine));

async function choose([width, height], theme) {
  const { server, token, found, record } = await begin(), context = await browser.newContext({ viewport: { width, height }, hasTouch: true, deviceScaleFactor: 2, serviceWorkers: "block" }), page = await context.newPage(), errors = []; let step = "", n = 0;
  await mapService(context); page.setDefaultTimeout(8000); page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => /Content.Security|Refused to/i.test(m.text()) && !/apply a stylesheet/.test(m.text()) && errors.push(m.text()));
  // WebKit sends no secure cookie to a server without https, which only tests have.
  if (engine === "webkit") await context.route(/\/api\/(pictures\/preview|files)\//, (r) => (r.request().method() === "GET" ? r.continue({ headers: { ...r.request().headers(), authorization: `Bearer ${token}` } }) : r.continue()));
  const say = (s) => (step = s), hash = (h) => page.evaluate((x) => (location.hash = x), h), tap = (name, exact = true) => page.getByRole("button", { name, exact }).first().click(), undo = async () => { await page.locator(".toast button").click(); await page.locator(".toast", { hasText: "Undone" }).waitFor(); };
  const shot = async (name) => { await page.waitForTimeout(250); const wide = await page.evaluate(() => [...document.querySelectorAll(".scroll")].some((s) => s.scrollWidth > s.clientWidth + 1)); assert.ok(!wide, `${name} is too wide`); await page.screenshot({ path: join(shots, `pictures-${engine}-${width}-${theme}-${n++}-${name}.png`) }); };
  const candidates = page.locator(".shots button"), here = (name) => page.locator(".for-whom h2", { hasText: name }).waitFor(), drawn = (s) => page.waitForFunction((x) => { const i = document.querySelector(x); return i?.complete && i.naturalWidth > 0; }, s), ofPlace = (p, more = () => true) => record("pictures", (x) => x.placeId === p && !x.deleted && more(x), page);
  const castle = id("Harbour Castle"), theatre = id("Quay Theatre"), norland = id("Norland");
  try {
    say("sign in"); await page.addInitScript((t) => { if (!localStorage.getItem("mirador-prefs")) localStorage.setItem("mirador-prefs", JSON.stringify({ theme: t })); }, theme);
    await page.goto(`${server.url.replace("127.0.0.1", "localhost")}/pair?code=${server.code("pad")}`); await tap("Sign in"); await page.getByText("Norland").first().waitFor();
    say("a place gets one of those found"); await hash(`#/place/${theatre}`); await page.getByRole("heading", { level: 1, name: "Quay Theatre" }).waitFor(); await tap("Edit"); await tap("Picture"); await candidates.nth(2).waitFor(); assert.equal(await page.getByLabel("Look for").inputValue(), "Quay Theatre, Norland"); await drawn(".shots img"); await shot("the chooser");
    say("more"); const before = await candidates.count(); await tap("More"); await page.waitForFunction((x) => document.querySelectorAll(".shots button").length > x, before); await page.getByText("pictures.test, small").waitFor();
    say("one that can't be had says so"); await tap("Paste an address"); await page.getByLabel("Address of a picture or a page").fill("https://pictures.test/nothing.jpg"); await tap("Use it"); await page.getByText("doesn't hand it out").waitFor();
    await candidates.first().click(); await page.locator(".field").waitFor({ state: "detached" }); await drawn("img.hero"); const first = await ofPlace(theatre); assert.deepEqual([first.credit, first.source], ["Somebody", "https://pictures.test/a%20harbour.jpg#page"]); await tap("Done"); await shot("on its page");
    const sizes = await page.evaluate(() => { const i = document.querySelector("img.hero"), r = i.getBoundingClientRect(); return { natural: [i.naturalWidth, i.naturalHeight], shown: r.width / r.height, height: r.height }; }); assert.deepEqual(sizes.natural, [800, 600]); assert.ok(Math.abs(sizes.shown - 4 / 3) < 0.02, JSON.stringify(sizes));
    say("large"); await tap("Show the picture large"); await page.locator("dialog.full img").waitFor(); await shot("large"); await tap("Close"); await page.locator("dialog.full").waitFor({ state: "detached" });
    say("another one, and undo"); await tap("Edit"); await tap("Edit picture"); await tap("Paste an address"); await page.getByLabel("Address of a picture or a page").fill("https://pictures.test/page.html"); await tap("Use it"); await page.locator(".field").waitFor({ state: "detached" }); const second = await ofPlace(theatre, (x) => x.id !== first.id); assert.equal(second.source, "https://pictures.test/page.html"); await undo(); await ofPlace(theatre, (x) => x.id === first.id);
    say("none"); await tap("Edit picture"); await tap("No picture"); await record("places", (p) => p.id === theatre && p.noPicture, page); await page.locator("img.hero").waitFor({ state: "detached" }); await undo(); await drawn("img.hero"); await tap("Done");

    say("the round starts with the country"); await tap("Settings and sync", false); await page.getByRole("button", { name: /^Choose for \d+ places without one/ }).click(); await here("Norland"); assert.equal(await page.getByLabel("Look for").inputValue(), "Norland landscape"); await candidates.nth(2).waitFor(); await drawn(".shots img"); await shot("the round");
    await candidates.nth(1).click(); await here("Osterland"); await ofPlace(norland); await tap("Skip"); await here("The Tin Museum");
    say("what can't be had comes back"); await page.route("**/api/pictures/take", (r) => r.fulfill({ status: 422, json: { message: "a.test doesn't hand it out (403)" } }), { times: 1 }); await candidates.first().waitFor(); await candidates.first().click(); await here("Lavender fields"); await page.locator(".toast", { hasText: "The Tin Museum: a.test" }).waitFor(); await tap("Skip"); await here("The Tin Museum"); await page.locator(".problem", { hasText: "Choose another one" }).waitFor();
    say("none in a round, and the next one"); await tap("No picture"); await here("Hill Farm"); await record("places", (p) => p.id === id("The Tin Museum") && p.noPicture, page);
    say("a country shows it on its page and its tile"); await hash("#/"); await tap("Tiles"); await drawn(".tile .pic img"); assert.equal(await page.locator(".tile .on-pic").count(), 1); await shot("tiles"); await tap("Tiles"); assert.equal(await page.locator(".country .pic img").count(), 0); await hash(`#/area/${norland}`); await drawn("img.hero"); await shot("a country");
    say("the way from an area"); await tap("Edit"); await page.getByRole("button", { name: /places here without a picture/ }).click(); await page.getByRole("heading", { name: "Pictures in Norland" }).waitFor(); await tap("Back"); await page.getByRole("heading", { level: 1, name: "Norland" }).waitFor();

    say("the small ones"); const { createHash } = await import("node:crypto"), small = readFileSync(join(found, "f mill.jpg")), file = createHash("sha256").update(small).digest("hex"); assert.ok((await fetch(`${server.url}/api/files/${file}`, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: small })).ok);
    await ask(server, "/api/changes", token, { ops: ["Old Mill", "Upper Falls"].map((p) => ({ op: "create", collection: "pictures", fields: { placeId: id(p), file } })), message: "Small pictures" }); server.photos([["a mill large.jpg", 1500, 1000, 19]]);
    await tap("Settings and sync", false); await tap("Sync now"); await page.getByRole("button", { name: "Look for larger ones (2)" }).click(); await here("Old Mill"); await page.locator(".shots li", { hasText: "Same photo" }).waitFor(); assert.match(await candidates.first().getAttribute("aria-label"), /a mill large/); await drawn(".picking figure img"); await drawn(".shots img"); await shot("a larger one");
    await candidates.first().click(); await here("Upper Falls"); await ofPlace(id("Old Mill"), (x) => x.file !== file); await tap("Keep it"); await page.getByText("No small pictures are left.").waitFor(); await record("pictures", (x) => x.placeId === id("Upper Falls") && x.keepSmall, page);
    say("settings"); await tap("Back"); await page.getByRole("heading", { name: "Pictures", exact: true }).scrollIntoViewIfNeeded(); await shot("settings");
    say("nothing can be looked for without the server"); await hash(`#/place/${castle}`); await page.getByRole("heading", { level: 1, name: "Harbour Castle" }).waitFor(); await context.setOffline(true); await tap("Edit"); await tap("Edit picture"); await page.getByText("Your own picture works").waitFor(); await shot("offline"); await context.setOffline(false);
    assert.deepEqual(errors, []); check(`${engine} ${width}x${height} ${theme}, choosing`, true);
  } catch (e) { check(`${engine} ${width}x${height} ${theme}, choosing: ${step}`, false, `${e.message.split("\n").slice(0, 6).join(" ")} ${errors.join(" ")}`); await page.screenshot({ path: join(shots, `pictures-${engine}-${width}-failed.png`) }).catch(() => {}); }
  await context.close(); await server.remove();
}

/** The installed app: every picture is on the device, also one that was never looked at, and one's own is added without internet. */
async function offline() {
  const { server, found, record } = await begin(), d = device(engine, server.url.replace("127.0.0.1", "localhost"), { width: 1180, height: 820 }), castle = id("Harbour Castle"), theatre = id("Quay Theatre"); let step = "sign in";
  try {
    let page = await d.open(`/pair?code=${server.code("pad")}`); await d.click("Sign in"); await page.getByText("Norland").first().waitFor(); const drawn = () => page.waitForFunction(() => { const i = document.querySelector("img.hero"); return i?.complete && i.naturalWidth > 0; });
    step = "everything is fetched"; await page.evaluate(() => navigator.serviceWorker.ready); await d.settings(); await page.getByText("All 1 on this device").waitFor();
    step = "closed, opened without the server"; await d.close(); await server.stop(); page = await d.open(`/#/place/${castle}`); await page.getByRole("heading", { level: 1, name: "Harbour Castle" }).waitFor(); await drawn();
    step = "an own picture, offline"; await page.evaluate((h) => (location.hash = h), `#/place/${theatre}`); await page.getByRole("heading", { level: 1, name: "Quay Theatre" }).waitFor(); await page.getByRole("button", { name: "Edit", exact: true }).click(); await page.getByRole("button", { name: "Picture", exact: true }).click(); await page.getByLabel("My own picture").setInputFiles(join(found, "e bridge.jpg")); await page.locator(".field").waitFor({ state: "detached" }); await drawn(); await d.settings(); await page.getByText("One waits to be sent").waitFor();
    step = "it is still there after closing"; await d.close(); page = await d.open(`/#/place/${theatre}`); await page.getByRole("heading", { level: 1, name: "Quay Theatre" }).waitFor(); await drawn();
    step = "and arrives, as it was"; await server.start(); await d.sync(); const { file } = await record("pictures", (x) => x.placeId === theatre && !x.deleted, page); await page.getByText("All 2 on this device").waitFor(); await page.waitForFunction(() => !/to be sent/.test(document.body.innerText)); const { token } = await ask(server, "/api/pair", null, { code: server.code("other", "cli") });
    const got = Buffer.from(await (await fetch(`${server.url}/api/files/${file}`, { headers: { Authorization: `Bearer ${token}` } })).arrayBuffer()); assert.ok(got.equals(readFileSync(join(found, "e bridge.jpg"))));
    assert.deepEqual(d.errors, []); check(`${engine}, offline`, true);
  } catch (e) { check(`${engine}, offline: ${step}`, false, `${e.message.split("\n").slice(0, 6).join(" ")} ${d.errors.join(" ")}`); await d.page?.screenshot({ path: join(shots, `pictures-${engine}-offline-failed.png`) }).catch(() => {}); }
  await d.close().catch(() => {}); await server.remove();
}
const looks = engine === "chromium" ? [[[1180, 820], "light"], [[390, 844], "dark"], [[930, 1240], "contrast"]] : [[[1180, 820], "light"], [[390, 844], "light"]];
try { await Promise.all([...looks.map((x) => choose(...x)), offline()]); } finally { await browser.close(); process.exit(); }
