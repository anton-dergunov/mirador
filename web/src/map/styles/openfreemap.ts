// OpenFreeMap's own style, in colour (liberty), dark or plain, with my hills and paths for walking added. Its signs for
// shops and stops are left out: my places matter here.
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { Look, OnlineMap } from "../base";
import { hills, pathPaint, sky } from "../hills";

const OPENFREEMAP = "https://tiles.openfreemap.org/styles/";
const ofmStyles: Record<Look, string> = { light: "liberty", dark: "dark", contrast: "positron" };

/** Paths, footways, steps and cycleways (OpenMapTiles' schema), outside tunnels. */
const paths = ["all", ["==", ["get", "class"], "path"], ["!=", ["get", "brunnel"], "tunnel"]];

/** Turns the service's style into Mirador's: no glyphs (the device's fonts draw the names), no signs, hills and paths added. */
export function openfreemapStyle(look: Look, service: StyleSpecification): StyleSpecification {
  const { glyphs: _, ...style } = service;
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
  async load(get, look) {
    const r = await get(OPENFREEMAP + ofmStyles[look]);
    return r.ok ? openfreemapStyle(look, (await r.json()) as StyleSpecification) : undefined;
  },
};
