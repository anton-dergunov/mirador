// The map with my places. Markers carry the category's icon; a tick means visited; the size follows the rating.
import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Point } from "geojson";
import { useEffect, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Library } from "../core/library";
import type { Place } from "../model.gen";
import { CategoryIcon, groupColour } from "../ui/icons";
import { base, plainGround, type Look } from "./base";

maplibregl.setWorkerUrl(workerUrl);

/** Something drawn as a plain disc with a number: a country, or a trip. */
export interface Spot { id: string; name: string; at: [number, number]; n: number }
interface Props {
  lib: Library; places: Place[]; spots?: Spot[]; selected?: string; names?: boolean; look: Look;
  /** The map moves to show all the places again when this changes. */
  frame: string;
  /** The map's part of the screen. When it changes, the places are shown again, unless the map was moved by hand. */
  size?: string;
  onSelect?: (id: string) => void;
}
const PAD = { top: 40, right: 40, bottom: 40, left: 40 }, FONT = ["IBM Plex Sans", "Noto Sans Medium"];

/** One marker as an image: a disc in the group's colour, the category's icon, and a tick when visited. */
async function drawMarker(id: string, lib: Library, theme: Look): Promise<ImageData | undefined> {
  const [, category, visited, chosen] = id.split("|"); const c = lib.categories.get(category);
  const paper = theme === "dark" ? "#14171b" : "#ffffff";
  const colour = theme === "contrast" ? "#000000" : groupColour(c?.group, theme === "dark");
  const icon = renderToStaticMarkup(<CategoryIcon category={c} size={30} color={chosen ? colour : paper} strokeWidth={2.2} />).replace("<svg", '<svg x="17" y="17"');
  const tick = visited ? `<circle cx="51" cy="14" r="11" fill="${paper}"/><circle cx="51" cy="14" r="9" fill="${theme === "contrast" ? "#000" : "#2f8a4f"}"/><path d="M46.8 14.4l3 3 5.6-6" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="26" fill="${chosen ? paper : colour}" stroke="${chosen ? colour : paper}" stroke-width="${chosen ? 6 : 4}"/>${icon}${tick}</svg>`;
  const img = new Image(64, 64); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: 64, height: 64 }); const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, 64, 64);
  return ctx.getImageData(0, 0, 64, 64);
}
const blank = () => ({ width: 1, height: 1, data: new Uint8Array(4) });

export default function MapView(props: Props) {
  const { lib, places, spots, selected, names, look: theme, frame, size } = props;
  const box = useRef<HTMLDivElement>(null), map = useRef<maplibregl.Map>(undefined), latest = useRef(props), byHand = useRef(false);
  latest.current = props;
  const still = theme === "contrast";

  const points = (): FeatureCollection<Point> => ({
    type: "FeatureCollection",
    features: latest.current.places.flatMap((p) => {
      const { lib } = latest.current, at = lib.at(p); if (!at) return [];
      const r = lib.rating(p), on = p.id === latest.current.selected;
      return [{ type: "Feature", geometry: { type: "Point", coordinates: at }, properties: {
        id: p.id, name: p.name, image: `m|${p.categoryIds?.[0] ?? ""}|${lib.visited(p) ? 1 : ""}|${on ? 1 : ""}`,
        size: on ? 0.7 : r === 5 ? 0.6 : r === 3 ? 0.46 : r && r < 3 ? 0.4 : 0.52, rank: on ? -9 : -(r ?? 4) } }];
    }),
  });
  const lands = (): FeatureCollection<Point> => ({ type: "FeatureCollection", features: (latest.current.spots ?? []).map(({ id, name, at, n }) => (
    { type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { id, name, n: n || "", r: 13 + Math.min(11, Math.sqrt(n) * 1.2) } })) });

  /** My places on top of the ground, or of the service's map. */
  const over = (under: maplibregl.StyleSpecification): maplibregl.StyleSpecification => {
    const s = { ...under, sources: { ...under.sources }, layers: [...under.layers] }, dark = theme === "dark";
    const ink = dark ? "#f0f2f5" : "#22272e", halo = dark ? "#14171b" : "#ffffff", main = still ? "#000000" : dark ? "#8fb7c9" : "#2c5a6e";
    const label = { "text-font": FONT, "text-size": 12.5, "text-anchor": "top" as const, "text-offset": [0, 1.35] as [number, number], "text-max-width": 9 };
    Object.assign(s.sources, {
      lands: { type: "geojson", data: lands() },
      places: { type: "geojson", data: points(), cluster: true, clusterRadius: 34, clusterMaxZoom: 13 },
    });
    s.layers.push(
      { id: "land", type: "circle", source: "lands", layout: { "circle-sort-key": ["get", "r"] }, paint: { "circle-color": main, "circle-radius": ["get", "r"], "circle-stroke-width": 2, "circle-stroke-color": halo } },
      { id: "land-n", type: "symbol", source: "lands", layout: { "text-field": ["to-string", ["get", "n"]], "text-font": FONT, "text-size": 13, "text-allow-overlap": true }, paint: { "text-color": halo } },
      { id: "land-name", type: "symbol", source: "lands", layout: { ...label, "text-field": ["get", "name"], "text-offset": [0, 1.7], "symbol-sort-key": ["-", 0, ["get", "r"]] }, paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.6 } },
      { id: "many", type: "circle", source: "places", filter: ["has", "point_count"], paint: { "circle-color": halo, "circle-radius": ["step", ["get", "point_count"], 15, 10, 18, 40, 22], "circle-stroke-width": 2.5, "circle-stroke-color": main } },
      { id: "many-n", type: "symbol", source: "places", filter: ["has", "point_count"], layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": FONT, "text-size": 14, "text-allow-overlap": true }, paint: { "text-color": main } },
      { id: "one", type: "symbol", source: "places", filter: ["!", ["has", "point_count"]], layout: { "icon-image": ["get", "image"], "icon-size": ["get", "size"], "icon-allow-overlap": true, "symbol-sort-key": ["get", "rank"] } },
      { id: "one-name", type: "symbol", source: "places", minzoom: latest.current.names ? 0 : 12, filter: ["!", ["has", "point_count"]], layout: { ...label, "text-field": ["get", "name"], "symbol-sort-key": ["get", "rank"] }, paint: { "text-color": ink, "text-halo-color": halo, "text-halo-width": 1.6 } },
    );
    return s;
  };

  const show = (moving: boolean) => {
    const m = map.current; if (!m) return; byHand.current = false;
    const { selected, places, spots: discs, lib } = latest.current;
    const chosen = selected ? lib.places.get(selected) : undefined, at = chosen && lib.at(chosen);
    const opts = { duration: moving && !still ? 700 : 0, essential: true };
    if (at) return void m.easeTo({ center: at, zoom: Math.max(m.getZoom(), chosen && lib.holds(chosen) ? 8 : 12.5), padding: PAD, ...opts });
    if (discs && (discs.length > 8 || !discs.length)) return void m.easeTo({ center: [12, 28], zoom: m.getContainer().clientWidth < 600 ? 1.1 : 2, padding: PAD, ...opts });
    let spots = discs ? discs.map((d) => d.at) : places.flatMap((p) => { const a = lib.at(p); return a ? [a] : []; });
    if (!spots.length) return;
    if (spots.length > 8) {          // One place far from the others shouldn't shrink the map to nothing.
      const mid = (k: 0 | 1) => spots.map((s) => s[k]).sort((a, b) => a - b)[spots.length >> 1]; const c = [mid(0), mid(1)];
      const far = (s: [number, number]) => Math.hypot((s[0] - c[0]) * Math.cos((c[1] * Math.PI) / 180), s[1] - c[1]); const d = spots.map(far).sort((a, b) => a - b);
      spots = spots.filter((s) => far(s) <= d[Math.floor(d.length * 0.92)] + 0.01);
    }
    const b = spots.reduce((x, s) => x.extend(s), new maplibregl.LngLatBounds(spots[0], spots[0]));
    m.fitBounds(b, { padding: PAD, maxZoom: discs ? 6 : 14, ...opts });
  };

  useEffect(() => {
    let m: maplibregl.Map;
    // A device that can't draw a map still shows the text.
    try { m = map.current = new maplibregl.Map({ container: box.current!, style: over(plainGround(theme)), center: [12, 28], zoom: 1.2, maxZoom: 18, attributionControl: { compact: true }, fadeDuration: still ? 0 : 200 }); } catch (e) { console.warn("map:", e); return; }
    // The pins are there at once. The map comes under them when it arrives, or when the internet is back.
    let there = false; const fetchBase = async () => { if (there) return; const under = await base(theme); if (!under || there || map.current !== m) return; there = true; m.setStyle(over(under), { diff: false }); };
    void fetchBase(); addEventListener("online", fetchBase); document.addEventListener("visibilitychange", fetchBase);
    (globalThis as { mapNow?: maplibregl.Map }).mapNow = m;
    m.setMissingStyleImageResolver(async (id) => {
      const img = id.startsWith("m|") ? await drawMarker(id, latest.current.lib, theme) : blank();
      if (img && map.current === m && !m.hasImage(id)) m.addImage(id, img);
    });
    m.on("error", ({ error }) => { if ((error as { status?: number })?.status !== 404) console.warn("map:", error?.message ?? error); });
    m.on("movestart", (e) => { if (e.originalEvent) byHand.current = true; });
    m.on("click", (e) => {
      const near: [maplibregl.PointLike, maplibregl.PointLike] = [[e.point.x - 10, e.point.y - 10], [e.point.x + 10, e.point.y + 10]];
      const [hit] = m.queryRenderedFeatures(near, { layers: ["one", "many", "land", "one-name", "land-name"].filter((l) => m.getLayer(l)) });
      if (!hit) return;
      if (hit.properties.cluster) { byHand.current = true; return void m.easeTo({ center: (hit.geometry as Point).coordinates as [number, number], zoom: m.getZoom() + 2.2, duration: still ? 0 : 500 }); }
      latest.current.onSelect?.(hit.properties.id as string);
    });
    show(false);
    m.once("load", () => show(false));
    // The credit is shown for a while, and then folds into its small button.
    const fold = setTimeout(() => box.current?.querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show"), 6000);
    const size = new ResizeObserver(() => { m.resize(); m.redraw(); }); size.observe(box.current!);      // Drawn at once, or it flickers while the border is dragged.
    return () => { clearTimeout(fold); removeEventListener("online", fetchBase); document.removeEventListener("visibilitychange", fetchBase); size.disconnect(); m.remove(); map.current = undefined; };
  }, [theme]);

  const update = () => {
    const m = map.current; if (!m?.getSource("places")) return;
    (m.getSource("places") as maplibregl.GeoJSONSource).setData(points()); (m.getSource("lands") as maplibregl.GeoJSONSource).setData(lands());
    m.setLayerZoomRange("one-name", latest.current.names ? 0 : 12, 24);
  };
  useEffect(() => { const m = map.current; if (!m) return; if (m.getSource("places")) update(); else m.once("styledata", update); }, [lib, places, spots, selected, names]);
  // Not only when the map is idle: new places make it load again, and it would then stay where it was.
  useEffect(() => { show(true); }, [frame, selected]);
  useEffect(() => { if (!byHand.current && map.current) { map.current.resize(); show(true); } }, [size]);
  return <div className="map" ref={box} />;
}
