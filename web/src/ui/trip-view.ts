// What a trip's page and the map beside it both need: the plan that is shown, its stops, the open one, and what the map draws.
import type { Library } from "../core/library";
import type { Where } from "../core/nav";
import { around, haltAt, legTo, rootOf, stopsOf, type Halt, type Stop } from "../core/trip";
import type { Place, Trip } from "../model.gen";
import type { Spot } from "../sync/trips";
import { lasting } from "./lists";

/** The plan that was chosen in a trip with several. */
const plans = lasting<Record<string, string>>({}); let chosen: Record<string, string> = {};
export const usePlans = plans.use, choosePlan = (trip: string, plan: string) => plans.set(chosen = { ...chosen, [trip]: plan });
/** Where the next places go, while the page for adding them is open. `item` is a line of words that is to become a place. */
export interface Target { trip: string; to: Spot; stop?: boolean; item?: string }
const target = lasting<Target | undefined>(undefined);
export const useTarget = target.use, aim = target.set;

export interface Leg { line: [number, number][]; far: boolean }
/** The stops with the ways between them. `whole`: none of them is open, so all of it is to be seen. */
export interface Journey { halts: Halt[]; legs: Leg[]; whole: boolean }
export interface TripView { trip: Trip; root: string; plan?: string; stops: Stop[]; stop?: Stop; /** What the open list hangs on. */ holder: string; places: Place[]; faint: Place[]; journey?: Journey }
export function tripView(lib: Library, w: Where, plans: Record<string, string>): TripView | undefined {
  const trip = w.trip ? lib.trip(w.trip) : undefined; if (!trip) return undefined;
  const asked = w.stop ? lib.item(w.stop) : undefined, root = rootOf(lib, trip, (asked && around(lib, asked).find((x) => x.kind === "option")?.id) ?? plans[trip.id]), plan = root === trip.id ? undefined : root;
  const stops = stopsOf(lib, trip, plan), stop = stops.find((s) => s.item === asked) ?? (stops.length === 1 ? stops[0] : undefined), towns = new Set(stops.map((s) => s.place)), all = lib.placesIn(root).filter((p) => stops.length < 2 || !towns.has(p));
  const places = stop ? lib.placesIn(stop.item.id) : all, faint = stop ? all.filter((p) => !places.includes(p)) : [];
  const made = stops.filter((s) => !s.item.skipped).flatMap((s) => { const at = haltAt(lib, s); return at ? [{ s, at }] : []; });
  const legs = made.slice(1).map(({ s, at }, i): Leg => ({ line: legTo(made[i].at, at), far: s.item.arrival?.by === "plane" }));
  return { trip, root, plan, stops, stop, holder: stop?.item.id ?? root, places, faint, ...(stops.length > 1 && made.length && { journey: { halts: made.map(({ s, at }) => ({ id: s.item.id, name: s.name, at, n: s.n, on: s === stop })), legs, whole: !stop } }) };
}
