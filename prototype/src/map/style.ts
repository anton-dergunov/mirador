import { layers, namedFlavor } from "@protomaps/basemaps";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { DETAIL, heights } from "./tiles";

const WORLD = new Set(["earth", "landcover", "water", "boundaries", "places"]);
const paths = ["all", ["==", ["get", "kind"], "path"], ["!", ["in", ["get", "kind_detail"], ["literal", ["sidewalk", "crossing"]]]]];
const isLabel = (l: LayerSpecification) => l.type === "symbol";

/** The look from the offline map test, light or dark. The map's own icons for shops and stops are left out: mine matter here. */
export function buildStyle(theme: "light" | "dark" | "contrast", globe: boolean): StyleSpecification {
  const dark = theme === "dark";
  const flavor = namedFlavor(dark ? "dark" : theme === "contrast" ? "white" : "light");
  const world = layers("world", flavor, { lang: "en" })
    .filter((l) => l.type === "background" || ("source-layer" in l && WORLD.has(l["source-layer"]!)))
    .map((l) => ({ ...l, ...(l.type === "background" ? { paint: { "background-color": dark ? "#2b2f36" : "#e4e7e6" } } : {}), id: `world-${l.id}`, ...(l.type === "symbol" ? { maxzoom: 11 } : {}) }) as LayerSpecification);
  const detail = layers("detail", flavor, { lang: "en" }).filter((l) => l.type !== "background" && l.id !== "pois").flatMap((l): LayerSpecification[] => {
    if (l.id !== "roads_other") return [l as LayerSpecification];
    return [l as LayerSpecification, {
      id: "walking", type: "line", source: "detail", "source-layer": "roads", minzoom: 12, filter: paths, layout: { "line-join": "round" },
      paint: {
        "line-color": dark ? "#b98a5e" : ["match", ["get", "kind_detail"], ["steps"], "#b0413e", ["cycleway"], "#3f74b5", "#9a5b2c"],
        "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.5, 14, 1, 16, 1.8, 19, 4], "line-dasharray": [3, 1.5],
        "line-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.4, 14, 0.8],
      },
    } as unknown as LayerSpecification];
  });
  const ground = detail.filter((l) => !isLabel(l)), road = ground.findIndex((l) => l.id.startsWith("roads_tunnels"));
  const line = dark ? "#8d7455" : "#a0774a";
  const hills: LayerSpecification[] = theme === "contrast" ? [] : [
    { id: "shading", type: "hillshade", source: "terrain", minzoom: 8, paint: {
      "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 8, 0.35, 13, 0.5, 16, 0.3],
      "hillshade-shadow-color": dark ? "#000000" : "#5b5348", "hillshade-highlight-color": dark ? "#4a4f57" : "#ffffff", "hillshade-accent-color": dark ? "#15181c" : "#8a8070" } },
    { id: "height-lines", type: "line", source: "contours", "source-layer": "contours", minzoom: 11, layout: { "line-join": "round" },
      paint: { "line-color": line, "line-opacity": 0.5, "line-width": ["match", ["get", "level"], 1, 1.1, 0.5] } },
  ];
  return {
    version: 8, glyphs: "fonts://{fontstack}/{range}", sprite: new URL("map-assets/sprites/light", document.baseURI).href,
    projection: { type: globe ? "globe" : "mercator" },
    sky: { "sky-color": dark ? "#0c1118" : "#a9cbe6", "horizon-color": dark ? "#1a222d" : "#eef4f8", "fog-color": dark ? "#1a222d" : "#eef4f8",
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 0.8, 7, 0] },
    sources: {
      world: { type: "vector", tiles: ["stored://world/{z}/{x}/{y}"], minzoom: 0, maxzoom: 6,
        attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a>' },
      detail: { type: "vector", tiles: ["stored://detail/{z}/{x}/{y}"], minzoom: 7, maxzoom: DETAIL },
      terrain: { type: "raster-dem", tiles: ["stored://terrain/{z}/{x}/{y}"], encoding: "terrarium", tileSize: 512, minzoom: 8, maxzoom: 12,
        attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>' },
      contours: { type: "vector", minzoom: 11, maxzoom: 14, tiles: [heights.contourProtocolUrl({
        thresholds: { 11: [100, 500], 12: [50, 250], 13: [20, 100], 14: [10, 50] }, contourLayer: "contours", elevationKey: "ele", levelKey: "level", overzoom: 1 })] },
    },
    layers: [...world.filter((l) => !isLabel(l)), ...ground.slice(0, road), ...hills, ...ground.slice(road), ...world.filter(isLabel), ...detail.filter(isLabel)],
  };
}
