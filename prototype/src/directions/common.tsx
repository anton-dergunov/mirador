// What every direction needs around its own layout.
import { ArrowLeft, Inbox as InboxIcon, Luggage, Map as MapIcon, Plus } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import type { Library } from "../core/library";
import type { Place, Trip } from "../core/model";
import { back, go, useWhere, type Where } from "../core/nav";
import { About, Glance, Links, MyNote, PartOf, Practical } from "../ui/place";

export interface DirectionProps { lib: Library; add: () => void }
export interface Spot { w: Where; area?: Place; place?: Place; trip?: Trip; conflict?: string }
const LAST = "mirador-mockup-last";
export const lastPlace = (lib: Library) => { const p = lib.places.get(localStorage.getItem(LAST) ?? ""); return p && !p.deleted ? p : undefined; };

/** Which area, place or trip the address means. A place that holds others opens as an area. */
export function useSpot(lib: Library): Spot {
  const w = useWhere(); let area = w.area ? lib.places.get(w.area) : undefined, place = w.place ? lib.places.get(w.place) : undefined;
  const conflict = w.view === "conflict" ? w.place : undefined, trip = w.trip ? lib.trip(w.trip) : undefined;
  if (place && lib.holds(place) && !conflict) { area = place; place = undefined; }
  if (place && !area && !trip) area = lib.parent(place);
  useEffect(() => { if (place && !conflict) localStorage.setItem(LAST, place.id); }, [place?.id]);
  return { w, area, place, trip, conflict };
}
/** Opens a place beside the list it was tapped in, or an area as the new list. */
export const opener = (lib: Library, s: Spot) => (p: Place) => (lib.holds(p) ? go({ area: p.id }) : go({ area: s.trip ? undefined : s.area?.id, trip: s.trip?.id, place: p.id }));
export const goBack = (lib: Library, s: Spot) => {
  const up = s.place ? { area: s.area?.id, trip: s.trip?.id } : s.area ? { area: lib.parent(s.area)?.id } : s.trip ? { view: "trips" as const } : {};
  back(up);
};
export const BackButton = ({ lib, spot }: { lib: Library; spot: Spot }) => <button className="round" aria-label="Back" onClick={() => goBack(lib, spot)}><ArrowLeft size={22} /></button>;
export const AddButton = ({ add }: { add: () => void }) => <button className="round add" aria-label="Add a place" onClick={add}><Plus size={22} /></button>;
export const MapButton = ({ spot, on }: { spot: Spot; on?: boolean }) => <button className={`round ${on ? "on" : ""}`} aria-pressed={!!on} aria-label={on ? "Hide the map" : "Show on the map"} onClick={() => go({ ...spot.w, map: on ? undefined : true })}><MapIcon size={20} /></button>;
export const ways = (lib: Library): { icon: ReactNode; name: string; n: number; go: () => void }[] => [
  { icon: <Luggage size={19} />, name: "Trips", n: lib.trips.length, go: () => go({ view: "trips" }) },
  { icon: <InboxIcon size={19} />, name: "Inbox", n: lib.inbox.length + lib.proposed.length, go: () => go({ view: "inbox" }) },
];
/** An area's own words, links and plans, above or beside what is in it. */
export function AreaAbout({ lib, area }: { lib: Library; area: Place }) {
  const links = lib.linksOf(area.id);
  return <div className="place-body area-about"><About place={area} /><MyNote lib={lib} place={area} /><Glance lib={lib} place={area} />
    {links.length > 0 && <section><h4>Links</h4><Links links={links} few={4} /></section>}<Practical lib={lib} place={area} /><PartOf lib={lib} place={area} /></div>;
}
export const hasAbout = (lib: Library, a: Place) => !!(a.summary || a.note || a.duration || a.season || a.facts || lib.linksOf(a.id).length || lib.pagesOf(a.id).length || lib.tripsOf(a).length);
export const startLevel = (lib: Library, area?: Place) => (!area || lib.children(area.id).filter(lib.isArea).length > 1 ? "areas" : "short") as "areas" | "short";
/** Places for the map: of the trip's chosen alternative, or everything under the area. */
export const mapPlaces = (lib: Library, s: Spot, option?: string) => (s.trip ? lib.placesIn(option || s.trip.id) : s.area ? [...new Set([...(lib.isArea(s.area) ? [] : [s.area]), ...lib.below(s.area.id)])] : lib.below("top"));
