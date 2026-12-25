// What a field about a location and the map share while the field is open: what was found, the pin, and whether the map is
// being used to pick. The field stays the owner: the map only tells it what was tapped.
import { useEffect, useRef } from "react";
import type { Found } from "../lookup";
import { lasting } from "./lists";

export type At = [lon: number, lat: number];
export interface Picking {
  results: Found[]; at?: At;
  /** A pin that didn't come from the map itself is shown by the map: its position, and the results it was chosen from. */
  shown?: { at: At; of: Found[] };
  set: (at: At) => void; choose: (found: Found) => void;
}
const now = lasting<Picking | undefined>(undefined); let holder: object | undefined;
export const usePicked = now.use;
/** "Pick on the map" was pressed. The pin moves here, and the field gets it only with "Use this spot". */
const placing = lasting<{ at?: At } | undefined>(undefined);
export const usePlacing = placing.use, movePin = (at: At) => placing.set({ at }), stopPlacing = () => placing.set(undefined);
export function startPlacing(at?: At) { (document.activeElement as HTMLElement | null)?.blur(); placing.set({ at }); }

/** While the component is there, the map shows its results and its pin. */
export function usePicking(mine: Picking) {
  const live = useRef(mine), me = useRef({}); live.current = mine;
  useEffect(() => { holder = me.current; now.set({ ...mine, set: (at) => live.current.set(at), choose: (f) => live.current.choose(f) }); }, [mine.results, mine.at?.[0], mine.at?.[1], mine.shown]);
  useEffect(() => () => { if (holder === me.current) { holder = undefined; now.set(undefined); placing.set(undefined); } }, []);
}
/** What the map looks at: the pin that was just set, or everything that was found. It moves only when this changes, and not when the pin is dragged. */
export const looksAt = ({ results, shown }: Picking) => ({ pin: !!shown && shown.of === results, frame: `${results.map((f) => f.id).join()}|${shown?.of === results ? shown.at : ""}` });
export const spotOf = (at: At) => `${at[1]},${at[0]}`;
/** From the address: "60.1,5.2". */
export function atOf(text?: string): At | undefined { const [lat, lon] = (text ?? "").split(",").map(Number); return text && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lon, lat] : undefined; }
