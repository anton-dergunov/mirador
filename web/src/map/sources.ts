// The map's data for MapLibre: the order of `tiles.ts`, filled with this device, the server and the services.
import * as maplibregl from "maplibre-gl";
import { protomapsKey, type Service } from "../core/online-map";
import { onPrefs, prefs } from "../core/prefs";
import { internet, keeper, reliefUrl, store } from "../offline";
import { tileAt } from "../offline/box";
import { fixed } from "../offline/fixed";
import { CONTOURS, FIXED, TILES } from "./address";
import type { FromWorker, ToWorker } from "./heights.worker";
import { protomapsTile } from "./styles/protomaps";
import { missing, Tiles, type Kind } from "./tiles";

const HEIGHTS = "https://tiles.mapterhorn.com/", PLANET = "https://tiles.openfreemap.org/planet", HOUR = 3_600_000;
/** Where OpenFreeMap's present build is: its address changes about every week. */
let planet: { at: number; tiles: string } | undefined;
async function build() {
  if (!planet || Date.now() - planet.at > HOUR) planet = { at: Date.now(), tiles: (JSON.parse(new TextDecoder().decode(await fixed(PLANET, true))) as { tiles: string[] }).tiles[0] };
  return planet.tiles;
}
const urls: Record<Kind, (z: number, x: number, y: number) => Promise<string>> = {
  map: async (z, x, y) => (await build()).replace("{z}", `${z}`).replace("{x}", `${x}`).replace("{y}", `${y}`),
  protomaps: async (z, x, y) => protomapsTile(z, x, y, protomapsKey() ?? ""),
  heights: async (z, x, y) => `${HEIGHTS}${z}/${x}/${y}.webp`,
  relief: async (z, x, y) => reliefUrl(z, x, y),
};
export const tiles = new Tiles({
  device: async (kind, z, x, y) => (kind === "relief" ? (await store.fixed(reliefUrl(z, x, y)))?.data : kind === "protomaps" ? undefined : keeper.tile(kind, z, x, y)),
  server: async (kind, z, x, y) => (kind === "map" || kind === "heights" ? keeper.fromServer(kind, z, x, y) : undefined),
  seen: store, url: (kind, z, x, y) => urls[kind](z, x, y), get: (url, signal) => fetch(url, { signal, credentials: "omit" }), internet,
});
keeper.onFiles = () => tiles.anew();
addEventListener("online", () => tiles.wake());
let only = prefs().storedOnly; onPrefs(() => { const before = only; only = prefs().storedOnly; if (before && !only) tiles.wake(); });

/** Whether this device has the map of a spot in detail: a downloaded area, or tiles that were seen, at most two levels coarser. */
export async function hasHere(service: Service, at: [number, number], zoom: number): Promise<boolean> {
  const kind: Kind = service === "openfreemap" ? "map" : "protomaps", z = Math.min(Math.max(0, Math.floor(zoom)), kind === "map" ? 14 : 15);
  if (kind === "map" && (z <= 6 ? keeper.overview() : keeper.detail(at))) return true;
  for (let up = z; up >= Math.max(0, z - 2); up--) if (await store.tile(`${kind}/${up}/${tileAt(up, at).join("/")}`)) return true;
  return false;
}

const numbers = (url: string) => url.split("?")[0].split("/").slice(-3).map(Number) as [number, number, number];
/** A copy, because MapLibre hands it on to a worker and it is then gone here. */
const own = (data: ArrayBuffer) => ({ data: data.slice(0) });
maplibregl.addProtocol(TILES.slice(0, -3), async ({ url }, abort) => own(await tiles.get(url.slice(TILES.length).split("/")[0] as Kind, ...numbers(url), abort.signal)));
maplibregl.addProtocol(FIXED.slice(0, -3), async ({ url, type }) => {
  const data = await fixed(url.replace(FIXED, "https://"), internet()); if (!data) throw missing(url);
  return type === "json" ? { data: JSON.parse(new TextDecoder().decode(data)) } : own(data);
});

let worker: Worker | undefined, last = 0; const drawing = new Map<number, (lines?: ArrayBuffer) => void>();
const send = (m: ToWorker, move: Transferable[] = []) => worker!.postMessage(m, move);
function start() {
  worker = new Worker(new URL("./heights.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = ({ data: m }: MessageEvent<FromWorker>) => {
    if ("id" in m) { drawing.get(m.id)?.(m.lines); return; }
    tiles.get("heights", m.z, m.x, m.y).then((d) => { const { data } = own(d); send({ tile: m.want, data }, [data]); }, () => send({ tile: m.want }));
  };
  // Heights that were missing may be there now, and the lines drawn from coarser ones are forgotten.
  tiles.listen({ redraw: (kind) => { if (kind === "heights") send({ forget: true }); } });
}
/** Metres between the lines, and between the thick ones, by zoom. */
const steps: Record<number, number[]> = { 11: [100, 500], 12: [50, 250], 13: [20, 100], 14: [10, 50] };
maplibregl.addProtocol(CONTOURS.slice(0, -3), ({ url }, abort) => {
  if (!worker) start(); const [z, x, y] = numbers(url), id = ++last;
  return new Promise((done, fail) => {
    drawing.set(id, (lines) => { drawing.delete(id); if (lines) done({ data: lines }); else fail(missing("height lines")); });
    abort.signal.addEventListener("abort", () => { drawing.delete(id); send({ stop: id }); fail(abort.signal.reason); });
    send({ draw: { id, z, x, y, levels: steps[Math.min(14, Math.max(11, z))] } });
  });
});
