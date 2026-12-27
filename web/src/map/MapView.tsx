// The map with my places. Markers carry the category's icon; a tick means visited; the size follows the rating.
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, LineString, MultiLineString, Point } from "geojson";
import { Download } from "lucide-react";
import { useEffect, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { landOf, viewOf } from "../core/land";
import { distance, type Library } from "../core/library";
import { standIn, type Service } from "../core/online-map";
import type { Drawn, RoutePoint } from "../core/route";
import { tellPosition } from "../core/position";
import type { Place } from "../model.gen";
import type { Journey } from "../ui/trip-view";
import { CategoryIcon, groupColour } from "../ui/icons";
import { pointed } from "../ui/pointed";
import { borders, loadBorders, nothing, spotlight, tinted } from "./borders";
import { base, chooseBase, chooseStored, other, plainGround, sourceOf, type Chosen, type Look } from "./base";
import { internet, keeper } from "../offline";
import { withCorner, type Box } from "../offline/box";
import { hasHere, tiles } from "./sources";
import type { Kind } from "./tiles";

maplibregl.setWorkerUrl(workerUrl);

/** Something drawn as a plain disc with a number: a country, or a trip. */
export interface Spot { id: string; name: string; at: [number, number]; n: number }
/** West, south, east and north. */
export type Bounds = [number, number, number, number];
/** What a field or a new place shows on the map: numbered results, and a pin that can be dragged. */
export interface Pins {
  results: { id: string; name: string; at: [number, number] }[]; at?: [number, number];
  /** A field is open: my own places don't open then, and a tapped result goes to the field. */
  choose?: (id: string) => void;
  /** The pin is what the map should look at, and not all the results. */
  close?: boolean;
  /** Every tap moves the pin, and without a place of its own it starts in the middle. */
  placing?: boolean;
}
/** The route of the open place: its lines, and the one that was chosen, if any. `box` is what the map shows of it. */
export interface Shown { key: string; lines: Drawn[]; only?: number; named: { name: string; at: [number, number] }[]; box: Bounds }
/** The route of another place, as a thin line: `id` is the place, and `from` the zoom at which it is large enough to see. */
export interface Trail { id: string; segments: RoutePoint[][]; from: number }
interface Props {
  lib: Library; places: Place[]; spots?: Spot[]; selected?: string; names?: boolean; look: Look;
  /** The online map chosen in Settings, and Protomaps' key. North stays up unless `northUp` is off (R75). */
  service: Service; mapKey?: string; northUp: boolean;
  /** Only the maps on this device (R76). */
  storedOnly?: boolean;
  /** The open area: without places to show, its border is shown whole, and its border is highlighted (D77, D78). */
  area?: Place;
  /** The first page: my countries, by code, and whether they are in colour. */
  tint?: boolean; countries?: string[];
  /** My position, when a page is about it (near me). */
  me?: [number, number];
  pins?: Pins; route?: Shown; trails: Trail[];
  /** The stops of the open trip, and its places that are not in the open one. */
  journey?: Journey; faint?: Place[];
  /** A box is being chosen to keep on this device: its corners can be dragged. `kept` are the boxes that are there. */
  box?: Box; kept?: Box[]; onBox?: (b: Box) => void;
  /** The button for that was pressed. */
  onKeep?: (inView: Bounds) => void;
  /** The pin was dragged, or an empty spot was pressed long or clicked with the right button. */
  onPin?: (at: [number, number]) => void;
  /** An empty spot was tapped. */
  onMiss?: () => void;
  /** The map moves to show all the places again when this changes. */
  frame: string;
  /** The map's part of the screen. When it changes, the places are shown again, unless the map was moved by hand. */
  size?: string;
  onSelect?: (id: string) => void;
  /** What is in view after the map was moved by hand; undefined when it shows the page's places again by itself. */
  onMoved?: (b: Bounds | undefined) => void;
}
/** After this many failed tiles, or when none came at all, and this long without a good one, the other service steps in. */
const MISSES = 4, PATIENCE = 10_000;
/** Which sources show a kind of data. */
const shows = (k: Kind) => k === "heights" ? ["heights", "contours"] : k === "relief" ? ["ne2_shaded"] : [sourceOf(k === "map" ? "openfreemap" : "protomaps")];
const kindOf = (s: Service): Kind => (s === "openfreemap" ? "map" : "protomaps");
const PAD = { top: 40, right: 40, bottom: 40, left: 40 }, FONT = ["IBM Plex Sans", "Noto Sans Medium"];
/** The room around the places of a list: this part of the map on each side, and never less than `PAD`. */
const AROUND = 0.15;
const roomy = (m: maplibregl.Map) => { const { clientWidth: w, clientHeight: h } = m.getContainer(), x = Math.max(PAD.left, w * AROUND), y = Math.max(PAD.top, h * AROUND); return { top: y, bottom: y, left: x, right: x }; };
/** The highlight's layers, how strong each is, and how long it takes to appear. Without a strength a look doesn't have the layer. */
const VEIL = { light: 0.5, dark: 0.5, contrast: 0 }, LIFT = { light: 0, dark: 0.11, contrast: 0 }, GLOW = { light: 0.24, dark: 0.26, contrast: 1 }, LINE = { light: 0.7, dark: 0.7, contrast: 1 }, APPEARS = 900;
/** A country's border is coarse and is drawn from afar: closer, it would no longer lie on the map's own. A small country is seen
 *  whole only from near, so it keeps its light longer, and the smallest have no line, which would be plainly wrong. */
const fading = (strength: number, from: number): maplibregl.ExpressionSpecification => ["interpolate", ["linear"], ["zoom"], from, strength, from + 2, 0];
const OWN = 14, FAR = 8, SMALLEST = 9.5, wholeAt = ([w, s, e, n]: number[]) => Math.log2(360 / Math.max(e - w, (n - s) / Math.cos((((s + n) / 2) * Math.PI) / 180)));

/** The line of a route: nothing else on the maps has this colour, neither roads, water nor paths. */
const ROUTE = { light: "#a31d8c", dark: "#f07fd8", contrast: "#000000" };

/** One marker as an image: a disc in the group's colour, the category's icon, and a tick when visited. A proposed one is hollow, with a dashed ring. */
async function drawMarker(id: string, lib: Library, theme: Look): Promise<ImageData | undefined> {
  const [, category, visited, chosen, proposed] = id.split("|"), hollow = chosen || proposed; const c = lib.categories.get(category);
  const paper = theme === "dark" ? "#14171b" : "#ffffff";
  const colour = theme === "contrast" ? "#000000" : groupColour(c?.group, theme === "dark");
  const icon = renderToStaticMarkup(<CategoryIcon category={c} size={30} color={hollow ? colour : paper} strokeWidth={2.2} />).replace("<svg", '<svg x="17" y="17"');
  const tick = visited ? `<circle cx="51" cy="14" r="11" fill="${paper}"/><circle cx="51" cy="14" r="9" fill="${theme === "contrast" ? "#000" : "#2f8a4f"}"/><path d="M46.8 14.4l3 3 5.6-6" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="26" fill="${hollow ? paper : colour}" stroke="${hollow ? colour : paper}" stroke-width="${chosen ? 6 : 4}"${proposed ? ' stroke-dasharray="9 6"' : ""}/>${icon}${tick}</svg>`;
  const img = new Image(64, 64); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 }); const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, 64, 64);
  return ctx.getImageData(0, 0, 64, 64);
}
/** The button that starts keeping a part of the map, among the map's own. */
const keepButton = (press: () => void): maplibregl.IControl => {
  const group = document.createElement("div"), button = document.createElement("button"), name = "Keep a part of the map on this device"; group.className = "maplibregl-ctrl maplibregl-ctrl-group keep-map";
  Object.assign(button, { type: "button", title: name, innerHTML: renderToStaticMarkup(<Download size={20} />) }); button.setAttribute("aria-label", name); button.addEventListener("click", press); group.append(button);
  return { onAdd: () => group, onRemove: () => group.remove() };
};
const blank = () => ({ width: 1, height: 1, data: new Uint8Array(4) });

/** Where the map was when it left the screen, for Settings and back: the same page then finds it as it was. */
let left: { page: string; center: maplibregl.LngLat; zoom: number; bearing: number; pitch: number; byHand: boolean } | undefined;
const pageOf = ({ frame, selected }: Props) => `${frame}|${selected}`;

export default function MapView(props: Props) {
  const { lib, places, spots, selected, names, look: theme, area, tint, countries, frame, size, service, mapKey, northUp, storedOnly, me, pins, box: chosenBox, kept, route, trails, journey, faint } = props, touched = pointed.use();
  const box = useRef<HTMLDivElement>(null), map = useRef<maplibregl.Map>(undefined), latest = useRef(props), byHand = useRef(false), stays = useRef<string>(undefined);
  /** The service under the pins now, if any; and the compass, there only while the map may turn. */
  const used = useRef<Service>(undefined), compass = useRef<maplibregl.NavigationControl>(undefined), refetch = useRef<() => Promise<void>>(undefined);
  latest.current = props;
  const still = theme === "contrast";

  const points = (): FeatureCollection<Point> => ({
    type: "FeatureCollection",
    features: latest.current.places.flatMap((p) => {
      const { lib } = latest.current, at = lib.at(p); if (!at) return [];
      const r = lib.rating(p), on = p.id === latest.current.selected;
      return [{ type: "Feature", geometry: { type: "Point", coordinates: at }, properties: {
        id: p.id, name: p.name, image: `m|${p.categoryIds?.[0] ?? ""}|${lib.visited(p) ? 1 : ""}|${on ? 1 : ""}|${p.state === "proposed" ? 1 : ""}`,
        size: on ? 0.7 : r === 5 ? 0.6 : r === 3 ? 0.46 : r && r < 3 ? 0.4 : 0.52, rank: on ? -9 : -(r ?? 4) } }];
    }),
  });
  const mine = (): FeatureCollection<Point> => ({ type: "FeatureCollection", features: latest.current.me ? [{ type: "Feature", geometry: { type: "Point", coordinates: latest.current.me }, properties: {} }] : [] });
  const results = (): FeatureCollection<Point> => ({ type: "FeatureCollection", features: (latest.current.pins?.results ?? []).map(({ id, name, at }, i) => ({ type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { id, name, n: i + 1 } })) });
  const lands = (): FeatureCollection<Point> => ({ type: "FeatureCollection", features: (latest.current.spots ?? []).map(({ id, name, at, n }) => (
    { type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { id, name, n: n || "", r: 13 + Math.min(11, Math.sqrt(n) * 1.2) } })) });

  /** The lines of the route: `on` is what was chosen, or everything while nothing is; the rest stays faint. */
  const ways = (): FeatureCollection<MultiLineString> => { const r = latest.current.route; return { type: "FeatureCollection", features: (r?.lines ?? []).map((l) => ({ type: "Feature", geometry: { type: "MultiLineString", coordinates: l.segments.map((s) => s.map(([x, y]) => [x, y])) }, properties: { on: r!.only === undefined || r!.only === l.index ? 1 : 0, aside: l.detour ? 1 : 0 } })) }; };
  /** Where each stage starts, with its number if there are several, where the last one ends, and the named points. */
  const stops = (): FeatureCollection<Point> => {
    const r = latest.current.route, main = (r?.lines ?? []).filter((l) => !l.detour), shown = r?.only === undefined ? main : r.lines.filter((l) => l.index === r.only), last = shown.at(-1)?.segments.at(-1)?.at(-1), several = main.length > 1;
    const spot = ([x, y]: RoutePoint | [number, number], kind: string, name = "") => ({ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [x, y] }, properties: { kind, name } });
    return { type: "FeatureCollection", features: !r ? [] : [...r.named.map((n) => spot(n.at, "named", n.name)), ...(last ? [spot(last, "end")] : []), ...shown.map((l) => spot(l.segments[0][0], "start", several && !l.detour ? String(main.indexOf(l) + 1) : ""))] };
  };

  const travels = (): FeatureCollection<LineString> => ({ type: "FeatureCollection", features: (latest.current.journey?.legs ?? []).map(({ line, far }) => ({ type: "Feature", geometry: { type: "LineString", coordinates: line }, properties: { far: far ? 1 : 0 } })) });
  /** The number of the open stop would only lie on its places. */
  const halts = (): FeatureCollection<Point> => ({ type: "FeatureCollection", features: (latest.current.journey?.halts ?? []).filter((h) => !h.on || !latest.current.places.some((p) => latest.current.lib.at(p))).map(({ id, name, at, n, on }) => ({ type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { id, name, n, on: on || latest.current.journey!.whole ? 1 : 0 } })) });
  const aside = (): FeatureCollection<Point> => ({ type: "FeatureCollection", features: (latest.current.faint ?? []).flatMap((p) => { const at = latest.current.lib.at(p); return at ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: at }, properties: { id: p.id } }] : []; }) });
  /** While all stops are to be seen, the places between them come only from near. */
  const from = () => (latest.current.journey?.whole ? 8 : 0);
  const others = (): FeatureCollection<MultiLineString> => ({ type: "FeatureCollection", features: latest.current.trails.map(({ id, segments, from }) => ({ type: "Feature", geometry: { type: "MultiLineString", coordinates: segments.map((s) => s.map(([x, y]) => [x, y])) }, properties: { id, from } })) });
  const spot = useRef(touched); spot.current = touched;
  /** The spot that is touched on the route's profile. */
  const dot = (): FeatureCollection<Point> => ({ type: "FeatureCollection", features: spot.current ? [{ type: "Feature", geometry: { type: "Point", coordinates: spot.current.at }, properties: {} }] : [] });

  const boxes = (): FeatureCollection<LineString> => ({ type: "FeatureCollection", features: (latest.current.box ? [...(latest.current.kept ?? []).map((b) => [b, 0] as const), [latest.current.box, 1] as const] : []).map(([[w, s, e, n], now]) => ({ type: "Feature", geometry: { type: "LineString", coordinates: [[w, s], [e, s], [e, n], [w, n], [w, s]] }, properties: { now } })) });

  /** My places on top of the ground, or of the service's map. */
  const over = (under: maplibregl.StyleSpecification): maplibregl.StyleSpecification => {
    const s = { ...under, sources: { ...under.sources }, layers: [...under.layers] }, dark = theme === "dark";
    const ink = dark ? "#f0f2f5" : "#22272e", halo = dark ? "#14171b" : "#ffffff", main = still ? "#000000" : dark ? "#8fb7c9" : "#2c5a6e";
    const label = { "text-font": FONT, "text-size": 12.5, "text-anchor": "top" as const, "text-offset": [0, 1.35] as [number, number], "text-max-width": 9 };
    Object.assign(s.sources, {
      me: { type: "geojson", data: mine() },
      results: { type: "geojson", data: results() },
      lands: { type: "geojson", data: lands() },
      boxes: { type: "geojson", data: boxes() }, ways: { type: "geojson", data: ways(), tolerance: 0.2 }, stops: { type: "geojson", data: stops() }, trails: { type: "geojson", data: others(), tolerance: 0.5 }, travels: { type: "geojson", data: travels() }, halts: { type: "geojson", data: halts() }, aside: { type: "geojson", data: aside() }, dot: { type: "geojson", data: dot() },
      veil: { type: "geojson", data: nothing, tolerance: 1 }, edge: { type: "geojson", data: nothing, tolerance: 1 }, mine: { type: "geojson", data: nothing }, "mine-edge": { type: "geojson", data: nothing },
      places: { type: "geojson", data: points(), cluster: true, clusterRadius: 34, clusterMaxZoom: 13 },
    });
    // The highlight lies on the ground and below its names, so that they can still be read.
    const names = s.layers.findIndex((l) => l.type === "symbol"), round = { "line-join": "round", "line-cap": "round" } as const;
    s.layers.splice(names < 0 ? s.layers.length : names, 0,
      { id: "mine", type: "fill", source: "mine", paint: { "fill-color": main, "fill-antialias": false, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 5, still ? 0.12 : 0.28, 8, 0] } },
      { id: "mine-edge", type: "line", source: "mine-edge", layout: round, paint: { "line-color": main, "line-width": still ? 1.6 : 1.1, "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, still ? 1 : 0.75, 8, 0] } },
      { id: "lift", type: "fill", source: "veil", filter: ["==", ["get", "land"], 1], paint: { "fill-color": main, "fill-antialias": false, "fill-opacity": 0 } },
      { id: "veil", type: "fill", source: "veil", filter: ["==", ["get", "land"], 0], paint: { "fill-color": dark ? "#0c0e11" : "#f4efe4", "fill-antialias": false, "fill-opacity": 0 } },
      { id: "edge-glow", type: "line", source: "edge", layout: round, paint: still ? { "line-color": halo, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 3, 8, 6], "line-opacity": 0 } : { "line-color": main, "line-width": ["interpolate", ["linear"], ["zoom"], 2, 3, 5, 6, 8, 16], "line-blur": ["interpolate", ["linear"], ["zoom"], 2, 2, 5, 5, 8, 14], "line-opacity": 0 } },
      { id: "edge", type: "line", source: "edge", layout: round, paint: { "line-color": main, "line-width": ["interpolate", ["linear"], ["zoom"], 2, still ? 1.1 : 0.8, 5, still ? 1.4 : 1.1, 8, still ? 2.1 : 1.8], "line-opacity": 0 } });
    const way = ROUTE[theme], thick = (more: number): maplibregl.ExpressionSpecification => ["interpolate", ["linear"], ["zoom"], 6, 2.2 + more, 11, 3.4 + more, 16, 5.5 + more], strength = (faint: number): maplibregl.ExpressionSpecification => ["case", ["==", ["get", "on"], 1], 1, faint], plainWay: maplibregl.FilterSpecification = ["==", ["get", "aside"], 0], asideWay: maplibregl.FilterSpecification = ["==", ["get", "aside"], 1];
    const seen: maplibregl.FilterSpecification = [">=", ["zoom"], ["get", "from"]], thin = (more: number): maplibregl.ExpressionSpecification => ["interpolate", ["linear"], ["zoom"], 6, 1.2 + more, 11, 2 + more, 16, 3.2 + more];
    s.layers.push(
      { id: "trail-edge", type: "line", source: "trails", filter: seen, layout: round, paint: { "line-color": halo, "line-width": thin(2), "line-opacity": 0.7 } },
      { id: "trail", type: "line", source: "trails", filter: seen, layout: round, paint: { "line-color": way, "line-width": thin(0), "line-opacity": still ? 1 : 0.8 } },
      { id: "way-edge", type: "line", source: "ways", layout: { ...round, "line-sort-key": ["get", "on"] }, paint: { "line-color": halo, "line-width": thick(still ? 4 : 3), "line-opacity": strength(0.4) } },
      { id: "way-aside", type: "line", source: "ways", filter: asideWay, layout: { "line-join": "round" }, paint: { "line-color": way, "line-width": thick(-0.6), "line-dasharray": [1.6, 1.1], "line-opacity": strength(0.4) } },
      { id: "way", type: "line", source: "ways", filter: plainWay, layout: { ...round, "line-sort-key": ["get", "on"] }, paint: { "line-color": way, "line-width": thick(0), "line-opacity": strength(still ? 0.45 : 0.35) } },
      { id: "stop", type: "circle", source: "stops", minzoom: 0, filter: ["!=", ["get", "kind"], "named"], paint: { "circle-color": ["case", ["==", ["get", "kind"], "end"], halo, way], "circle-radius": ["case", ["!=", ["get", "name"], ""], 9, 5.5], "circle-stroke-width": 2, "circle-stroke-color": ["case", ["==", ["get", "kind"], "end"], way, halo] } },
      { id: "stop-n", type: "symbol", source: "stops", filter: ["==", ["get", "kind"], "start"], layout: { "text-field": ["get", "name"], "text-font": FONT, "text-size": 12, "text-allow-overlap": true }, paint: { "text-color": halo } },
      { id: "named", type: "circle", source: "stops", minzoom: 9, filter: ["==", ["get", "kind"], "named"], paint: { "circle-color": halo, "circle-radius": 3.5, "circle-stroke-width": 2, "circle-stroke-color": way } },
      { id: "named-name", type: "symbol", source: "stops", minzoom: 9, filter: ["==", ["get", "kind"], "named"], layout: { ...label, "text-field": ["get", "name"], "text-offset": [0, 0.6] }, paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.6 } },
      { id: "box", type: "line", source: "boxes", paint: { "line-color": main, "line-width": ["case", ["==", ["get", "now"], 1], 3, 1.5], "line-opacity": ["case", ["==", ["get", "now"], 1], 1, 0.7] } },
      { id: "travel-edge", type: "line", source: "travels", layout: round, paint: { "line-color": halo, "line-width": 5, "line-opacity": 0.7 } },
      { id: "travel", type: "line", source: "travels", filter: ["==", ["get", "far"], 0], layout: round, paint: { "line-color": main, "line-width": 2.4 } },
      { id: "travel-far", type: "line", source: "travels", filter: ["==", ["get", "far"], 1], layout: { "line-join": "round" }, paint: { "line-color": main, "line-width": 2.2, "line-dasharray": [2, 1.6] } },
      { id: "aside", type: "circle", source: "aside", paint: { "circle-color": main, "circle-radius": 5, "circle-opacity": still ? 0 : 0.4, "circle-stroke-width": 1.5, "circle-stroke-color": still ? main : halo } },
      { id: "land", type: "circle", source: "lands", layout: { "circle-sort-key": ["get", "r"] }, paint: { "circle-color": main, "circle-radius": ["get", "r"], "circle-stroke-width": 2, "circle-stroke-color": halo } },
      { id: "land-n", type: "symbol", source: "lands", layout: { "text-field": ["to-string", ["get", "n"]], "text-font": FONT, "text-size": 13, "text-allow-overlap": true }, paint: { "text-color": halo } },
      { id: "land-name", type: "symbol", source: "lands", layout: { ...label, "text-field": ["get", "name"], "text-offset": [0, 1.7], "symbol-sort-key": ["-", 0, ["get", "r"]] }, paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.6 } },
      { id: "halt", type: "circle", source: "halts", paint: { "circle-color": ["case", ["==", ["get", "on"], 1], main, halo], "circle-radius": 14, "circle-stroke-width": 2.5, "circle-stroke-color": ["case", ["==", ["get", "on"], 1], halo, main] } },
      { id: "halt-n", type: "symbol", source: "halts", layout: { "text-field": ["to-string", ["get", "n"]], "text-font": FONT, "text-size": 14, "text-allow-overlap": true }, paint: { "text-color": ["case", ["==", ["get", "on"], 1], halo, main] } },
      { id: "halt-name", type: "symbol", source: "halts", layout: { ...label, "text-field": ["get", "name"], "symbol-sort-key": ["get", "n"] }, paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.6 } },
      { id: "many", type: "circle", source: "places", minzoom: from(), filter: ["has", "point_count"], paint: { "circle-color": halo, "circle-radius": ["step", ["get", "point_count"], 15, 10, 18, 40, 22], "circle-stroke-width": 2.5, "circle-stroke-color": main } },
      { id: "many-n", type: "symbol", source: "places", minzoom: from(), filter: ["has", "point_count"], layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": FONT, "text-size": 14, "text-allow-overlap": true }, paint: { "text-color": main } },
      { id: "one", type: "symbol", source: "places", minzoom: from(), filter: ["!", ["has", "point_count"]], layout: { "icon-image": ["get", "image"], "icon-size": ["get", "size"], "icon-allow-overlap": true, "symbol-sort-key": ["get", "rank"] } },
      { id: "one-name", type: "symbol", source: "places", minzoom: Math.max(from(), latest.current.names ? 0 : 12), filter: ["!", ["has", "point_count"]], layout: { ...label, "text-field": ["get", "name"], "symbol-sort-key": ["get", "rank"] }, paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.6 } },
      { id: "result", type: "circle", source: "results", layout: { "circle-sort-key": ["-", 0, ["get", "n"]] }, paint: { "circle-color": main, "circle-radius": 13, "circle-stroke-width": 2, "circle-stroke-color": halo } },
      { id: "result-n", type: "symbol", source: "results", layout: { "text-field": ["to-string", ["get", "n"]], "text-font": FONT, "text-size": 14, "text-allow-overlap": true, "symbol-sort-key": ["-", 0, ["get", "n"]] }, paint: { "text-color": halo } },
      { id: "result-name", type: "symbol", source: "results", layout: { ...label, "text-field": ["get", "name"], "symbol-sort-key": ["get", "n"] }, paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.6 } },
      { id: "dot", type: "circle", source: "dot", paint: { "circle-color": way, "circle-radius": 8, "circle-stroke-width": 3, "circle-stroke-color": halo } },
      { id: "me", type: "circle", source: "me", paint: { "circle-color": still ? "#000000" : "#1c7ed6", "circle-radius": 7, "circle-stroke-width": 3, "circle-stroke-color": halo } },
    );
    return s;
  };

  const pin = useRef<maplibregl.Marker>(undefined), round = ({ lng, lat }: maplibregl.LngLat): [number, number] => { const w = new maplibregl.LngLat(lng, lat).wrap(); return [+w.lng.toFixed(6), +w.lat.toFixed(6)]; };
  /** The pin is an element over the map, so that it can be dragged and moved with the arrow keys, and stays when the map under it changes. */
  const drawPin = () => {
    const m = map.current, at = latest.current.pins?.at; if (!m) return;
    if (!at) { pin.current?.remove(); pin.current = undefined; return; }
    if (!pin.current) {
      const made = (pin.current = new maplibregl.Marker({ draggable: true, scale: 1.25, color: still ? "#000000" : theme === "dark" ? "#8fb7c9" : "#2c5a6e" }).setLngLat(at).addTo(m)); made.getElement().classList.add("the-pin"); made.getElement().setAttribute("aria-label", "The pin. Drag it, or move it with the arrow keys.");
      made.on("dragend", () => { byHand.current = true; latest.current.onPin?.(round(made.getLngLat())); });
    } else pin.current.setLngLat(at);
  };

  /** The four corners of a box that is being chosen: elements over the map, like the pin. */
  const corners = useRef<maplibregl.Marker[]>([]);
  const drawBox = () => {
    const m = map.current, now = latest.current.box; if (!m) return; (m.getSource("boxes") as maplibregl.GeoJSONSource | undefined)?.setData(boxes());
    if (!now) { corners.current.forEach((c) => c.remove()); corners.current = []; return; }
    const at = (side: 0 | 2, end: 1 | 3, b = latest.current.box!): [number, number] => [b[side], b[end]], all = [[0, 3], [2, 3], [2, 1], [0, 1]] as const;
    if (!corners.current.length) corners.current = all.map(([side, end]) => {
      const element = document.createElement("div"); element.className = "corner"; element.setAttribute("aria-label", `The ${end === 3 ? "north" : "south"}-${side ? "east" : "west"} corner. Drag it, or move it with the arrow keys.`);
      const made = new maplibregl.Marker({ element, draggable: true }).setLngLat(at(side, end)).addTo(m), moved = () => withCorner(latest.current.box!, side, end, round(made.getLngLat()));
      made.on("drag", () => { byHand.current = true; latest.current = { ...latest.current, box: moved() }; drawBox(); });
      made.on("dragend", () => latest.current.onBox?.(latest.current.box!)); return made;
    });
    all.forEach(([side, end], i) => corners.current[i].setLngLat(at(side, end)));
  };

  /** Highlights the open area, or tints my countries. A new highlight appears slowly, while the map moves there. */
  const lit = useRef<string>(undefined), waits = useRef(false);
  const highlight = () => {
    const m = map.current; if (!m?.getSource("veil")) return; const { lib, area, countries, tint, pins, box } = latest.current, set = (id: string, data: GeoJSON.GeoJSON) => (m.getSource(id) as maplibregl.GeoJSONSource).setData(data);
    const land = pins || box ? undefined : landOf(lib, area), codes = tint ? (countries ?? []) : [], now = !land ? codes.join() : "code" in land ? `land ${land.code}` : `area ${land.place.id} ${land.place.revision}`;
    if (lit.current === now) return; lit.current = now;
    const mine = tinted(codes); set("mine", mine.land); set("mine-edge", mine.edge);
    const light = spotlight(land), size = land && "code" in land ? wholeAt(borders()?.frames[land.code] ?? [0, 0, 1, 1]) : 0, from = land && "place" in land ? OWN : Math.max(FAR, size + 1), strengths = [["veil", "fill-opacity", VEIL[theme]], ["lift", "fill-opacity", LIFT[theme]], ["edge-glow", "line-opacity", still && size > SMALLEST ? 0 : GLOW[theme]], ["edge", "line-opacity", size > SMALLEST ? 0 : LINE[theme]]] as const;
    const put = (on: boolean, duration: number) => { for (const [id, property, strength] of strengths) { m.setPaintProperty(id, `${property}-transition`, { duration, delay: 0 }); m.setPaintProperty(id, property, on ? fading(strength, from) : 0); } };
    put(false, 0); set("veil", light?.veil ?? nothing); set("edge", light?.edge ?? nothing);
    if (light) { if (still) put(true, 0); else requestAnimationFrame(() => { if (map.current === m && lit.current === now && m.getLayer("veil")) put(true, APPEARS); }); }
  };

  const show = (moving: boolean) => {
    const m = map.current; if (!m) return; if (byHand.current) latest.current.onMoved?.(undefined); byHand.current = false;
    const { selected, places, spots: discs, lib } = latest.current;
    const chosen = selected ? lib.places.get(selected) : undefined, at = chosen && lib.at(chosen);
    const opts = { duration: moving && !still ? 700 : 0, essential: true };
    const { pins, box: around } = latest.current;
    // The bar below it is up to about 200 pixels high, and the map's buttons are on the right: all four corners have to be in reach.
    if (around) return void m.fitBounds(around, { padding: { ...PAD, right: 84, bottom: Math.min(230, m.getContainer().clientHeight / 2) }, ...opts });
    if (pins?.at && (pins.placing || pins.close || !pins.results.length)) return void m.easeTo({ center: pins.at, zoom: Math.max(m.getZoom(), 14), padding: PAD, ...opts });
    // The same name exists on every continent: what is near the best match counts, and not the whole globe.
    if (pins?.results.length) return void m.fitBounds(pins.results.filter((r) => distance(r.at, pins.results[0].at) < 1500).reduce((x, r) => x.extend(r.at), new maplibregl.LngLatBounds(pins.results[0].at, pins.results[0].at)), { padding: PAD, maxZoom: 15, ...opts });
    if (latest.current.route) {
      // The map adds the room that its last move left, so that is taken off again: on a phone a route needs all there is. The buttons are on the right.
      const held = m.getPadding(), room = (side: keyof typeof PAD, n: number) => Math.max(0, n - (held[side] ?? 0));
      return void m.fitBounds(latest.current.route.box, { padding: { top: room("top", 36), bottom: room("bottom", 36), left: room("left", 36), right: room("right", 72) }, maxZoom: 15, ...opts });
    }
    if (at) return void m.easeTo({ center: at, zoom: Math.max(m.getZoom(), chosen && lib.holds(chosen) ? 8 : 12.5), padding: PAD, ...opts });
    // A few countries are shown whole; many, or those around the world, as the globe.
    const frames = borders()?.frames, { countries } = latest.current, whole = (countries ?? []).flatMap((c) => (frames?.[c] ? [frames[c]] : [])), side = (i: number, most: (...n: number[]) => number) => most(...whole.map((b) => b[i])); waits.current = !!countries && !frames;
    if (discs && whole.length && whole.length <= 8 && side(2, Math.max) - side(0, Math.min) < 150) return void m.fitBounds([side(0, Math.min), side(1, Math.min), side(2, Math.max), side(3, Math.max)], { padding: PAD, ...opts });
    if (discs && (whole.length || discs.length > 8 || !discs.length)) return void m.easeTo({ center: [12, 28], zoom: m.getContainer().clientWidth < 600 ? 1.1 : 2, padding: PAD, ...opts });
    const { journey } = latest.current, halt = journey?.halts.find((h) => h.on);
    if (journey?.whole) { const line = [...journey.halts.map((h) => h.at), ...journey.legs.flatMap((l) => l.line)]; return void m.fitBounds(line.reduce((x, s) => x.extend(s), new maplibregl.LngLatBounds(line[0], line[0])), { padding: roomy(m), maxZoom: 11, ...opts }); }
    if (halt && !places.some((p) => lib.at(p))) return void m.easeTo({ center: halt.at, zoom: 10.5, padding: PAD, ...opts });
    let spots = discs ? discs.map((d) => d.at) : places.flatMap((p) => { const a = lib.at(p); return a ? [a] : []; });
    if (latest.current.me && !discs) spots = [latest.current.me, ...spots];
    if (!spots.length) {
      const view = discs ? undefined : viewOf(lib, latest.current.area, places, frames ?? {}); waits.current = !discs && !frames; if (!view) return;
      if ("at" in view) return void m.easeTo({ center: view.at, zoom: 11.5, padding: PAD, ...opts });
      if ("box" in view) return void m.fitBounds(view.box, { padding: PAD, ...opts });
      spots = view.places;
    }
    if (spots.length > 8) {          // One place far from the others shouldn't shrink the map to nothing.
      const mid = (k: 0 | 1) => spots.map((s) => s[k]).sort((a, b) => a - b)[spots.length >> 1]; const c = [mid(0), mid(1)];
      const far = (s: [number, number]) => Math.hypot((s[0] - c[0]) * Math.cos((c[1] * Math.PI) / 180), s[1] - c[1]); const d = spots.map(far).sort((a, b) => a - b);
      spots = spots.filter((s) => far(s) <= d[Math.floor(d.length * 0.92)] + 0.01);
    }
    const b = spots.reduce((x, s) => x.extend(s), new maplibregl.LngLatBounds(spots[0], spots[0]));
    m.fitBounds(b, { padding: discs ? PAD : roomy(m), maxZoom: discs ? 6 : 14, ...opts });
  };

  /** Turning and tilting by touch, mouse and keys only when north needn't stay up; the compass then turns it back. */
  const lock = (m: maplibregl.Map) => {
    const up = latest.current.northUp;
    for (const h of [m.dragRotate, m.touchPitch]) if (up) h.disable(); else h.enable();
    if (up) { m.touchZoomRotate.disableRotation(); m.keyboard.disableRotation(); } else { m.touchZoomRotate.enableRotation(); m.keyboard.enableRotation(); }
    if (up && (m.getBearing() || m.getPitch())) m.easeTo({ bearing: 0, pitch: 0, duration: still ? 0 : 300 });
    if (up && compass.current) { m.removeControl(compass.current); compass.current = undefined; }
    if (!up && !compass.current) m.addControl(compass.current = new maplibregl.NavigationControl({ showZoom: false, visualizePitch: true }), "top-right");
  };

  useEffect(() => {
    let m: maplibregl.Map;
    // A device that can't draw a map still shows the text.
    try { m = map.current = new maplibregl.Map({ container: box.current!, style: over(plainGround(theme)), center: [12, 28], zoom: 1.2, maxZoom: 18, attributionControl: { compact: true }, fadeDuration: still ? 0 : 200 }); } catch (e) { console.warn("map:", e); return; }
    used.current = undefined; compass.current = undefined; lock(m);
    // The pins are there at once. The map comes under them when it arrives, or when the internet is back.
    let asking: string | undefined;
    const put = ({ style, used: now }: Chosen) => { if (map.current !== m || used.current === now) return; used.current = now; answered(); none = true; lit.current = undefined; m.setStyle(over(style), { diff: false }); };
    const fetchBase = async () => {
      const chosen = latest.current.service, online = internet(), want = `${chosen}|${online}`; if (asking === want) return; asking = want;
      try {
        if (online) {
          if (used.current === chosen) return; const got = await chooseBase(theme, chosen, latest.current.mapKey);
          if (got) { if (map.current !== m || (used.current && got.used !== chosen)) return; put(got); standIn(got.used === chosen ? undefined : { chosen, used: got.used, at: new Date().toISOString() }); return; }
        }
        // Without internet the look stays as it is, unless only the other one has something here.
        const { lng, lat } = m.getCenter().wrap(), got = await chooseStored(theme, used.current ?? chosen, (s) => hasHere(s, [lng, lat], m.getZoom()), keeper.overview() ? "openfreemap" : undefined, latest.current.mapKey);
        if (got && asking === want) { standIn(undefined); put(got); }
      } finally { if (asking === want) asking = undefined; }
    };
    // A service that stops answering while in use: the other one steps in, quietly. The chosen one is tried again later.
    // All tiles in view can fail in the first second, and no other asks after them: so a timer looks again (D63).
    let misses = 0, none = true, lastGood = Date.now(), look: ReturnType<typeof setTimeout> | undefined;
    const answered = () => { misses = 0; lastGood = Date.now(); clearTimeout(look); look = undefined; };
    const enough = () => misses >= MISSES || (none && misses > 0);      // A phone may show fewer tiles than MISSES.
    const stepIn = () => {
      look = undefined; const from = used.current; if (!from || map.current !== m || !enough() || !internet()) return;
      const left = PATIENCE - (Date.now() - lastGood); if (left > 0) { look = setTimeout(stepIn, left); return; }
      misses = 0;
      void base(theme, other(from), latest.current.mapKey).then((style) => {
        if (!style || used.current !== from) return; put({ style, used: other(from) });
        const chosen = latest.current.service; standIn(used.current === chosen ? undefined : { chosen, used: used.current!, at: new Date().toISOString() });
      });
    };
    const deaf = tiles.listen({
      good: (kind) => { if (used.current && kind === kindOf(used.current)) { answered(); none = false; } },
      bad: (kind) => { if (!used.current || kind !== kindOf(used.current)) return; misses++; if (enough() && !look) stepIn(); },
      redraw: (kind, list) => { for (const id of shows(kind)) if (m.getSource(id)) m.refreshTiles(id, id === "contours" ? undefined : list); },
    });
    refetch.current = fetchBase; lit.current = undefined; m.on("styledata", highlight);
    // A page that has nothing but a border to show waits for the file.
    void loadBorders().then((file) => { if (!file || map.current !== m) return; lit.current = undefined; highlight(); if (waits.current && !byHand.current) show(true); waits.current = false; });
    void fetchBase(); addEventListener("online", fetchBase); addEventListener("offline", fetchBase); document.addEventListener("visibilitychange", fetchBase);
    m.on("moveend", () => { if (!internet()) void fetchBase(); });
    (globalThis as { mapNow?: maplibregl.Map }).mapNow = m;
    // My position, only after a tap on the button. Its own button shows when it can't be found; the map never shows an error.
    const locate = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 }, trackUserLocation: true, showAccuracyCircle: true, fitBoundsOptions: { maxZoom: 15, duration: still ? 0 : 700 } });
    m.addControl(locate, "top-right");
    m.addControl(keepButton(() => { const b = m.getBounds(); latest.current.onKeep?.([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); }), "top-right");
    locate.on("geolocate", (p) => { byHand.current = true; tellPosition(p.coords); });
    locate.on("error", (e) => console.info("position:", e.message));
    m.setMissingStyleImageResolver(async (id) => {
      const img = id.startsWith("m|") ? await drawMarker(id, latest.current.lib, theme) : blank();
      if (img && map.current === m && !m.hasImage(id)) m.addImage(id, img);
    });
    // Missing tiles are normal: outside the map's data, and over the sea for heights.
    m.on("error", (e) => { const { error } = e, from = (e as { sourceId?: string }).sourceId; if ((error as { status?: number })?.status !== 404 && from !== "heights" && from !== "contours" && !/\b404\b/.test(String(error?.message))) console.warn("map:", error?.message ?? error); });
    const tellView = () => { const b = m.getBounds(); latest.current.onMoved?.([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); };
    m.on("movestart", (e) => { if (e.originalEvent) byHand.current = true; });
    // A wheel's zoom starts without the wheel, and only its end tells that a person moved the map.
    m.on("moveend", (e) => { if (e.originalEvent) byHand.current = true; if (byHand.current) tellView(); });
    // A long press comes as the same event as a right click, on every device. Lifting the finger is then not a tap, neither on
    // the map nor on the button that has appeared under it.
    let pressed = false, finger = false; m.on("mousedown", () => { pressed = false; }); m.on("touchstart", () => { pressed = false; finger = true; }); m.on("touchend", () => { finger = false; }); m.on("touchcancel", () => { finger = false; });
    const lifted = () => { const once = new AbortController(), { signal } = once; addEventListener("touchend", (e) => { if (e.cancelable) e.preventDefault(); once.abort(); }, { capture: true, passive: false, signal }); addEventListener("touchcancel", () => once.abort(), { capture: true, signal }); };
    const under = (e: maplibregl.MapMouseEvent, ...layers: string[]) => m.queryRenderedFeatures([[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]], { layers: layers.filter((l) => m.getLayer(l)) })[0], own = ["one", "many", "halt", "land", "one-name", "halt-name", "land-name"];
    m.on("contextmenu", (e) => { pressed = true; if (finger) lifted(); const { pins, onPin } = latest.current; if (latest.current.box) return; if (pins?.choose || !under(e, ...own)) onPin?.(round(e.lngLat)); });
    m.on("click", (e) => {
      if (pressed) { pressed = false; return; }
      const { pins, onPin, onMiss } = latest.current; if (latest.current.box) return;
      if (pins?.placing) return onPin?.(round(e.lngLat));
      if (pins?.choose) { const id = under(e, "result", "result-name")?.properties.id as string | undefined; if (id) pins.choose(id); return; }
      const hit = under(e, ...own) ?? under(e, "aside") ?? under(e, "trail");      // The pins lie on top of the lines.
      if (!hit) return onMiss?.();
      if (hit.properties.cluster) { byHand.current = true; return void m.easeTo({ center: (hit.geometry as Point).coordinates as [number, number], zoom: m.getZoom() + 2.2, duration: still ? 0 : 500 }); }
      latest.current.onSelect?.(hit.properties.id as string);
    });
    const was = left?.page === pageOf(latest.current) ? left : undefined; left = undefined; stays.current = was?.page;
    if (was) { const { center, zoom, bearing, pitch } = was; m.jumpTo({ center, zoom, ...(latest.current.northUp ? {} : { bearing, pitch }) }); byHand.current = was.byHand; if (was.byHand) tellView(); } else show(false);
    drawPin(); drawBox();
    m.once("load", () => { if (!was && !byHand.current) show(false); });
    // The credit is shown for a while, and then folds into its small button.
    const fold = setTimeout(() => box.current?.querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show"), 6000);
    const size = new ResizeObserver(() => { m.resize(); m.redraw(); }); size.observe(box.current!);      // Drawn at once, or it flickers while the border is dragged.
    return () => { clearTimeout(fold); clearTimeout(look); deaf(); removeEventListener("online", fetchBase); removeEventListener("offline", fetchBase); document.removeEventListener("visibilitychange", fetchBase); size.disconnect();
      // On its way to somewhere it isn't anywhere yet.
      left = m.isMoving() && !byHand.current ? undefined : { page: pageOf(latest.current), center: m.getCenter(), zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch(), byHand: byHand.current }; m.remove(); map.current = undefined; pin.current = undefined; corners.current = []; };
  }, [theme]);

  const update = () => {
    const m = map.current; if (!m?.getSource("places")) return;
    (m.getSource("places") as maplibregl.GeoJSONSource).setData(points()); (m.getSource("lands") as maplibregl.GeoJSONSource).setData(lands()); (m.getSource("me") as maplibregl.GeoJSONSource).setData(mine()); (m.getSource("results") as maplibregl.GeoJSONSource).setData(results()); (m.getSource("boxes") as maplibregl.GeoJSONSource).setData(boxes()); (m.getSource("ways") as maplibregl.GeoJSONSource).setData(ways()); (m.getSource("trails") as maplibregl.GeoJSONSource).setData(others()); (m.getSource("stops") as maplibregl.GeoJSONSource).setData(stops());
    (m.getSource("travels") as maplibregl.GeoJSONSource).setData(travels()); (m.getSource("halts") as maplibregl.GeoJSONSource).setData(halts()); (m.getSource("aside") as maplibregl.GeoJSONSource).setData(aside());
    m.setLayerZoomRange("one-name", Math.max(from(), latest.current.names ? 0 : 12), 24); for (const id of ["many", "many-n", "one"]) m.setLayerZoomRange(id, from(), 24);
  };
  useEffect(() => { const m = map.current; if (!m) return; if (m.getSource("places")) update(); else m.once("styledata", update); }, [lib, places, spots, selected, names, me, pins?.results, route, trails, journey, faint]);
  useEffect(() => {
    const m = map.current; (m?.getSource("dot") as maplibregl.GeoJSONSource | undefined)?.setData(dot());
    if (!m || !touched?.follow || m.isMoving()) return; const { x, y } = m.project(touched.at), { clientWidth: w, clientHeight: h } = m.getContainer();
    if (x < 12 || y < 12 || x > w - 12 || y > h - 12) m.easeTo({ center: touched.at, duration: still ? 0 : 300, essential: true });
  }, [touched]);
  useEffect(highlight, [lib, area, countries, tint, !pins, !chosenBox]);
  useEffect(drawPin, [pins?.at?.[0], pins?.at?.[1]]);
  useEffect(drawBox, [chosenBox?.join(), kept]);
  useEffect(() => { if (map.current) lock(map.current); }, [northUp]);
  // Another service chosen, or the key arrived: the chosen one is asked again.
  useEffect(() => { if (refetch.current && used.current !== service) { used.current = undefined; void refetch.current(); } }, [service, mapKey]);
  // The internet may be used again, or not any more.
  const asked = useRef(storedOnly); useEffect(() => { if (asked.current === storedOnly) return; asked.current = storedOnly; void refetch.current?.(); }, [storedOnly]);
  // Not only when the map is idle: new places make it load again, and it would then stay where it was.
  useEffect(() => { const same = stays.current === pageOf(latest.current); stays.current = undefined; if (!same) show(true); }, [frame, selected]);
  // Another variant or stage was chosen. A route that only now has been read moves the map unless somebody has moved it.
  const drawnRoute = useRef(route?.key); useEffect(() => { const was = drawnRoute.current; drawnRoute.current = route?.key; if (route && was !== route.key && (was || !byHand.current)) show(true); }, [route?.key]);
  // Picking without a pin yet: it starts in the middle, once the map stands still.
  useEffect(() => {
    const m = map.current; if (!m || !pins?.placing || pins.at) return; const drop = () => { const { pins, onPin } = latest.current; if (pins?.placing && !pins.at) onPin?.(round(m.getCenter())); };
    if (!m.isMoving()) { drop(); return; } m.once("moveend", drop); return () => void m.off("moveend", drop);
  }, [pins?.placing, frame]);
  const sized = useRef(size); useEffect(() => { if (sized.current === size) return; sized.current = size; if (!byHand.current && map.current) { map.current.resize(); show(true); } }, [size]);
  return <div className="map" ref={box} />;
}
