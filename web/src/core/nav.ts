// Where we are, in the address: #/area/ID/place/ID, or #/trips/trip/ID/stop/ID/place/ID. Back and forward are the browser's own.
import { useSyncExternalStore } from "react";

export type View = "home" | "trips" | "settings" | "question" | "add" | "programmes" | "rejected" | "near" | "categories" | "pictures" | "small-pictures";
export interface Where { view: View; area?: string; place?: string; trip?: string; /** An open stop of the trip. */ stop?: string; /** The page for adding places to a trip. */ pick?: boolean; question?: string; /** A spot for a new place: "60.1,5.2", latitude first. */ at?: string; /** The card of a new place, one step after the search it came from. */ card?: boolean }
export type Tab = "places" | "trips";

export function parse(hash: string): Where {
  const parts = hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean); const w: Where = { view: "home" };
  for (let i = 0; i < parts.length; i++) {
    const k = parts[i];
    if (k === "area" || k === "place" || k === "trip" || k === "stop" || k === "at") w[k] = parts[++i];
    else if (k === "card" || k === "pick") w[k] = true;
    else if (k === "question") { w.view = k; w.question = parts[++i]; }
    else if (["trips", "settings", "add", "programmes", "rejected", "near", "categories", "pictures", "small-pictures"].includes(k)) w.view = k as View;
  }
  return w;
}
export const write = (w: Where) => "#/" + [w.view !== "home" && w.view, w.question, w.area && `area/${w.area}`, w.trip && `trip/${w.trip}`, w.stop && `stop/${w.stop}`, w.pick && "pick", w.place && `place/${w.place}`, w.at && `at/${w.at}`, w.card && "card"].filter(Boolean).join("/");
export const tabOf = (w: Where): Tab => (w.view === "trips" || w.trip ? "trips" : "places");

let now: Where = typeof location === "undefined" ? { view: "home" } : parse(location.hash);
const last: Record<Tab, Where> = { places: { view: "home" }, trips: { view: "trips" } }; last[tabOf(now)] = now;
const listeners = new Set<() => void>();
/** Where a step back is to end instead, see `goInstead`. */
let instead: Partial<Where> | undefined;
const tell = () => { if (instead) { const w = instead; instead = undefined; return go(w, "replace"); } now = parse(location.hash); last[tabOf(now)] = now; listeners.forEach((f) => f()); };
if (typeof window !== "undefined") addEventListener("popstate", tell);
/** `fresh` starts a new trail: Back then leads up from there, and not to what was open before. */
export function go(w: Partial<Where>, how: "push" | "replace" | "fresh" = "push") {
  const url = write({ view: "home", ...w });
  if (url === (location.hash || "#/")) return;
  if (how === "replace") history.replaceState(history.state, "", url); else history.pushState({ depth: how === "fresh" ? 0 : (history.state?.depth ?? 0) + 1 }, "", url);
  tell();
}
/** Opens a page in place of the present one and the one before it: Back then leads to where both came from. */
export function goInstead(w: Partial<Where>) { if (!history.state?.depth) return go(w, "replace"); instead = w; history.back(); }
/** One step back; from a page opened directly, to where it belongs. */
export function back(up: Partial<Where>) { if (history.state?.depth) history.back(); else go(up, "replace"); }
/** The other tab opens where it was left; the present one goes to its top. Back stays within a tab: otherwise it leads to
 *  the other one, which may have no way back. */
export const goTab = (tab: Tab) => go(tab === tabOf(now) ? { view: tab === "trips" ? "trips" : "home" } : last[tab], "fresh");
export const where = () => now;
export const useWhere = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => now);
