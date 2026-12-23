// What can be compared in the mockups. Kept on the device, and in the address so that a combination can be linked.
import { useSyncExternalStore } from "react";

export const options = {
  d: ["outline", "pictures", "map"],
  theme: ["light", "dark", "contrast"],
  scale: ["levels", "stars"],
  ratings: ["real", "filled"],
  group: ["10", "20", "30", "off"],
} as const;
export type Switches = { [K in keyof typeof options]: (typeof options)[K][number] };
const start: Switches = { d: "outline", theme: "light", scale: "levels", ratings: "real", group: "30" };
const KEY = "mirador-mockup-switches";

function read(): Switches {
  let kept: Partial<Switches> = {};
  try { kept = JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { /* start fresh */ }
  const asked = new URLSearchParams(globalThis.location?.search ?? "");
  return Object.fromEntries(Object.entries(options).map(([k, all]) => {
    const v = asked.get(k) ?? kept[k as keyof Switches];
    return [k, (all as readonly string[]).includes(v ?? "") ? v : start[k as keyof Switches]];
  })) as Switches;
}
let now = typeof window === "undefined" ? start : read();
const listeners = new Set<() => void>();
const apply = () => { const r = document.documentElement; r.dataset.d = now.d; r.dataset.theme = now.theme; };
export function setSwitch<K extends keyof Switches>(key: K, value: Switches[K]) {
  now = { ...now, [key]: value };
  localStorage.setItem(KEY, JSON.stringify(now));
  const url = new URL(location.href);
  for (const [k, v] of Object.entries(now)) url.searchParams.set(k, v);
  history.replaceState(history.state, "", url);
  apply(); listeners.forEach((f) => f());
}
if (typeof document !== "undefined") { apply(); try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* private window */ } }
export const switches = () => now;
export const useSwitches = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => now);
