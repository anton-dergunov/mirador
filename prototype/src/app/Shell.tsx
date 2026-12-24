// The whole app in one rule: the text on the left shows one thing, and the map on the right shows the same thing.
// On a narrow screen the map is above the text. The Map button hides it, and the text gets all the room.
import { ArrowLeft, ChevronLeft, ChevronRight, Luggage, Map as MapIcon, MapPin } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { flag } from "../core/continents";
import { isFiltering, type Library } from "../core/library";
import type { Place, Trip } from "../core/model";
import { back, go, goTab, tabOf, useWhere, write, type Where } from "../core/nav";
import { setPref, usePrefs } from "../core/prefs";
import { track } from "../core/split";
import { MapView, type Spot } from "../map/MapView";
import { Divider } from "../ui/divider";
import { ConflictPage } from "../ui/tasks";
import { FilterButton, Scroll, useFilter, useWide } from "../ui/pieces";
import { inTurn, nodes } from "../ui/tree";
import { optionOf } from "../ui/trip";
import { PlaceView } from "./PlaceView";
import { PlacesView } from "./PlacesView";
import { TripsView, TripView } from "./TripsView";

export interface Here { w: Where; area?: Place; place?: Place; trip?: Trip }
/** What the address means. A place that holds others opens as an area. */
function useHere(lib: Library): Here {
  const w = useWhere(), trip = w.trip ? lib.trip(w.trip) : undefined; let area = w.area ? lib.places.get(w.area) : undefined, place = w.place ? lib.places.get(w.place) : undefined;
  if (place && lib.holds(place) && w.view !== "conflict") { area = place; place = undefined; }
  if (place && !area && !trip) area = lib.parent(place);
  return { w, area, place, trip };
}
let lastOpened: string | undefined;

export function Shell({ lib }: { lib: Library }) {
  const here = useHere(lib), { w, area, place, trip } = here, wide = useWide(), prefs = usePrefs(), filter = useFilter(); const [options, setOptions] = useState<Record<string, string>>({});
  const option = trip && optionOf(lib, trip, options[trip.id]), conflict = w.view === "conflict", tab = tabOf(w), last = lastOpened;
  /** Opens a place in the list or trip it was tapped in, or an area as the new list. */
  const open = (p: Place) => { lastOpened = p.id; go(lib.holds(p) ? { area: p.id } : { area: trip ? undefined : area?.id, trip: trip?.id, place: p.id }); };
  const up = place ? { area: area?.id, trip: trip?.id } : trip ? { view: "trips" as const } : area ? { area: lib.parent(area)?.id } : {};

  const list = useMemo(() => (trip ? [] : nodes(lib, lib.children(area?.id), filter)), [lib, trip, area, filter]);
  // The places of the present page, for the map and for the previous and next one. A trip shows its chosen alternative.
  const shown = useMemo(() => (trip ? lib.placesIn(option ?? trip.id).filter((p) => !lib.isArea(p) && lib.matches(p, filter)) : inTurn(list)), [lib, trip, option, list, filter]);
  const onMap = useMemo(() => { const own = [place ?? area].filter((p): p is Place => !!p && !lib.isArea(p) && !shown.includes(p)); return [...shown, ...own]; }, [lib, shown, place, area]);
  const spots = useMemo((): Spot[] | undefined => {
    if (area || place || trip || conflict) return undefined;
    if (tab === "trips") return lib.trips.flatMap((t) => { const at = middle(lib, lib.placesIn(t.id)); return at ? [{ id: t.id, name: t.name, at, n: 0 }] : []; });
    return isFiltering(filter) ? undefined : lib.children().flatMap((p) => { const at = p.countryCode && lib.at(p); return at ? [{ id: p.id, name: p.name, at, n: lib.below(p.id).length }] : []; });
  }, [lib, area, place, trip, conflict, tab, filter]);
  const select = (id: string) => (tab === "trips" && !trip ? go({ trip: id }) : open(lib.places.get(id)!));

  const at = place ? shown.indexOf(place) : -1;
  const step = (n: number) => { const p = shown[at + n]; if (p) { lastOpened = p.id; go({ area: trip ? undefined : area?.id, trip: trip?.id, place: p.id }, "replace"); } };
  const path = place ? lib.path(place) : area ? lib.path(area) : [], key = write(w);
  const page = conflict && place ? <div className="page"><h1 data-title>Two versions</h1><ConflictPage lib={lib} id={place.id} /></div>
    : place ? <PlaceView lib={lib} place={place} open={open} />
    : trip ? <TripView lib={lib} trip={trip} open={open} chosen={option} choose={(id) => setOptions({ ...options, [trip.id]: id })} />
    : tab === "trips" ? <TripsView lib={lib} />
    : <PlacesView lib={lib} area={area} list={list} open={open} last={last} />;
  const before = useRef(false); useEffect(() => { before.current = !!place; }, [place]);
  const top = !place && !trip && !area && !conflict, unplaced = place && !lib.at(place), way = wide ? "wide" : "narrow", split = track(way, prefs.split[way]);

  return <div className={`shell ${way} ${prefs.map ? "with-map" : ""}`} style={{ "--split": split } as CSSProperties}>
    <header className="top"><nav className="tabs" aria-label="Main">
      <button aria-current={tab === "places" ? "page" : undefined} onClick={() => goTab("places")}><MapPin size={18} />Places</button><button aria-current={tab === "trips" ? "page" : undefined} onClick={() => goTab("trips")}><Luggage size={18} />Trips</button></nav>
      <span className="gap" /><FilterButton lib={lib} /><button className="bar-btn" aria-pressed={prefs.map} onClick={() => setPref("map", !prefs.map)}><MapIcon size={18} /><span>Map</span></button></header>
    <main className="text-side">
      {!top && <div className="up"><button className="round" aria-label="Back" onClick={() => back(up)}><ArrowLeft size={22} /></button>
        {trip ? <nav className="path" aria-label="Where it is"><button onClick={() => go({ view: "trips" })}>Trips</button>{place && <button onClick={() => go({ trip: trip.id })}>{trip.name}</button>}</nav>
          : <nav className="path" aria-label="Where it is">{!path.length && <button onClick={() => go({})}>Places</button>}{path.map((p) => <button key={p.id} onClick={() => go({ area: p.id })}>{p.countryCode && <span className="flag">{flag(p.countryCode)} </span>}{p.name}</button>)}</nav>}
        {place && !conflict && at >= 0 && shown.length > 1 && <span className="steps"><button className="round" aria-label="Previous place" disabled={at === 0} onClick={() => step(-1)}><ChevronLeft size={21} /></button><button className="round" aria-label="Next place" disabled={at === shown.length - 1} onClick={() => step(1)}><ChevronRight size={21} /></button></span>}</div>}
      <Scroll keep={place ? undefined : key} reveal={!place && before.current} key={place ? key : "list"}>{page}</Scroll>
    </main>
    {prefs.map && <aside className="map-side" aria-label="Map"><MapView lib={lib} places={spots ? [] : onMap} spots={spots} selected={place?.id} routes={place ? lib.routes(place) : undefined} names={onMap.length < 25} size={`${way} ${split}`} frame={`${area?.id}|${trip?.id}|${option}|${tab}|${JSON.stringify(filter)}`} onSelect={select} />
      {unplaced && <p className="no-spot">{place.name} has no location yet</p>}<Divider key={way} way={way} /></aside>}
  </div>;
}

function middle(lib: Library, places: Place[]): [number, number] | undefined {
  const all = places.flatMap((p) => lib.at(p) ?? []), mid = (k: 0 | 1) => all.filter((_, i) => i % 2 === k).sort((a, b) => a - b)[all.length >> 2];
  return all.length ? [mid(0), mid(1)] : undefined;
}
