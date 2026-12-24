// What this device remembers about how things look.
import { useSyncExternalStore } from "react";
import type { Split } from "./split";

export type Theme = "auto" | "light" | "dark" | "contrast";
/** How a page is edited: after the Edit button, or by tapping any part. For comparing; one of the two goes. */
export type Editing = "button" | "tap";
interface Prefs { theme: Theme; map: boolean; layout: "rows" | "tiles"; split: Split; editing: Editing }
const KEY = "mirador-prefs", start: Prefs = { theme: "auto", map: true, layout: "rows", split: {}, editing: "button" };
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
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", { light: "#f7f3ea", dark: "#1b1814", contrast: "#ffffff" }[theme]);
}
