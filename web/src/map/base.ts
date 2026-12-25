// The map under the pins: Protomaps or OpenFreeMap, straight from the internet to the device (D24, D42). The chosen one is
// asked first and the other steps in when it doesn't answer. Without internet the pins lie on a plain ground: that is
// normal, and never an error. Maps stored on the device come in session 21.
import type { StyleSpecification } from "maplibre-gl";
import type { Theme } from "../core/prefs";
import type { Service } from "../core/online-map";
import { OPENFREEMAP, ofmStyles, openfreemapStyle } from "./styles/openfreemap";
import { PROTOMAPS, protomapsStyle } from "./styles/protomaps";

export type Look = Exclude<Theme, "auto">;
const ground: Record<Look, string> = { light: "#e9e5db", dark: "#23262b", contrast: "#ffffff" };
const WAIT = 8000;
/** A service's style once it has answered, by service, look and key. */
const known = new Map<string, StyleSpecification>();

/** No `glyphs`: names are then drawn with the device's own fonts, so they are there without internet too. */
export const plainGround = (look: Look): StyleSpecification => ({ version: 8, projection: { type: "globe" }, sources: {}, layers: [{ id: "ground", type: "background", paint: { "background-color": ground[look] } }] });

/** The vector source under the pins, whose tiles tell whether the service still answers. */
export const baseSource: Record<Service, string> = { openfreemap: "openmaptiles", protomaps: "protomaps" };

/** A probe has to reach the service itself; a style may come from the browser's cache. */
const get = (url: string, probe = false) => fetch(url, { signal: AbortSignal.timeout(WAIT), credentials: "omit", ...(probe ? { cache: "no-store" as const } : {}) });

/** One service's map, or nothing when it doesn't answer in time or can't be used. */
export async function base(look: Look, service: Service, key?: string): Promise<StyleSpecification | undefined> {
  if (service === "protomaps" && !key) return undefined;
  const id = `${service}|${look}|${key ?? ""}`;
  if (known.has(id)) return known.get(id);
  try {
    let style: StyleSpecification;
    if (service === "protomaps") {
      // Its style is part of the app; asking for the description of its tiles shows whether the service answers.
      if (!(await get(`${PROTOMAPS}.json?key=${encodeURIComponent(key!)}`, true)).ok) return undefined;
      style = protomapsStyle(look, key!);
    } else {
      const r = await get(OPENFREEMAP + ofmStyles[look]);
      if (!r.ok) return undefined;
      style = openfreemapStyle(look, (await r.json()) as StyleSpecification);
    }
    known.set(id, style);
    return style;
  } catch { return undefined; }
}

export const other = (s: Service): Service => (s === "protomaps" ? "openfreemap" : "protomaps");

/** The chosen service's map, or the other's when the chosen one doesn't answer. */
export async function chooseBase(look: Look, chosen: Service, key?: string): Promise<{ style: StyleSpecification; used: Service } | undefined> {
  for (const used of [chosen, other(chosen)]) {
    const style = await base(look, used, key);
    if (style) return { style, used };
  }
}
