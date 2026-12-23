import * as maplibregl from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import "maplibre-gl/dist/maplibre-gl.css";
import type { Feature, FeatureCollection, MultiLineString, Point, Polygon } from "geojson";
import type { TrackPoint } from "./gpx";
import { readGpx } from "./gpx";
import { inventedPlaces } from "./places";
import { setUpFonts } from "./fonts";
import { buildStyle, type MapSettings } from "./style";
import { setUpTiles } from "./tiles";

// In a bundle MapLibre can't find its worker by itself.
maplibregl.setWorkerUrl(workerUrl);
setUpTiles();
setUpFonts();

export const ROUTES = ["mole-gap-trail", "tour-du-mont-blanc-chamonix"];
export const mapErrors: string[] = [];

const nothing: FeatureCollection = { type: "FeatureCollection", features: [] };
const lines = (coordinates: [number, number][][]): Feature<MultiLineString> => ({ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates } });

export interface PlaceTap { name: string; lng: number; lat: number }

export class MapView {
  readonly map: maplibregl.Map;
  private routes: FeatureCollection = nothing;
  private track: Feature | FeatureCollection = nothing;
  private here: FeatureCollection = nothing;

  constructor(container: HTMLElement, private settings: MapSettings, onPlace: (place: PlaceTap | undefined) => void) {
    this.map = new maplibregl.Map({
      container, style: this.style(), center: [3, 48.5], zoom: 1.6, maxZoom: 20, attributionControl: { compact: true },
    });
    this.map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    this.map.addControl(new maplibregl.ScaleControl(), "bottom-right");
    this.map.on("error", ({ error }) => {
      if ((error as { status?: number }).status === 404) return; // outside the stored areas
      mapErrors.push(String(error?.message ?? error));
      console.error("map:", error);
    });
    this.map.on("click", (event) => {
      const [hit] = this.map.queryRenderedFeatures(
        [[event.point.x - 12, event.point.y - 12], [event.point.x + 12, event.point.y + 12]], { layers: ["places-dot", "places-group"].filter((id) => this.map.getLayer(id)) });
      if (!hit) return onPlace(undefined);
      const [lng, lat] = (hit.geometry as Point).coordinates;
      if (hit.properties.cluster) return void this.map.easeTo({ center: [lng, lat], zoom: this.map.getZoom() + 2 });
      onPlace({ name: hit.properties.name as string, lng, lat });
    });
  }

  private style(): maplibregl.StyleSpecification {
    const { settings } = this;
    const style = buildStyle(settings);
    const font = [settings.deviceFonts ? "system-ui" : "Noto Sans Medium"];
    const shown = (on: boolean) => ({ visibility: on ? "visible" : "none" }) as const;
    Object.assign(style.sources, {
      routes: { type: "geojson", data: this.routes },
      track: { type: "geojson", data: this.track },
      places: { type: "geojson", data: inventedPlaces(), cluster: true, clusterRadius: 44, clusterMaxZoom: 13 },
      here: { type: "geojson", data: this.here },
    } satisfies maplibregl.StyleSpecification["sources"]);
    style.layers.push(
      { id: "route-edge", type: "line", source: "routes", layout: { ...shown(settings.routes), "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 6, "line-opacity": 0.8 } },
      { id: "route", type: "line", source: "routes", layout: { ...shown(settings.routes), "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#c2255c", "line-width": 3 } },
      { id: "track", type: "line", source: "track", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#1971c2", "line-width": 4 } },
      { id: "here-accuracy", type: "fill", source: "here", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": "#1c7ed6", "fill-opacity": 0.15 } },
      { id: "places-group", type: "circle", source: "places", filter: ["has", "point_count"], layout: shown(settings.places), paint: { "circle-color": "#2b6e6e", "circle-radius": ["step", ["get", "point_count"], 14, 20, 18, 80, 23], "circle-stroke-width": 2, "circle-stroke-color": "#ffffff" } },
      { id: "places-count", type: "symbol", source: "places", filter: ["has", "point_count"], layout: { ...shown(settings.places), "text-field": ["get", "point_count_abbreviated"], "text-font": font, "text-size": 13, "text-allow-overlap": true }, paint: { "text-color": "#ffffff" } },
      { id: "places-dot", type: "circle", source: "places", filter: ["!", ["has", "point_count"]], layout: shown(settings.places), paint: { "circle-color": "#e8590c", "circle-radius": 7, "circle-stroke-width": 2, "circle-stroke-color": "#ffffff" } },
      { id: "places-name", type: "symbol", source: "places", minzoom: 13, filter: ["!", ["has", "point_count"]], layout: { ...shown(settings.places), "text-field": ["get", "name"], "text-font": font, "text-size": 12, "text-anchor": "top", "text-offset": [0, 0.8], "text-optional": true }, paint: { "text-color": "#8a3400", "text-halo-color": "#ffffff", "text-halo-width": 1.5 } },
      { id: "here-dot", type: "circle", source: "here", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": "#1c7ed6", "circle-radius": 8, "circle-stroke-width": 3, "circle-stroke-color": "#ffffff" } },
    );
    return style;
  }

  apply(settings: MapSettings) {
    this.settings = settings;
    this.map.setStyle(this.style(), { diff: false });
  }

  async loadRoutes() {
    const files = await Promise.all(ROUTES.map(async (name) => readGpx(await (await fetch(new URL(`routes/${name}.gpx`, document.baseURI))).text())));
    this.routes = { type: "FeatureCollection", features: files.map((file) => lines(file.lines)) };
    this.setData("routes", this.routes);
  }

  showTrack(segments: TrackPoint[][]) {
    this.track = lines(segments.filter((s) => s.length > 1).map((s) => s.map((p) => [p.lng, p.lat])));
    this.setData("track", this.track);
  }

  showPosition({ longitude, latitude, accuracy }: GeolocationCoordinates) {
    const ring = Array.from({ length: 49 }, (_, i) => {
      const angle = (i / 48) * 2 * Math.PI;
      return [
        longitude + ((accuracy * Math.cos(angle)) / (111_320 * Math.cos((latitude * Math.PI) / 180))),
        latitude + (accuracy * Math.sin(angle)) / 110_574,
      ];
    });
    const circle: Feature<Polygon> = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } };
    this.here = { type: "FeatureCollection", features: [circle, { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [longitude, latitude] } }] };
    this.setData("here", this.here);
  }

  private setData(source: string, data: Feature | FeatureCollection) {
    (this.map.getSource(source) as maplibregl.GeoJSONSource | undefined)?.setData(data);
  }

  /**
   * The same flight every time, so that devices and settings can be compared. Every leg is flown twice:
   * the first time tiles are still being read, the second time only drawing counts.
   */
  async measureSmoothness() {
    const back = { center: this.map.getCenter(), zoom: this.map.getZoom(), bearing: this.map.getBearing(), pitch: this.map.getPitch() };
    const legs: Record<string, maplibregl.EaseToOptions[]> = {
      "globe spin": [{ center: [-60, 20], zoom: 2 }, { center: [100, 30], zoom: 2, duration: 3000 }],
      "globe to street": [{ center: [-0.115, 51.51], zoom: 3 }, { center: [-0.115, 51.51], zoom: 15, duration: 4000 }],
      "city pan": [{ center: [-0.16, 51.51], zoom: 15 }, { center: [-0.09, 51.515], zoom: 15, duration: 3000 }],
      "mountain pan": [{ center: [6.8, 45.9], zoom: 13 }, { center: [6.95, 45.98], zoom: 13, duration: 3000 }],
    };
    const result: Record<string, { fps: number; slowest: number }> = {};
    const flights = Object.entries(legs).flatMap(([name, leg]) => [[name, leg], [`${name}, again`, leg]] as const);
    for (const [name, [from, to]] of flights) {
      this.map.jumpTo(from as maplibregl.JumpToOptions);
      await Promise.race([this.map.once("idle"), new Promise((resolve) => setTimeout(resolve, 4000))]);
      const frames: number[] = [];
      let running = true;
      const frame = (t: number) => { frames.push(t); if (running) requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
      this.map.easeTo({ ...to, essential: true });
      await this.map.once("moveend");
      running = false;
      const steps = frames.slice(1).map((t, i) => t - frames[i]);
      result[name] = { fps: Math.round((1000 * steps.length) / (frames.at(-1)! - frames[0])), slowest: Math.round(Math.max(...steps)) };
    }
    this.map.jumpTo(back);
    return result;
  }
}
