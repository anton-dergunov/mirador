// OpenFreeMap's own style, in colour (liberty), dark or plain, with my hills and paths for walking added. Its signs for
// shops and stops are left out: my places matter here.
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { Look, OnlineMap } from "../base";
import { hills, pathPaint, sky } from "../hills";
import { FIXED, TILES } from "../address";

const OPENFREEMAP = "https://tiles.openfreemap.org/styles/";
const ofmStyles: Record<Look, string> = { light: "liberty", dark: "dark", contrast: "positron" };
export const styleUrls = Object.values(ofmStyles).map((s) => OPENFREEMAP + s);
const CREDIT = '<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">© OpenMapTiles</a> <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>';
/** The relief from afar: this far it is kept with the world overview. Closer, it hardly shows. */
export const RELIEF = 3;

/** Paths, footways, steps and cycleways (OpenMapTiles' schema), outside tunnels. */
const paths = ["all", ["==", ["get", "class"], "path"], ["!=", ["get", "brunnel"], "tunnel"]];

/** The style's data and icons by our own addresses, so that they are looked for on the device first (`tiles.ts`). */
function ownAddresses(style: StyleSpecification, stored: boolean): StyleSpecification {
  const sources = Object.fromEntries(Object.entries(style.sources).map(([id, s]) => [id, s.type === "vector" ? { type: "vector" as const, tiles: [`${TILES}map/{z}/{x}/{y}`], maxzoom: 14, sparse: true, attribution: CREDIT }
    : s.type === "raster" ? { ...s, tiles: [`${TILES}relief/{z}/{x}/{y}`], ...(stored ? { maxzoom: RELIEF } : {}) } : s]));
  return { ...style, sources, ...(typeof style.sprite === "string" ? { sprite: style.sprite.replace("https://", FIXED) } : {}) };
}

/** Turns the service's style into Mirador's: no glyphs (the device's fonts draw the names), no signs, hills and paths added. */
export function openfreemapStyle(look: Look, service: StyleSpecification, stored = false): StyleSpecification {
  const { glyphs: _, ...style } = ownAddresses(service, stored);
  const own = style.layers.filter((l) => !("source-layer" in l && l["source-layer"] === "poi"));
  const source = Object.keys(style.sources).find((k) => style.sources[k].type === "vector");
  const h = hills(look), road = own.findIndex((l) => "source-layer" in l && l["source-layer"] === "transportation");
  const after = own.findIndex((l) => l.id === "road_path_pedestrian");
  const walking = { id: "walking", type: "line", source, "source-layer": "transportation", minzoom: 12, filter: paths,
    layout: { "line-join": "round" }, paint: pathPaint(look, "subclass") } as LayerSpecification;
  const ground = [...own];
  if (source) ground.splice(after >= 0 ? after + 1 : road >= 0 ? road : ground.length, 0, walking);
  const first = ground.findIndex((l) => "source-layer" in l && l["source-layer"] === "transportation");
  const at = first >= 0 ? first : ground.length, labels = ground.findIndex((l) => l.type === "symbol");
  const layers = [...ground.slice(0, at), ...h.under, ...ground.slice(at)];
  const end = labels >= 0 ? layers.findIndex((l) => l.type === "symbol") : layers.length;
  return {
    ...style, projection: { type: "globe" }, ...(sky(look) ? { sky: sky(look) as StyleSpecification["sky"] } : {}),
    sources: { ...style.sources, ...h.sources },
    // Height labels go below the names of towns and roads.
    layers: [...layers.slice(0, end), ...h.labels, ...layers.slice(end)],
  };
}

export const openfreemap: OnlineMap = {
  source: "openmaptiles",
  async load(ask, look, _key, stored) {
    const style = await ask.fixed(OPENFREEMAP + ofmStyles[look]);
    return style && openfreemapStyle(look, JSON.parse(new TextDecoder().decode(style)) as StyleSpecification, stored);
  },
};
