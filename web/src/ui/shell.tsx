// The whole app in one rule: the text shows one thing, and the map beside it shows the same thing.
// On a narrow screen the map is above the text. The Map button hides it, and the text gets all the room.
import { ArrowLeft, FolderInput, Luggage, Map as MapIcon, MapPin, Settings } from "lucide-react";
import { Component, lazy, Suspense, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { replica, useLibrary, useStatus, useWaiting } from "../app";
import { flag } from "../core/continents";
import { isFiltering, type Library } from "../core/library";
import { back, go, goTab, tabOf, useWhere, write, type Where } from "../core/nav";
import { useOnlineMap } from "../core/online-map";
import { usePosition } from "../core/position";
import { setPref, useLook, usePrefs } from "../core/prefs";
import { track } from "../core/split";
import type { Bounds, Spot } from "../map/MapView";
import type { Place } from "../model.gen";
import { useUpdateReady } from "../pwa";
import { Divider } from "./divider";
import { AddPage } from "./add";
import { edit, useEdited, useFields } from "./fields/part";
import { MoveSheet } from "./fields/place";
import { FilterButton, useFilter, useSearch, useWide } from "./lists";
import { NearPage } from "./near";
import { PlacePage } from "./place";
import { Add, InViewPage, PlacesPage, ProgrammesPage, ProposedPage, RejectedPage, TripsPage, type Found } from "./places";
import { QuestionPage } from "./question";
import { SettingsPage } from "./settings";
import { SignIn } from "./signin";
import { Toast } from "./toast";
import { inTurn, nodes } from "./tree";

// The map is large, so the text never waits for it.
const MapView = lazy(() => import("../map/MapView"));
/** Whatever goes wrong on the map, the text stays. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  render() { return this.state.failed ? <p className="no-spot">The map can't be shown now.</p> : this.props.children; }
}

const scrolled = new Map<string, number>();
/** A page that scrolls. With `keep` it comes back where it was left; `reveal` also makes sure that the last opened place is in sight. */
function Scroll({ keep, reveal, children }: { keep?: string; reveal?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ref.current!.scrollTop = (keep && scrolled.get(keep)) || 0; if (reveal) ref.current!.querySelector(".last")?.scrollIntoView({ block: "nearest" }); }, [keep]);
  return <div className="scroll" ref={ref} onScroll={(e) => { if (keep) scrolled.set(keep, e.currentTarget.scrollTop); }}>{children}</div>;
}

/** What the address means. A place that holds others opens as an area, and a place without a list has that of its own area. */
function here(lib: Library, w: Where) {
  let area = w.area ? lib.places.get(w.area) : undefined, place = w.place ? lib.places.get(w.place) : undefined;
  const gone = !!(w.place && !place) || !!(w.area && !area && !place);
  if (place && lib.holds(place)) { area = place; place = undefined; }
  if (place && !area) area = lib.parent(place);
  return { area, place, gone, trip: w.trip ? lib.trip(w.trip) : undefined };
}
function middle(lib: Library, places: Place[]): [number, number] | undefined {
  const all = places.flatMap((p) => { const at = lib.at(p); return at ? [at] : []; }), mid = (k: 0 | 1) => all.map((x) => x[k]).sort((a, b) => a - b)[all.length >> 1];
  return all.length ? [mid(0), mid(1)] : undefined;
}
let lastOpened: string | undefined;
const nothing: Place[] = [];
const inside = (at: [number, number] | undefined, b: Bounds) => !!at && at[1] >= b[1] && at[1] <= b[3] && (b[0] <= b[2] ? at[0] >= b[0] && at[0] <= b[2] : at[0] >= b[0] || at[0] <= b[2]);

export function Shell() {
  const lib = useLibrary(), w = useWhere(), { view } = w, near = view === "near", { area, place, trip, gone } = here(lib, near ? { view } : w), tab = tabOf(w), key = write(w);
  const status = useStatus(), waiting = useWaiting().length, ready = useUpdateReady(), prefs = usePrefs(), look = useLook(), wide = useWide(), filter = useFilter(), text = useDeferredValue(useSearch().trim());
  const online = useOnlineMap(), position = usePosition();
  const browsing = tab === "trips" || view === "home" || view === "programmes" || view === "proposed" || near, listing = browsing && tab === "places" && view === "home", searching = listing && !area && !place && !!text;
  /** Near a chosen place, or near me. */
  const centre = near && w.place ? lib.places.get(w.place) : undefined, from = centre ? lib.at(centre) : near ? position?.at : undefined;
  const nearby = useMemo(() => (from ? lib.nearTo(from, { filter, exclude: centre?.id }) : []), [lib, from?.[0], from?.[1], filter, centre]);
  useEffect(() => { const name = (place ?? area ?? trip)?.name; document.title = name ? `${name} · Mirador` : "Mirador"; }, [place, area, trip]);

  const list = useMemo(() => (listing ? nodes(lib, area?.id, filter) : []), [lib, listing, area, filter]);
  const found = useMemo((): Found | undefined => (searching ? { text, hits: lib.search(text).filter((h) => !isFiltering(filter) || lib.matches(h.place, filter)), trips: lib.searchTrips(text) } : undefined), [lib, searching, text, filter]);
  const programmes = useMemo(() => (view === "programmes" ? lib.programmes(area).map((g) => ({ ...g, places: g.places.filter((x) => lib.matches(x.place, filter)) })).filter((g) => g.places.length) : []), [lib, view, area, filter]);
  const proposed = useMemo(() => (view === "proposed" ? lib.proposed(area).filter((p) => lib.matches(p, filter)) : nothing), [lib, view, area, filter]);
  // The places of the present page, for the map.
  const shown = useMemo(() => (near ? nearby.map((x) => x.place) : found ? found.hits.map((h) => h.place) : tab === "trips" ? (trip ? lib.placesIn(trip.id) : nothing) : view === "programmes" ? programmes.flatMap((g) => g.places.map((x) => x.place)) : view === "proposed" ? proposed : inTurn(list)), [lib, near, nearby, found, tab, trip, view, programmes, proposed, list]);
  const onMap = useMemo(() => { const all = shown.filter((p) => !lib.isArea(p)), own = place ?? area ?? centre; return own && !lib.isArea(own) && !all.includes(own) ? [...all, own] : all; }, [lib, shown, place, area]);
  /** The first page shows countries, and the trips where they go, each as one disc. */
  const spots = useMemo((): Spot[] | undefined => {
    if (tab === "trips") return trip ? undefined : lib.trips.flatMap((t) => { const at = middle(lib, lib.placesIn(t.id)); return at ? [{ id: t.id, name: t.name, at, n: 0 }] : []; });
    if (area || place || found || view !== "home" || isFiltering(filter)) return undefined;
    return lib.children().flatMap((p) => { const below = lib.below(p.id), at = p.countryCode && (lib.at(p) ?? middle(lib, below)); return at ? [{ id: p.id, name: p.name, at, n: below.length }] : []; });
  }, [lib, tab, trip, area, place, found, view, filter]);

  // After the map was moved by hand, the list can follow it (D60). Another page starts with the whole list again.
  const frame = [tab, view, area?.id, trip?.id, centre?.id, near && !centre && !!position, JSON.stringify(filter), found?.text].join("|");
  const [inView, setInView] = useState<Bounds>(), [only, setOnly] = useState(false);
  useEffect(() => { setInView(undefined); setOnly(false); }, [frame]);
  const moved = (b?: Bounds) => { setInView(b); if (!b) setOnly(false); };
  const following = only && inView && !place && !spots ? inView : undefined;

  // Editing ends with the page.
  const edited = useEdited(), fields = useFields(), target = place ?? area, [moving, setMoving] = useState(false);
  useEffect(() => { if (edited && target?.id !== edited) edit(undefined); setMoving(false); }, [target?.id]);

  const before = useRef(false); useEffect(() => { before.current = !!place; }, [place]);
  if (!replica.meta.token && !replica.meta.lastSync) return <SignIn />;

  /** Opens a place in the list it was tapped in, or an area as the new list. */
  const open = (p: Place) => { lastOpened = p.id; go(lib.holds(p) ? { area: p.id } : { area: listing && shown.includes(p) ? area?.id : undefined, place: p.id }); };
  const select = (id: string) => { if (tab === "trips" && !trip) return go({ view: "trips", trip: id }); const p = lib.places.get(id); if (p) open(p); };

  const above = area && !place ? lib.parent(area) : area;
  const up: Partial<Where> = near ? (centre ? { place: centre.id } : {}) : place?.state === "rejected" ? { view: "rejected" } : (place ?? area)?.state === "proposed" && view === "home" ? { view: "proposed" } : view === "add" ? { area: w.area, place: w.place } : view === "programmes" || view === "proposed" ? { area: w.area } : view === "home" && above ? { area: above.id } : {};
  const top = tab === "trips" || (view === "home" && !w.area && !w.place), path = view !== "home" && view !== "programmes" && view !== "proposed" ? [] : place ? lib.path(place) : area ? (view === "programmes" || view === "proposed" ? [...lib.path(area), area] : lib.path(area)) : [];
  const page = view === "settings" ? <SettingsPage lib={lib} /> : view === "question" ? <QuestionPage lib={lib} id={w.question ?? ""} key={w.question} />
    : tab === "trips" ? <TripsPage lib={lib} chosen={trip} /> : gone ? <div className="page"><p className="quiet">This place isn't there any more.</p></div>
    : near ? <NearPage lib={lib} centre={centre} list={following ? nearby.filter((x) => inside(lib.at(x.place), following)) : nearby} open={open} last={lastOpened} />
    : following ? <InViewPage lib={lib} list={onMap.filter((p) => p !== (place ?? area) && inside(lib.at(p), following))} open={open} last={lastOpened} />
    : view === "add" ? <AddPage lib={lib} area={area} from={place} key={key} /> : view === "rejected" ? <RejectedPage lib={lib} open={open} last={lastOpened} />
    : view === "proposed" ? <ProposedPage lib={lib} area={area} list={proposed} open={open} last={lastOpened} />
    : view === "programmes" ? <ProgrammesPage lib={lib} area={area} list={programmes} open={open} last={lastOpened} />
    : place ? <PlacePage lib={lib} place={place} open={open} /> : <PlacesPage lib={lib} area={area} list={list} found={found} open={open} last={lastOpened} />;

  const attention = lib.questions.length + replica.refused().length > 0 || ready || ["signedOut", "outdated", "replaced"].includes(status.state);
  const says = ["Settings and sync", waiting > 0 && `${waiting} waiting to be sent`, attention && "something to decide"].filter(Boolean).join(", ");
  const withMap = prefs.map && browsing && (wide || !(edited || fields)),      // On a phone the field and the keyboard need the room.
    way = wide ? "wide" : "narrow", split = track(way, prefs.split[way]), unplaced = place && !lib.at(place), leaf = !!place && browsing, keep = leaf ? undefined : tab === "trips" ? "trips" : key;
  return <div className={`shell ${way} ${withMap ? "with-map" : ""}`} style={{ "--split": split } as CSSProperties}>
    <header className="top"><nav className="tabs" aria-label="Main">
      <button aria-current={tab === "places" && view !== "settings" && view !== "question" ? "page" : undefined} onClick={() => goTab("places")}><MapPin size={18} />Places</button><button aria-current={tab === "trips" ? "page" : undefined} onClick={() => goTab("trips")}><Luggage size={18} />Trips</button></nav>
      <span className="gap" />{browsing && <>{tab === "places" && <FilterButton lib={lib} />}<button className="bar-btn" aria-label="Map" aria-pressed={prefs.map} onClick={() => setPref("map", !prefs.map)}><MapIcon size={18} /><span>Map</span></button></>}
      <button className={`round ${view === "settings" ? "on" : ""}`} aria-label={says} title={says} onClick={() => go({ view: "settings" })}><Settings size={21} />{waiting > 0 && <i className="waits">{waiting}</i>}{attention && <i className="dot" />}</button></header>
    <main className="text-side">
      {!top && <div className="up"><button className="round" aria-label="Back" onClick={() => back(up)}><ArrowLeft size={22} /></button>
        <nav className="path" aria-label="Where it is">{browsing && !path.length && <button onClick={() => go({})}>Places</button>}{path.map((p) => <button key={p.id} onClick={() => go({ area: p.id })}>{p.countryCode && <span className="flag">{flag(p.countryCode)} </span>}{p.name}</button>)}</nav>
        {target && view === "home" && <span className="steps"><button className="round" aria-label="Move to another area" title="Move to another area" onClick={() => setMoving(true)}><FolderInput size={20} /></button><Add area={area} place={place} /></span>}</div>}
      {moving && target && <MoveSheet lib={lib} place={target} close={() => setMoving(false)} />}
      <Scroll keep={keep} reveal={!leaf && before.current} key={leaf || !browsing ? key : "list"}>{page}</Scroll></main>
    {withMap && <aside className="map-side" aria-label="Map"><Guard><Suspense fallback={<div className="map" />}><MapView lib={lib} places={spots ? nothing : onMap} spots={spots} selected={place?.id} names={onMap.length < 25} look={look} size={`${way} ${split}`} frame={frame} onSelect={select}
      service={prefs.service === "protomaps" && !online.key ? "openfreemap" : prefs.service} mapKey={online.key} northUp={prefs.northUp} me={near && !centre ? position?.at : undefined} onMoved={moved} /></Suspense></Guard>
      {inView && !spots && !place && tab === "places" && <button className="on-map" aria-pressed={only} onClick={() => setOnly(!only)}>{only ? "Show all" : "Only what is on the map"}</button>}
      {unplaced && <p className="no-spot">{place.name} has no location yet</p>}<Divider key={way} way={way} /></aside>}
    <Toast />
  </div>;
}
