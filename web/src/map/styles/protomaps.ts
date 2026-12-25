// Protomaps' map in the look of the mockup (prototype/src/map/style.ts), from its hosted tiles. Its own signs for shops and
// stops, and road shields, are left out: my places matter here.
import { layers, namedFlavor } from "@protomaps/basemaps";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { Look, OnlineMap } from "../base";
import { hills, pathPaint, sky } from "../hills";
import { TILES } from "../address";

const PROTOMAPS = "https://api.protomaps.com/tiles/v4";
const LEFT_OUT = new Set(["pois", "roads_shields"]);
/** Paths on their own. Pavements and crossings along streets stay pale, or they would bury a city's streets. */
const paths = ["all", ["==", ["get", "kind"], "path"], ["!", ["in", ["get", "kind_detail"], ["literal", ["sidewalk", "crossing"]]]]];

/** Names in the 'pgf:' fields are coded for one special font; the device's own fonts need the plain names. */
export function plainNames<T>(value: T): T {
  if (Array.isArray(value)) return value.map(plainNames) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plainNames(v)])) as T;
  return (typeof value === "string" && value.startsWith("pgf:") ? value.slice(4) : value) as T;
}

/** One tile's address at the service. The key reaches only this request, and never the style. */
export const protomapsTile = (z: number, x: number, y: number, key: string) => `${PROTOMAPS}/${z}/${x}/${y}.mvt?key=${encodeURIComponent(key)}`;

export function protomapsStyle(look: Look): StyleSpecification {
  const flavor = namedFlavor(look === "dark" ? "dark" : look === "contrast" ? "white" : "light");
  const all = (layers("protomaps", flavor, { lang: "en" }) as LayerSpecification[]).filter((l) => !LEFT_OUT.has(l.id)).map(plainNames)
    .flatMap((l): LayerSpecification[] => l.id !== "roads_other" ? [l] : [l, {
      id: "walking", type: "line", source: "protomaps", "source-layer": "roads", minzoom: 12, filter: ["all", ["!", ["has", "is_tunnel"]], paths],
      layout: { "line-join": "round" }, paint: pathPaint(look, "kind_detail"),
    } as unknown as LayerSpecification]);
  const h = hills(look), isLabel = (l: LayerSpecification) => l.type === "symbol";
  const ground = all.filter((l) => !isLabel(l)), road = ground.findIndex((l) => l.id.startsWith("roads_tunnels"));
  return {
    version: 8, projection: { type: "globe" }, ...(sky(look) ? { sky: sky(look) as StyleSpecification["sky"] } : {}),
    sources: {
      protomaps: { type: "vector", tiles: [`${TILES}protomaps/{z}/{x}/{y}`], maxzoom: 15, sparse: true,
        attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a>' },
      ...h.sources,
    },
    layers: [...ground.slice(0, road), ...h.under, ...ground.slice(road), ...all.filter(isLabel), ...h.labels],
  };
}

export const protomaps: OnlineMap = {
  source: "protomaps",
  // Its style is part of the app; asking for the description of its tiles shows whether the service answers.
  load: async (ask, look, key, stored) => stored || (await ask.answers(`${PROTOMAPS}.json?key=${encodeURIComponent(key!)}`)) ? protomapsStyle(look) : undefined,
};
