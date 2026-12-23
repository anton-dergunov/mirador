// Opens every screen in every direction and saves a picture of each. Fails on page errors, sideways scrolling and broken pictures.
//   node e2e/look.mjs [direction,...] [device,...] [theme,...] [screen,...]     BROWSER=webkit   SAMPLE=1   OUT=folder
import { mkdirSync } from "node:fs"; import * as pw from "playwright";
const pick = (i, all) => (process.argv[i] && process.argv[i] !== "-" ? process.argv[i].split(",") : all);
const devices = { ipad: { viewport: { width: 1376, height: 1032 } }, iphone: { viewport: { width: 390, height: 844 } }, android: { viewport: { width: 412, height: 915 } } };
const base = process.env.URL ?? "http://127.0.0.1:8792", out = process.env.OUT ?? "../private/mockups/looks", sample = process.env.SAMPLE ? "&sample" : ""; mkdirSync(out, { recursive: true });
const data = await (await fetch(`${base}/${sample ? "sample" : "private"}/data.json`)).json();
const id = (list, test) => data[list].find(test)?.id, kids = (p) => data.places.filter((x) => x.parentId === p.id).length;
const cats = Object.fromEntries(data.categories.map((c) => [c.id, c])), group = (p) => cats[p.categoryIds?.[0]]?.builtIn;
const long = data.places.filter((p) => group(p)).sort((a, b) => kids(b) - kids(a))[0], country = data.places.find((p) => p.id === long.parentId), noted = data.conflicts[0].placeId;
const flat = data.places.find((p) => group(p) === "city" && kids(p) === 7) ?? data.places.find((p) => p.name === "Lower Lakes"), trips = data.trips.map((t) => t.id), walk = data.routes[0]?.placeId, bare = data.places.find((p) => p.parentId === long.id && p.summary && !data.pictures.some((x) => x.placeId === p.id))?.id;
const screens = { home: "#/", country: `#/area/${country.id}`, long: `#/area/${long.id}`, flat: `#/area/${flat.id}`, place: `#/area/${long.id}/place/${noted}`, bare: `#/area/${long.id}/place/${bare}`, walk: walk && `#/place/${walk}`, map: `#/area/${long.id}?map`, trip: `#/trip/${trips[0]}`, trip2: trips[2] && `#/trip/${trips[2]}`, trips: "#/trips", inbox: "#/inbox", conflict: `#/conflict/place/${noted}` };
const jobs = pick(2, ["outline", "pictures", "map"]).flatMap((d) => pick(3, Object.keys(devices)).flatMap((v) => pick(4, ["light"]).map((t) => [d, v, t]))), bad = [];
const browser = await pw[process.env.BROWSER ?? "chromium"].launch(process.env.BROWSER ? {} : { args: ["--use-angle=metal", "--enable-gpu"] });
async function run([d, v, t]) {
  const context = await browser.newContext({ ...devices[v], deviceScaleFactor: 1, hasTouch: true }), page = await context.newPage(); let at = "";
  page.on("pageerror", (e) => bad.push(`${d} ${v} ${at}: ${e.message}`)); page.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !/GL Driver|GPU stall|swiftshader|WebGL/i.test(m.text())) bad.push(`${d} ${v} ${at}: ${m.text().slice(0, 200)}`); });
  for (const name of pick(5, Object.keys(screens))) {
    if (!screens[name]) continue; at = name;
    await page.goto("about:blank"); await page.goto(`${base}/?d=${d}&theme=${t}&bar=0&ratings=${process.env.RATINGS ?? "real"}${sample}${screens[name]}`); await page.waitForSelector("h1, .search", { timeout: 15000 });
    if (await page.locator(".map").count()) await page.waitForFunction(() => globalThis.mapNow?.loaded(), undefined, { timeout: 15000 }).catch(() => bad.push(`${d} ${v} ${name}: the map didn't finish`));
    await page.waitForTimeout(350);
    const wrong = await page.evaluate(() => { const r = []; if (document.documentElement.scrollWidth > innerWidth) r.push("the page is wider than the screen"); for (const s of document.querySelectorAll(".scroll")) if (s.scrollWidth > s.clientWidth + 1) r.push(`a list is ${s.scrollWidth - s.clientWidth} px too wide`); for (const i of document.images) if (i.complete && !i.naturalWidth) r.push(`no picture ${i.src.split("/").pop()}`);
      const small = [...document.querySelectorAll("button, a.btn, select")].filter((b) => { const x = b.getBoundingClientRect(); return x.width && x.height && (x.height < 30 || x.width < 24) && !b.closest(".maplibregl-map, .path"); }); if (small.length) r.push(`${small.length} small targets, such as ${small[0].className || small[0].textContent}`); return r; });
    bad.push(...wrong.map((x) => `${d} ${v} ${name}: ${x}`));
    await page.screenshot({ path: `${out}/${d}-${v}-${t}-${name}.png` });
  }
  await context.close();
}
let next = 0; await Promise.all(Array.from({ length: 3 }, async () => { while (next < jobs.length) await run(jobs[next++]).catch((e) => bad.push(e.message.slice(0, 300))); }));
await browser.close(); console.log(bad.length ? [...new Set(bad)].join("\n") : "nothing wrong"); process.exitCode = bad.length ? 1 : 0;
