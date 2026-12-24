// What this device remembers about how things look.
import { useSyncExternalStore } from "react";

export type Theme = "auto" | "light" | "dark" | "contrast";
interface Prefs { theme: Theme }
const KEY = "mirador-prefs", start: Prefs = { theme: "auto" };
let now: Prefs = start;
try { now = { ...start, ...JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}") }; } catch { /* start fresh */ }
const listeners = new Set<() => void>();
export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  now = { ...now, [key]: value };
  try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* private window */ }
  applyTheme(); listeners.forEach((f) => f());
}
export const usePrefs = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => now);

export function applyTheme() {
  const theme = now.theme === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : now.theme;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", { light: "#f7f3ea", dark: "#1b1814", contrast: "#ffffff" }[theme]);
}
