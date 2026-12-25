// What this device remembers about how things look.
import { useSyncExternalStore } from "react";
import { serviceIds, type Service } from "./online-map";
import type { Split } from "./split";

export type Theme = "auto" | "light" | "dark" | "contrast";
/** How the parts that can be edited are marked: a soft tint or a dashed line. For comparing; one of the two goes. */
export type Marks = "tint" | "line";
interface Prefs {
  theme: Theme; map: boolean; layout: "rows" | "tiles"; split: Split; marks: Marks; grouped: Record<string, boolean>;
  /** The online map, and whether two fingers may turn it (R75). */
  service: Service; northUp: boolean;
  /** Only the maps stored on this device, to save mobile data (R76); and how much of what was seen online is kept, in MB. */
  storedOnly: boolean; seenMb: number;
  /** My countries in colour on the first page's globe. */
  tint: boolean;
}
const KEY = "mirador-prefs", start: Prefs = { theme: "auto", map: true, layout: "rows", split: {}, marks: "tint", grouped: {}, service: serviceIds[0], northUp: true, storedOnly: false, seenMb: 200, tint: true };
let now: Prefs = start;
try { now = { ...start, ...JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}") }; } catch { /* start fresh */ }
const listeners = new Set<() => void>();
export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  now = { ...now, [key]: value };
  try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* private window */ }
  applyTheme(); listeners.forEach((f) => f());
}
export const prefs = () => now, onPrefs = (f: () => void) => { listeners.add(f); return () => void listeners.delete(f); };
export const usePrefs = () => useSyncExternalStore(onPrefs, prefs);

const dark = () => matchMedia("(prefers-color-scheme: dark)"), theLook = () => (now.theme === "auto" ? (dark().matches ? "dark" : "light") : now.theme);
/** The look in use now, with "automatic" worked out. */
export const useLook = () => useSyncExternalStore((f) => { listeners.add(f); dark().addEventListener("change", f); return () => { listeners.delete(f); dark().removeEventListener("change", f); }; }, theLook);

export function applyTheme() {
  const theme = theLook();
  document.documentElement.dataset.theme = theme; document.documentElement.dataset.marks = theme === "contrast" ? "line" : now.marks;      // E-ink shows no tints.
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", { light: "#f7f3ea", dark: "#1b1814", contrast: "#ffffff" }[theme]);
}
