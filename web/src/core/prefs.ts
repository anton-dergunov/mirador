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
}
const KEY = "mirador-prefs", start: Prefs = { theme: "auto", map: true, layout: "rows", split: {}, marks: "tint", grouped: {}, service: serviceIds[0], northUp: true };
let now: Prefs = start;
try { now = { ...start, ...JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}") }; } catch { /* start fresh */ }
const listeners = new Set<() => void>();
export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  now = { ...now, [key]: value };
  try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* private window */ }
  applyTheme(); listeners.forEach((f) => f());
}
export const usePrefs = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => now);

const dark = () => matchMedia("(prefers-color-scheme: dark)"), theLook = () => (now.theme === "auto" ? (dark().matches ? "dark" : "light") : now.theme);
/** The look in use now, with "automatic" worked out. */
export const useLook = () => useSyncExternalStore((f) => { listeners.add(f); dark().addEventListener("change", f); return () => { listeners.delete(f); dark().removeEventListener("change", f); }; }, theLook);

export function applyTheme() {
  const theme = theLook();
  document.documentElement.dataset.theme = theme; document.documentElement.dataset.marks = theme === "contrast" ? "line" : now.marks;      // E-ink shows no tints.
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", { light: "#f7f3ea", dark: "#1b1814", contrast: "#ffffff" }[theme]);
}
