// Where we are, in the address: #/area/ID/place/ID?map. Back and forward are the browser's own.
import { useSyncExternalStore } from "react";

export type View = "home" | "trips" | "inbox" | "search" | "conflict" | "icons";
export interface Where { view: View; area?: string; place?: string; trip?: string; map?: boolean }

export function parse(hash: string): Where {
  const [path, query] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean); const w: Where = { view: "home" };
  for (let i = 0; i < parts.length; i++) {
    const k = parts[i];
    if (k === "area" || k === "place" || k === "trip") w[k] = parts[++i];
    else if (["trips", "inbox", "search", "conflict", "icons"].includes(k)) w.view = k as View;
  }
  if (query?.split("&").includes("map")) w.map = true;
  return w;
}
export const write = (w: Where) => "#/" + [w.view !== "home" && w.view, w.area && `area/${w.area}`, w.trip && `trip/${w.trip}`, w.place && `place/${w.place}`].filter(Boolean).join("/") + (w.map ? "?map" : "");

let now: Where = typeof location === "undefined" ? { view: "home" } : parse(location.hash);
const listeners = new Set<() => void>();
const tell = () => { now = parse(location.hash); listeners.forEach((f) => f()); };
if (typeof window !== "undefined") addEventListener("popstate", tell);
let depth = 0;
export function go(w: Partial<Where>, how: "push" | "replace" = "push") {
  const url = write({ view: "home", ...w });
  if (url === (location.hash || "#/")) return;
  if (how === "push") { depth++; history.pushState({ depth }, "", url); } else history.replaceState(history.state, "", url);
  tell();
}
/** One step back; from a page opened directly, to where it belongs. */
export function back(up: Partial<Where>) { if (history.state?.depth) history.back(); else go(up, "replace"); }
export const where = () => now;
export const useWhere = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => now);
