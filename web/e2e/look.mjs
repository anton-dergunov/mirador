// Opens every screen on every size of device and puts the pictures on sheets, to be looked at. Fails on page errors, sideways scrolling and small targets.
//   npm run look      BROWSER=webkit      SHOTS=folder
import { join } from "node:path";
import * as playwright from "playwright";
import { SCHEMA_VERSION } from "../src/model.gen.ts";
import { TestServer } from "../test/python.ts";
import { ask, check, deadline, fill, launch, mapService, sample, shots } from "./common.mjs";

const devices = { ipad: [1180, 820], upright: [744, 1133], phone: [390, 844], boox: [930, 1240] }, themes = ["light", "dark", "contrast"];
deadline(100, () => "looking");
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
const questions = Object.fromEntries(reply.records.conflicts.map((q) => [q.kind === "delete" ? "delete" : q.field, q.id]));
check("three questions", Object.keys(questions).sort().join() === "delete,note,parentId", JSON.stringify(reply.results.map((r) => r.status)));

const screens = { home: "#/", country: `#/area/${id("Norland")}`, grouped: `#/area/${id("Capital & Nearby")}`, place: `#/place/${castle}`, programmes: "#/programmes", edit: `#/edit/place/${castle}`, add: "#/add", trips: "#/trips", note: `#/question/${questions.note}`, delete: `#/question/${questions.delete}`, area: `#/question/${questions.parentId}`, settings: "#/settings" };
const engine = process.env.BROWSER ?? "chromium", browser = await playwright[engine].launch(launch(engine)), bad = [], taken = {};
async function look(name, code) {
  const [width, height] = devices[name], context = await browser.newContext({ viewport: { width, height }, hasTouch: true, serviceWorkers: "block" }); await mapService(context); const page = await context.newPage(); let where = "";
  page.setDefaultTimeout(10_000); page.on("pageerror", (e) => bad.push(`${name} ${where}: ${e.message}`));
  const shot = async (theme, screen) => {
    where = screen; await page.waitForTimeout(120);
    bad.push(...(await page.evaluate(() => {
      const r = []; if (document.documentElement.scrollWidth > innerWidth) r.push("wider than the screen");
      for (const s of document.querySelectorAll(".scroll, .welcome")) if (s.scrollWidth > s.clientWidth + 1) r.push(`${s.scrollWidth - s.clientWidth} px too wide`);
      const small = [...document.querySelectorAll("button, select, input")].filter((b) => { const x = b.getBoundingClientRect(); return x.width && (x.height < 30 || x.width < 24) && !b.closest(".path"); });
      if (small.length) r.push(`small target: ${small[0].textContent || small[0].tagName}`); return r;
    })).map((x) => `${name} ${screen}: ${x}`));
    (taken[`${name}-${theme}`] ??= []).push([screen, await page.screenshot()]);
  };
  await page.goto(`${server.url}/pair?code=${code}`); await page.getByRole("button", { name: "Sign in" }).waitFor(); await shot("light", "sign in");
  await page.getByRole("button", { name: "Sign in" }).click(); await page.getByText("Norland").first().waitFor();
  await context.setOffline(true); // what is changed now has to wait
  await page.evaluate((h) => (location.hash = h), `#/edit/place/${castle}`); await page.getByLabel("Description").fill("A small castle above the harbour."); await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: /1 waiting/ }).waitFor(); await page.route("**/api/sync", (r) => r.abort()); await context.setOffline(false);
  for (const theme of themes) {
    await page.evaluate((t) => localStorage.setItem("mirador-prefs", JSON.stringify({ theme: t })), theme); await page.evaluate(() => (location.hash = "#/")); await page.reload();
    for (const [screen, hash] of Object.entries(screens)) { await page.evaluate((h) => (location.hash = h), hash); await page.locator(".scroll").waitFor(); await shot(theme, screen); }
    await page.evaluate(() => (location.hash = "#/")); await page.getByPlaceholder("Search places and notes").fill("castle garden"); await page.locator(".rows.found .row").first().waitFor(); await shot(theme, "search"); await page.getByRole("button", { name: "Clear" }).click();
    await page.getByRole("button", { name: /^Filter/ }).click(); await page.locator("dialog").getByRole("button", { name: "Nature", exact: true }).click(); await shot(theme, "filter"); await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Tiles" }).click(); await page.evaluate((h) => (location.hash = h), screens.country); await shot(theme, "tiles");
    await page.getByRole("button", { name: "Map", exact: true }).click(); await page.evaluate((h) => (location.hash = h), screens.place); await shot(theme, "without the map");
  }
  await context.close();
}
try {
  const codes = Object.keys(devices).map((d) => [d, server.code(d)]);
  await Promise.all(codes.map(([d, code]) => look(d, code)));
  const paper = await browser.newPage({ viewport: { width: 1800, height: 900 } });
  for (const [name, list] of Object.entries(taken)) {
    await paper.setContent(`<body style="margin:8px;background:#888;font:600 14px sans-serif"><div style="display:grid;grid-template-columns:repeat(${name.startsWith("ipad") ? 3 : name.startsWith("phone") ? 6 : 4},1fr);gap:8px">${list.map(([s, png]) => `<div>${s}<img style="width:100%;display:block" src="data:image/png;base64,${png.toString("base64")}"></div>`).join("")}</div>`);
    await paper.screenshot({ path: join(shots, `sheet-${name}.png`), fullPage: true });
  }
  check("every screen fits, without errors", !bad.length, [...new Set(bad)].join("\n     "));
} catch (e) { check("looking stopped", false, `${e.message.split("\n").slice(0, 5).join(" ")} ${[...new Set(bad)].join(" | ")}`); } finally { await browser.close(); await server.remove(); process.exit(); }
