// The map under the pins: Protomaps or OpenFreeMap, straight from the internet to the device (D24, D42). The chosen one is
// asked first and the other steps in when it doesn't answer. Without internet the pins lie on a plain ground: that is
// normal, and never an error. Maps stored on the device come in session 21.
import type { StyleSpecification } from "maplibre-gl";
import type { Theme } from "../core/prefs";
import { canUse, serviceIds, type Service } from "../core/online-map";
import { openfreemap } from "./styles/openfreemap";
import { protomaps } from "./styles/protomaps";

export type Look = Exclude<Theme, "auto">;
const ground: Record<Look, string> = { light: "#e9e5db", dark: "#23262b", contrast: "#ffffff" };
const WAIT = 8000;
/** A service's style once it has answered, by service, look and key. */
const known = new Map<string, StyleSpecification>();

/** No `glyphs`: names are then drawn with the device's own fonts, so they are there without internet too. */
export const plainGround = (look: Look): StyleSpecification => ({ version: 8, projection: { type: "globe" }, sources: {}, layers: [{ id: "ground", type: "background", paint: { "background-color": ground[look] } }] });

/** Asks a service; `probe` reaches the service itself, never the browser's cache. */
export type Get = (url: string, probe?: boolean) => Promise<Response>;
/** An online map. The rest of the app never asks which one it is: a third one would be another of these, and a name in
 *  `core/online-map.ts`. */
export interface OnlineMap {
  /** Its vector source, whose tiles tell whether the service still answers. */
  source: string;
  /** The whole map in Mirador's look, with hills and paths for walking; nothing when the service doesn't answer. */
  load: (get: Get, look: Look, key?: string) => Promise<StyleSpecification | undefined>;
}
const maps: Record<Service, OnlineMap> = { openfreemap, protomaps };
export const sourceOf = (s: Service) => maps[s].source;

/** A probe has to reach the service itself; a style may come from the browser's cache. */
const get: Get = (url, probe = false) => fetch(url, { signal: AbortSignal.timeout(WAIT), credentials: "omit", ...(probe ? { cache: "no-store" as const } : {}) });

/** One service's map, or nothing when it doesn't answer in time or can't be used. */
export async function base(look: Look, service: Service, key?: string): Promise<StyleSpecification | undefined> {
  if (!canUse(service, key)) return undefined;
  const id = `${service}|${look}|${key ?? ""}`;
  if (known.has(id)) return known.get(id);
  try {
    const style = await maps[service].load(get, look, key);
    if (style) known.set(id, style);
    return style;
  } catch { return undefined; }
}

export const other = (s: Service): Service => serviceIds.find((x) => x !== s)!;

/** The chosen service's map, or the other's when the chosen one doesn't answer. */
export async function chooseBase(look: Look, chosen: Service, key?: string): Promise<{ style: StyleSpecification; used: Service } | undefined> {
  for (const used of [chosen, other(chosen)]) {
    const style = await base(look, used, key);
    if (style) return { style, used };
  }
}
