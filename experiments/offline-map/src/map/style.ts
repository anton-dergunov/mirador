import { layers, namedFlavor } from "@protomaps/basemaps";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { heights } from "./tiles";

export interface MapSettings {
  globe: boolean;
  shading: boolean;
  lines: boolean;
  places: boolean;
  routes: boolean;
  /** Use the device's own fonts instead of the ones shipped with the app. */
  deviceFonts: boolean;
  /** Shows what an area cut at a lower zoom level would look like. */
  detail: 13 | 14 | 15;
}
export const defaultSettings: MapSettings = {
  globe: true, shading: true, lines: true, places: true, routes: true, deviceFonts: false, detail: 15,
};

const WORLD_MAXZOOM = 6;
const flavor = { ...namedFlavor("light") };

/** The overview needs only land, water, borders and names. */
const WORLD_LAYERS = new Set(["earth", "landcover", "water", "boundaries", "places"]);

function worldLayers(): LayerSpecification[] {
  return layers("world", flavor, { lang: "en" })
    .filter((layer) => layer.type === "background" || ("source-layer" in layer && WORLD_LAYERS.has(layer["source-layer"]!)))
    .map((layer) => ({
      ...layer,
      id: `world-${layer.id}`,
      // Up close the detailed areas bring their own names; outside them the overview's names stay a bit longer.
      ...(layer.type === "symbol" ? { maxzoom: 11 } : {}),
      ...(layer.id === "places_country" ? { paint: { ...layer.paint, "text-color": "#5d6b6b", "text-halo-color": "#ffffff", "text-halo-width": 1 } } : {}),
    }) as LayerSpecification);
}

/** Paths on their own. Pavements and crossings along streets are left pale, or they would bury a city's streets. */
const isPath = ["all", ["==", ["get", "kind"], "path"], ["!", ["in", ["get", "kind_detail"], ["literal", ["sidewalk", "crossing"]]]]];

/** The stock style draws footpaths in near-white on pale grey. For walking they have to stand out. */
function detailLayers(): LayerSpecification[] {
  return layers("detail", flavor, { lang: "en" })
    .filter((layer) => layer.type !== "background")
    .flatMap((layer): LayerSpecification[] => {
      if (layer.id !== "roads_other" && layer.id !== "roads_bridges_other") return [layer as LayerSpecification];
      const filter = layer.id === "roads_other"
        ? ["all", ["!", ["has", "is_bridge"]], ["!", ["has", "is_tunnel"]], isPath, ["!=", ["get", "kind_detail"], "pier"]]
        : ["all", ["has", "is_bridge"], isPath];
      return [
        layer as LayerSpecification,
        {
          id: `${layer.id}_walking`, type: "line", source: "detail", "source-layer": "roads", minzoom: 12, filter,
          layout: { "line-cap": "butt", "line-join": "round" },
          paint: {
            "line-color": ["match", ["get", "kind_detail"], ["steps"], "#b0413e", ["cycleway"], "#3f74b5", "#9a5b2c"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.5, 14, 1, 16, 1.8, 19, 4],
            "line-dasharray": [3, 1.5],
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0.5, 14, 0.9],
          },
        } as unknown as LayerSpecification,
      ];
    });
}

const hillLayers = (settings: MapSettings): LayerSpecification[] => [
  {
    id: "shading", type: "hillshade", source: "terrain", minzoom: 8,
    layout: { visibility: settings.shading ? "visible" : "none" },
    paint: {
      "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 8, 0.35, 13, 0.5, 16, 0.3],
      "hillshade-shadow-color": "#5b5348", "hillshade-highlight-color": "#ffffff", "hillshade-accent-color": "#8a8070",
    },
  },
  {
    id: "height-lines", type: "line", source: "contours", "source-layer": "contours", minzoom: 11,
    layout: { visibility: settings.lines ? "visible" : "none", "line-join": "round" },
    paint: { "line-color": "#a0774a", "line-opacity": 0.55, "line-width": ["match", ["get", "level"], 1, 1.1, 0.5] },
  },
];

const heightLabels = (settings: MapSettings): LayerSpecification => ({
  id: "height-labels", type: "symbol", source: "contours", "source-layer": "contours", minzoom: 12,
  filter: [">", ["get", "level"], 0],
  layout: {
    visibility: settings.lines ? "visible" : "none", "symbol-placement": "line",
    "text-field": ["concat", ["number-format", ["get", "ele"], {}], " m"], "text-font": ["Noto Sans Regular"], "text-size": 10,
  },
  paint: { "text-color": "#80582c", "text-halo-color": "#ffffff", "text-halo-width": 1.2 },
});

/** Names in the 'pgf:' fields are coded for one special font, so the device's own fonts need the plain names. */
function plainNames<T>(value: T): T {
  if (Array.isArray(value)) return value.map(plainNames) as T;
  return (typeof value === "string" && value.startsWith("pgf:") ? value.slice(4) : value) as T;
}

const deviceFont = (layer: LayerSpecification): LayerSpecification => {
  if (layer.type !== "symbol") return layer;
  const text = JSON.stringify(plainNames(layer.layout)).replaceAll(/Noto Sans (Devanagari Regular v1|Regular|Medium|Italic)/g, "system-ui");
  return { ...layer, layout: JSON.parse(text) };
};

export function buildStyle(settings: MapSettings): StyleSpecification {
  const world = worldLayers();
  const detail = detailLayers();
  const isLabel = (layer: LayerSpecification) => layer.type === "symbol";
  const ground = detail.filter((layer) => !isLabel(layer));
  // Hills go above land and water colours, and below roads and buildings.
  const firstRoad = ground.findIndex((layer) => layer.id.startsWith("roads_tunnels"));
  let all = [
    ...world.filter((layer) => !isLabel(layer)),
    ...ground.slice(0, firstRoad), ...hillLayers(settings), ...ground.slice(firstRoad),
    ...world.filter(isLabel), ...detail.filter(isLabel), heightLabels(settings),
  ];
  if (settings.deviceFonts) all = all.map(deviceFont);
  return {
    version: 8,
    ...(settings.deviceFonts ? {} : { glyphs: "fonts://{fontstack}/{range}" }),
    sprite: new URL("sprites/light", document.baseURI).href,
    projection: { type: settings.globe ? "globe" : "mercator" },
    sky: {
      "sky-color": "#a9cbe6", "horizon-color": "#eef4f8", "fog-color": "#eef4f8",
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 0.8, 7, 0],
    },
    sources: {
      world: {
        type: "vector", tiles: ["stored://world/{z}/{x}/{y}"], minzoom: 0, maxzoom: WORLD_MAXZOOM,
        attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a>',
      },
      detail: { type: "vector", tiles: ["stored://detail/{z}/{x}/{y}"], minzoom: WORLD_MAXZOOM + 1, maxzoom: settings.detail },
      terrain: {
        type: "raster-dem", tiles: ["stored://terrain/{z}/{x}/{y}"], encoding: "terrarium", tileSize: 512, minzoom: 8, maxzoom: 12,
        attribution: '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a>',
      },
      contours: {
        type: "vector", minzoom: 11, maxzoom: 14,
        tiles: [heights.contourProtocolUrl({
          thresholds: { 11: [100, 500], 12: [50, 250], 13: [20, 100], 14: [10, 50] },
          contourLayer: "contours", elevationKey: "ele", levelKey: "level", overzoom: 1,
        })],
      },
    },
    layers: all,
  };
}
