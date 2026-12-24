// The map under the pins. For now it comes from OpenFreeMap, straight to the device; session 09 adds Protomaps
// as the default, with a switch (D42), and maps stored on the device. Without internet the pins lie on a plain ground: that is normal, and never an error.
import type { StyleSpecification } from "maplibre-gl";
import type { Theme } from "../core/prefs";

export type Look = Exclude<Theme, "auto">;
const SERVICE = "https://tiles.openfreemap.org/styles/", styles: Record<Look, string> = { light: "liberty", dark: "dark", contrast: "positron" };
const ground: Record<Look, string> = { light: "#e9e5db", dark: "#23262b", contrast: "#ffffff" };
const known = new Map<Look, StyleSpecification>();

/** No `glyphs`: names are then drawn with the device's own fonts, so they are there without internet too. */
export const plainGround = (look: Look): StyleSpecification => ({ version: 8, projection: { type: "globe" }, sources: {}, layers: [{ id: "ground", type: "background", paint: { "background-color": ground[look] } }] });

/** The service's style, or nothing when it doesn't answer in time. */
export async function base(look: Look): Promise<StyleSpecification | undefined> {
  if (known.has(look)) return known.get(look);
  try {
    const r = await fetch(SERVICE + styles[look], { signal: AbortSignal.timeout(8000), credentials: "omit" });
    if (!r.ok) return undefined;
    const { glyphs: _, ...style } = (await r.json()) as StyleSpecification;
    // Its own signs for shops and stops would compete with the pins.
    const quiet = { ...style, projection: { type: "globe" as const }, layers: style.layers.filter((l) => !("source-layer" in l && l["source-layer"] === "poi")) };
    known.set(look, quiet);
    return quiet;
  } catch { return undefined; }
}
