// The map under the pins: Protomaps or OpenFreeMap, straight from the internet to the device (D24, D42). The chosen one is
// asked first and the other steps in when it doesn't answer. Without internet it is drawn from what is on the device, and
// where that is nothing, the pins lie on a plain ground: that is normal, and never an error.
import type { StyleSpecification } from "maplibre-gl";
import type { Theme } from "../core/prefs";
import { canUse, serviceIds, type Service } from "../core/online-map";
import { openfreemap } from "./styles/openfreemap";
import { protomaps } from "./styles/protomaps";
import { fixed } from "../offline/fixed";

export type Look = Exclude<Theme, "auto">;
const ground: Record<Look, string> = { light: "#e9e5db", dark: "#23262b", contrast: "#ffffff" };
const WAIT = 8000;
/** A service's style once it has answered, by service, look and key. */
const known = new Map<string, StyleSpecification>();

/** No `glyphs`: names are then drawn with the device's own fonts, so they are there without internet too. */
export const plainGround = (look: Look): StyleSpecification => ({ version: 8, projection: { type: "globe" }, sources: {}, layers: [{ id: "ground", type: "background", paint: { "background-color": ground[look] } }] });

/** How a service is asked. */
export interface Ask {
  /** A file that hardly changes, such as a style: from the device if it is there, and renewed behind it. */
  fixed: (url: string) => Promise<ArrayBuffer | undefined>;
  /** Whether the service itself answers now, and not the browser's memory of it. */
  answers: (url: string) => Promise<boolean>;
}
/** An online map. The rest of the app never asks which one it is: a third one would be another of these, and a name in
 *  `core/online-map.ts`. */
export interface OnlineMap {
  /** Its vector source, whose tiles tell whether the service still answers. */
  source: string;
  /** The whole map in Mirador's look, with hills and paths for walking; nothing when the service doesn't answer. With
   *  `stored` the service isn't asked: only what is on the device counts. */
  load: (ask: Ask, look: Look, key: string | undefined, stored: boolean) => Promise<StyleSpecification | undefined>;
}
const maps: Record<Service, OnlineMap> = { openfreemap, protomaps };
export const sourceOf = (s: Service) => maps[s].source;

const ask = (stored: boolean): Ask => ({
  fixed: (url) => fixed(url, !stored),
  answers: async (url) => (await fetch(url, { signal: AbortSignal.timeout(WAIT), credentials: "omit", cache: "no-store" })).ok,
});

/** One service's map, or nothing when it doesn't answer in time or can't be used. */
export async function base(look: Look, service: Service, key?: string, stored = false): Promise<StyleSpecification | undefined> {
  if (!canUse(service, key)) return undefined;
  const id = `${service}|${look}|${key ?? ""}|${stored}`;
  if (known.has(id)) return known.get(id);
  try {
    const style = await maps[service].load(ask(stored), look, key, stored);
    if (style) known.set(id, style);
    return style;
  } catch { return undefined; }
}

export const other = (s: Service): Service => serviceIds.find((x) => x !== s)!;
export interface Chosen { style: StyleSpecification; used: Service }

/** With internet: the chosen service's map, or the other's when the chosen one doesn't answer. */
export async function chooseBase(look: Look, chosen: Service, key?: string): Promise<Chosen | undefined> {
  for (const used of [chosen, other(chosen)]) {
    const style = await base(look, used, key);
    if (style) return { style, used };
  }
}
/** Without internet: the one that has something of this spot on the device, `first` if both do. When neither does it is
 *  `otherwise`: the one whose world overview is there. */
export async function chooseStored(look: Look, first: Service, has: (s: Service) => Promise<boolean>, otherwise = first, key?: string): Promise<Chosen | undefined> {
  const best = (await has(first)) ? first : (await has(other(first))) ? other(first) : otherwise, order = [best, other(best)];
  for (const used of order) {
    const style = await base(look, used, key, true);
    if (style) return { style, used };
  }
}
