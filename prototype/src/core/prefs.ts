// What this device remembers about how things are shown.
import { useSyncExternalStore } from "react";
import type { Split } from "./split";

interface Prefs { map: boolean; layout: "rows" | "tiles"; split: Split }
const KEY = "mirador-mockup-prefs", start: Prefs = { map: true, layout: "rows", split: {} };
let now: Prefs = start;
try { now = { ...start, ...JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}") }; } catch { /* start fresh */ }
const listeners = new Set<() => void>();
export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
  now = { ...now, [key]: value };
  try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* private window */ }
  listeners.forEach((f) => f());
}
export const usePrefs = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => now);
