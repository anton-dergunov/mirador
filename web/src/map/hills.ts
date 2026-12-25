// Hills for either online map: shading and height lines from Mapterhorn's height tiles, the same look as the offline map
// test (D11). Height lines are worked out on the device, in a worker (`heights.worker.ts`), from the same tiles.
import type { LayerSpecification, SourceSpecification } from "maplibre-gl";
import { CONTOURS, TILES } from "./address";
import type { Look } from "./base";

const CREDIT = '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>';

export interface Hills { sources: Record<string, SourceSpecification>; under: LayerSpecification[]; labels: LayerSpecification[] }

/** Nothing on E-ink: shading turns into grey noise there. */
export function hills(look: Look): Hills {
  if (look === "contrast") return { sources: {}, under: [], labels: [] };
  const dark = look === "dark", line = dark ? "#8d7455" : "#a0774a";
  return {
    sources: {
      heights: { type: "raster-dem", tiles: [`${TILES}heights/{z}/{x}/{y}`], encoding: "terrarium", tileSize: 512, maxzoom: 12, attribution: CREDIT },
      contours: { type: "vector", minzoom: 11, maxzoom: 14, tiles: [`${CONTOURS}{z}/{x}/{y}`] },
    },
    under: [
      { id: "shading", type: "hillshade", source: "heights", minzoom: 6, paint: {
        "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 6, 0.3, 8, 0.35, 13, 0.5, 16, 0.3],
        "hillshade-shadow-color": dark ? "#000000" : "#5b5348", "hillshade-highlight-color": dark ? "#33373d" : "#ffffff", "hillshade-accent-color": dark ? "#15181c" : "#8a8070" } },
      { id: "height-lines", type: "line", source: "contours", "source-layer": "contours", minzoom: 11, layout: { "line-join": "round" },
        paint: { "line-color": line, "line-opacity": 0.5, "line-width": ["match", ["get", "level"], 1, 1.1, 0.5] } },
    ],
    labels: [{ id: "height-labels", type: "symbol", source: "contours", "source-layer": "contours", minzoom: 12, filter: [">", ["get", "level"], 0],
      layout: { "symbol-placement": "line", "text-field": ["concat", ["number-format", ["get", "ele"], {}], " m"], "text-font": ["Noto Sans Regular"], "text-size": 10 },
      paint: { "text-color": dark ? "#c9a77f" : "#80582c", "text-halo-color": dark ? "#14171b" : "#ffffff", "text-halo-width": 1.2 } }],
  };
}

/** The colours of paths for walking: steps, cycleways, and the rest. Pale pavements would bury a city's streets. */
export const pathPaint = (look: Look, field: "kind_detail" | "subclass") => ({
  "line-color": look === "dark" ? "#b98a5e" : look === "contrast" ? "#000000" : ["match", ["get", field], ["steps"], "#b0413e", ["cycleway"], "#3f74b5", "#9a5b2c"], "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.5, 14, 1, 16, 1.8, 19, 4], "line-dasharray": [3, 1.5],
  "line-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 14, look === "contrast" ? 1 : 0.8],
});

/** The sky around the globe. */
export const sky = (look: Look) => look === "contrast" ? undefined : {
  "sky-color": look === "dark" ? "#0c1118" : "#a9cbe6", "horizon-color": look === "dark" ? "#1a222d" : "#eef4f8", "fog-color": look === "dark" ? "#1a222d" : "#eef4f8",
  "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 0.8, 7, 0],
};
