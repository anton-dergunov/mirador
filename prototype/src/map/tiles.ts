// The map's tiles, read from the area files on the server: the world overview, all detailed areas as one source,
// and all height files as one source. Adapted from experiments/offline-map, which reads the same files offline.
import { addProtocol } from "maplibre-gl";
import contour from "maplibre-contour";
import { PMTiles } from "pmtiles";

type Kind = "world" | "detail" | "terrain";
interface Area { archive: PMTiles; box: [number, number, number, number]; min: number; max: number }
const areas: Record<Kind, Area[]> = { world: [], detail: [], terrain: [] };
export const DETAIL = 14;

const ready = (async () => {
  const list: string[] = await fetch("api/maps").then((r) => r.json()).catch(() => []);
  await Promise.all(list.map(async (name) => {
    const archive = new PMTiles(new URL(`maps/${name}.pmtiles`, document.baseURI).href);
    const h = await archive.getHeader();
    areas[name === "world" ? "world" : name.endsWith("-terrain") ? "terrain" : "detail"].push({ archive, box: [h.minLon, h.minLat, h.maxLon, h.maxLat], min: h.minZoom, max: h.maxZoom });
  }));
})().catch((e) => console.warn("no map files:", e));

const edge = (z: number, y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
async function tile(kind: Kind, z: number, x: number, y: number) {
  await ready;
  const n = 2 ** z, west = (x / n) * 360 - 180, east = ((x + 1) / n) * 360 - 180, north = edge(z, y), south = edge(z, y + 1);
  for (const a of areas[kind]) {
    if (z < a.min || z > a.max || (kind !== "world" && !(a.box[0] < east && a.box[2] > west && a.box[1] < north && a.box[3] > south))) continue;
    const t = await a.archive.getZxy(z, x, y);
    if (t) return t.data;
  }
}

type Pack = { index: Record<string, [number, number]>; data: ArrayBuffer };
const packs = new Map<string, Promise<Pack>>();
async function letters(font: string, range: string): Promise<ArrayBuffer> {
  if (!packs.has(font)) packs.set(font, (async () => {
    const all = await (await fetch(`map-assets/fonts/${font.replaceAll(" ", "-")}.pack`)).arrayBuffer();
    const length = new DataView(all).getUint32(0, true);
    return { index: JSON.parse(new TextDecoder().decode(all.slice(4, 4 + length))), data: all.slice(4 + length) };
  })());
  const { index, data } = await packs.get(font)!; const at = index[range];
  return at ? data.slice(at[0], at[0] + at[1]) : font.includes("Devanagari") ? letters("Noto Sans Regular", range) : new ArrayBuffer(0);
}

const missing = () => Object.assign(new Error("outside the stored areas"), { status: 404 });
export const heights = new contour.DemSource({ url: "terrain/{z}/{x}/{y}", encoding: "terrarium", minzoom: 8, maxzoom: 12, worker: false } as ConstructorParameters<typeof contour.DemSource>[0]);
let done = false;
export function setUpTiles() {
  if (done) return;
  done = true;
  addProtocol("stored", async ({ url }) => {
    const [kind, z, x, y] = url.replace("stored://", "").split("/");
    const data = await tile(kind as Kind, +z, +x, +y);
    if (!data && kind !== "detail") throw missing();       // The map then enlarges what it has.
    return { data: data ?? new ArrayBuffer(0) };
  });
  addProtocol("fonts", async ({ url }) => {
    const [stack, range] = decodeURIComponent(url.replace("fonts://", "")).split("/");
    return { data: await letters(stack.split(",")[0], range) };
  });
  (heights.manager as unknown as { getTile: (url: string) => Promise<unknown> }).getTile = async (url) => {
    const [, z, x, y] = url.split("/"); const data = await tile("terrain", +z, +x, +y);
    if (!data) throw missing();
    return { data: new Blob([data], { type: "image/webp" }), expires: undefined, cacheControl: undefined };
  };
  heights.setupMaplibre({ addProtocol } as Parameters<typeof heights.setupMaplibre>[0]);
}
