import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as playwright from "playwright";

/** The same app with another version, for the test of an update. */
export const next = join(import.meta.dirname, "../node_modules/.e2e-next");
export const shots = process.env.SHOTS ?? join(tmpdir(), "mirador-shots");
mkdirSync(shots, { recursive: true });
const began = performance.now();
export function check(name, ok, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${((performance.now() - began) / 1000).toFixed(1).padStart(5)} s  ${name}${detail === "" ? "" : `: ${detail}`}`);
  if (!ok) process.exitCode = 1;
}
/** Nothing may hang: after `seconds` the run ends as failed, and the servers and folders go with it. */
export function deadline(seconds, where) {
  setTimeout(() => { check(`took longer than ${seconds} s, at: ${where()}`, false); process.exit(1); }, seconds * 1000).unref();
  for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(1));
}
/** Drawing the map needs the graphics chip; without it Chromium computes every picture slowly. */
export const launch = (browser) => (browser === "chromium" ? { args: ["--use-angle=metal", "--enable-gpu"] } : {});
/** What the search on the internet knows in the tests: invented places in the sample's countries, and one in a country that isn't there. */
const thing = (name, kind, lon, lat, more = {}) => { const [osm_key, osm_value] = kind.split(":"); return { type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { osm_type: "N", osm_id: Math.round(lon * 1e4 + lat * 1e6), osm_key, osm_value, name, countrycode: "NO", country: "Norland", ...more } }; };
export const findable = [thing("Reed Castle", "tourism:attraction", 5.21, 60.13, { city: "Harbour Town", street: "Quay Road", housenumber: "3" }), thing("Reed Castle Cafe", "amenity:cafe", 5.2125, 60.1312, { city: "Harbour Town" }), thing("Castle Falls", "natural:waterfall", 7.6, 61.21, { state: "Lower Lakes" }),
  thing("Harbour Castle", "historic:castle", 5.2002, 60.1001, { city: "Harbour Town" }), thing("Quay Theatre", "amenity:theatre", 5.18, 60.11, { city: "Harbour Town" }), thing("Glass Palace", "historic:palace", 2.3, 48.8, { countrycode: "FR", country: "Westmark", city: "Glass City" })];
/** All words have to be there, as the real one nearly does; and what is around a spot, the nearest first. */
function findPlaces(url) {
  const q = url.searchParams.get("q")?.toLowerCase().split(/[\s,]+/).filter(Boolean), far = ({ geometry: { coordinates: [x, y] } }) => Math.hypot((x - url.searchParams.get("lon")) * 55, (y - url.searchParams.get("lat")) * 111);
  return { type: "FeatureCollection", features: q ? findable.filter((f) => { const all = Object.values(f.properties).join(" ").toLowerCase(); return q.every((w) => all.includes(w)); }) : findable.filter((f) => far(f) <= url.searchParams.get("radius")).sort((a, b) => far(a) - far(b)).slice(0, url.searchParams.get("limit")) };
}
/** One square over the whole tile, in the vector tile format, as tests/invented_map.py makes them. */
function vectorTile(layer, z) {
  const varint = (n) => { const out = []; while (n > 127) { out.push((n & 127) | 128); n >>>= 7; } return [...out, n]; }, field = (k, v) => (typeof v === "number" ? [...varint(k << 3), ...varint(v)] : [...varint((k << 3) | 2), ...varint(v.length), ...v]), zigzag = (n) => (n >= 0 ? n * 2 : -n * 2 - 1), text = (s) => [...Buffer.from(s)];
  const square = [9, 0, 0, 26, ...[4096, 0, 0, 4096, -4096, 0].map(zigzag), 15].flatMap(varint), feature = [...field(2, [0, 0]), ...field(3, 3), ...field(4, square)];
  return Buffer.from(field(3, [...field(15, 2), ...field(1, text(layer)), ...field(2, feature), ...field(3, text("z")), ...field(4, field(5, z)), ...field(5, 4096)]));
}
/** The map services, played by the test: OpenFreeMap gives a sea and nothing else, Protomaps empty tiles, Mapterhorn no heights.
 *  Photon finds `findable`; `asked.searches` lists what it was asked, and with "photon" in `asked.down` it refuses. Tests never ask the real ones. `asked` lists what OpenFreeMap was asked; a service named in `asked.down` doesn't answer,
 *  and with "protomaps tiles" in it only its tiles fail. With `tiles` OpenFreeMap has land everywhere, in the source layer
 *  "landcover" with the zoom of its tile as `z`, and Mapterhorn a hill. Details of a place are looked up in `asked.details`,
 *  which finds nothing unless a test puts something there; `asked.lookups` lists the questions. A pasted link's page
 *  says what `asked.page` holds, and `asked.read` lists the links. */
export async function mapService(context, asked = [], tiles = false) {
  const style = { version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf", sources: {}, layers: [{ id: "sea", type: "background", paint: { "background-color": "#b9ccd3" } }] };
  const cors = { "Access-Control-Allow-Origin": "*" }; asked.down = new Set(); asked.searches = []; asked.lookups = []; asked.read = []; asked.page = { title: "", places: [], why: null }; asked.details = { found: [], failed: [], closed: null };
  await context.route("**/api/lookup", (r) => { if (r.request().method() !== "POST") return r.fallback(); asked.lookups.push(r.request().postDataJSON()); return asked.down.has("lookup") ? r.abort() : r.fulfill({ json: asked.details }); });
  await context.route("**/api/lookup/link", (r) => { asked.read.push(r.request().postDataJSON().url); return asked.down.has("lookup") ? r.abort() : r.fulfill({ json: asked.page }); });
  await context.route("https://photon.komoot.io/**", (r) => { const url = new URL(r.request().url()); asked.searches.push(url); return asked.down.has("photon") ? r.fulfill({ status: 503, headers: cors }) : r.fulfill({ json: findPlaces(url), headers: cors }); });
  if (tiles) Object.assign(style, { sprite: "https://tiles.openfreemap.org/sprites/x/ofm", sources: { ne2_shaded: { type: "raster", tiles: ["https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png"], maxzoom: 6, tileSize: 256 }, openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } }, layers: [...style.layers,
    { id: "relief", type: "raster", source: "ne2_shaded", maxzoom: 7 }, { id: "lake", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": "#9fc3d1" } }, { id: "meadow", type: "fill", source: "openmaptiles", "source-layer": "landcover", paint: { "fill-color": "#cfe0b0" } }] });
  const picture = readFileSync(join(import.meta.dirname, "../public/icon-192.png"));
  await context.route("https://tiles.openfreemap.org/**", (r) => {
    const url = r.request().url(); asked.push(url); if (asked.down.has("internet")) return r.abort("internetdisconnected"); if (asked.down.has("openfreemap")) return r.fulfill({ status: 503, headers: cors });
    if (url.endsWith("/planet")) return r.fulfill({ json: { tilejson: "3.0.0", tiles: ["https://tiles.openfreemap.org/planet/now/{z}/{x}/{y}.pbf"] }, headers: cors });
    if (url.endsWith(".pbf")) return r.fulfill({ body: vectorTile("landcover", +url.split("/").at(-3)), contentType: "application/x-protobuf", headers: cors });
    return url.endsWith(".png") ? r.fulfill({ body: picture, contentType: "image/png", headers: cors }) : r.fulfill({ json: url.includes("/sprites/") ? {} : style, headers: cors });
  });
  await context.route("https://api.protomaps.com/**", (r) => asked.down.has("internet") ? r.abort("internetdisconnected") : asked.down.has("protomaps") ? r.fulfill({ status: 503, headers: cors })
    : r.request().url().includes(".json") ? r.fulfill({ json: { tilejson: "3.0.0", tiles: ["https://api.protomaps.com/tiles/v4/{z}/{x}/{y}.mvt"], maxzoom: 15 }, headers: cors })
    : asked.down.has("protomaps tiles") ? r.fulfill({ status: 503, headers: cors })
    : r.fulfill({ body: Buffer.alloc(0), contentType: "application/x-protobuf", headers: cors }));
  await context.route("https://tiles.mapterhorn.com/**", (r) => (asked.down.has("internet") ? r.abort("internetdisconnected") : r.fulfill({ status: 404, headers: cors })));
  return asked;
}
export const sample = JSON.parse(readFileSync(join(import.meta.dirname, "../test/sample.json"), "utf8"));
/** A request to the server, as the command line does it. */
export async function ask(server, path, token, body) {
  const r = await fetch(server.url + path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) }), json = await r.json();
  if (!r.ok) throw new Error(`${path}: ${JSON.stringify(json).slice(0, 500)}`);
  return json;
}
/** Puts the invented places on the server. */
export async function fill(server) {
  const { token } = await ask(server, "/api/pair", null, { code: server.code("laptop", "cli") }), order = ["categories", "places", "trips", "tripItems", "visits", "links", "pages"];
  await ask(server, "/api/changes", token, { ops: order.flatMap((c) => sample[c].map(({ id, ...fields }) => ({ op: "create", collection: c, id, fields }))), message: "Invented sample", ownerAsked: true });
  const picture = readFileSync(join(import.meta.dirname, "../public/icon-512.png")), file = createHash("sha256").update(picture).digest("hex"), castle = sample.places.find((p) => p.name === "Harbour Castle").id;
  const r = await fetch(`${server.url}/api/files/${file}`, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: picture }); if (!r.ok) throw new Error(`the picture: ${await r.text()}`);
  await ask(server, "/api/changes", token, { ops: [{ op: "create", collection: "pictures", fields: { placeId: castle, file } }], message: "Its picture" });
  return token;
}

/** One device: a browser profile on disk, so that the app can be closed and opened again. */
export function device(browser, url, viewport, { tiles = false, ...options } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "mirador-e2e-"));
  process.on("exit", () => rmSync(directory, { recursive: true, force: true, maxRetries: 3 }));
  const d = { url, errors: [], context: undefined, page: undefined };
  d.open = async (path = "/") => {
    d.context = await playwright[browser].launchPersistentContext(directory, { viewport, ...launch(browser), ...options });
    const down = d.asked?.down; d.asked = await mapService(d.context, [], tiles); if (down) d.asked.down = down;
    d.context.setDefaultTimeout(10_000);
    const p = (d.page = d.context.pages()[0] ?? (await d.context.newPage()));
    p.on("pageerror", (e) => d.errors.push(e.message));
    // A request that fails without a server is noted by the browser itself; anything else is ours.
    p.on("console", (m) => m.type() === "error" && !/Failed to load resource|Could not connect|due to access control checks|ERR_|network connection was lost/.test(m.text()) && d.errors.push(m.text()));
    await p.goto(url + path);
    return p;
  };
  d.close = () => d.context.close();
  d.click = (name, role = "button") => d.page.getByRole(role, { name, exact: false }).first().click();
  d.settings = () => d.page.getByRole("button", { name: /^Settings and sync/ }).click();
  d.sync = async () => {
    const before = await d.page.evaluate(() => (location.hash = "#/settings"));
    await d.page.getByRole("button", { name: "Sync now" }).waitFor();
    const answered = d.page.waitForResponse((r) => r.url().endsWith("/api/sync"));
    await d.click("Sync now"); await answered; await d.page.waitForTimeout(250);
    return before;
  };
  d.text = () => d.page.locator("body").innerText();
  // For a picture Playwright adds a style to the page, and WebKit reports that our rules refused it.
  d.shot = async (name) => { const known = d.errors.length; await d.page.screenshot({ path: join(shots, `${name}.png`) }); d.errors.splice(known, Infinity, ...d.errors.slice(known).filter((e) => !/Refused to apply a stylesheet/.test(e))); };
  return d;
}
