// The whole app in one rule: the text shows one thing, and the map beside it shows the same thing.
// On a narrow screen the map is above the text. The Map button hides it, and the text gets all the room.
import { ArrowLeft, FolderInput, Luggage, Map as MapIcon, MapPin, Plus, Settings, X } from "lucide-react";
import { Component, lazy, Suspense, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { replica, useLibrary, useStatus, useWaiting } from "../app";
import { flag } from "../core/continents";
import { isFiltering, type Library } from "../core/library";
import { back, go, goTab, tabOf, useWhere, write, type Where } from "../core/nav";
import { usable, useOnlineMap } from "../core/online-map";
import { usePosition } from "../core/position";
import { setPref, useLook, usePrefs } from "../core/prefs";
import { track } from "../core/split";
import type { Bounds, Pins, Spot } from "../map/MapView";
import type { Place } from "../model.gen";
import { useUpdateReady } from "../pwa";
import { Divider } from "./divider";
import { AddPage } from "./add";
import { edit, openPart, useEdited, useFields } from "./fields/part";
import { MoveSheet } from "./fields/place";
import { FilterButton, showProposals, useFilter, useSearch, useWide } from "./lists";
import { NearPage } from "./near";
import { keepLink } from "./carrying";
import { KeepBar, startKeeping, type Keeping } from "./keep";
import { keeper } from "../offline";
import { useKept } from "../offline/keeper";
import { CategoriesPage } from "./categories";
import { PicturesPage } from "./pictures";
import { PlacePage } from "./place";
import { looksAt, movePin, spotOf, stopPlacing, usePicked, usePlacing, type At } from "./picking";
import { Add, InViewPage, PlacesPage, ProgrammesPage, RejectedPage, TripsPage, type Found } from "./places";
import { QuestionPage } from "./question";
import { useShownRoute, useTrails, useWholeBox } from "./route";
import { SettingsPage } from "./settings";
import { SignIn } from "./signin";
import { Toast } from "./toast";
import { inTurn, nodes } from "./tree";
import { TripPage } from "./trip";
import { inTrip, PickPage, putIn, useOffered } from "./trip-add";
import { aim, tripView, usePlans, useTarget } from "./trip-view";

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
let lastOpened: string | undefined, lastTrip: string | undefined;
const nothing: Place[] = [], nobody: Pins["results"] = [];
const inside = (at: [number, number] | undefined, b: Bounds) => !!at && at[1] >= b[1] && at[1] <= b[3] && (b[0] <= b[2] ? at[0] >= b[0] && at[0] <= b[2] : at[0] >= b[0] || at[0] <= b[2]);

export function Shell() {
  const all = useLibrary(), filter = useFilter(), some = useMemo(() => all.proposed().length > 0, [all]), lib = some && filter.proposals ? all.withProposals() : all, w = useWhere(), { view } = w, near = view === "near", { area, place, trip, gone } = here(lib, near ? { view } : w), tab = tabOf(w), step = write(w), plans = usePlans(), onTrip = useMemo(() => tripView(lib, w, plans), [lib, w.trip, w.stop, plans]), picks = !!w.pick && !!onTrip && !place, key = onTrip && !place ? `trip|${onTrip.trip.id}|${picks}` : write({ ...w, card: undefined });
  const status = useStatus(), waiting = useWaiting().length, ready = useUpdateReady(), prefs = usePrefs(), look = useLook(), wide = useWide(), text = useDeferredValue(useSearch().trim());
  // The last one was decided on: from now on there is nothing to choose.
  useEffect(() => { if (!some && filter.proposals) showProposals(filter); }, [some, filter]);
  const online = useOnlineMap(), position = usePosition();
  const browsing = tab === "trips" || view === "home" || view === "programmes" || near, listing = browsing && tab === "places" && view === "home", searching = listing && !area && !place && !!text;
  /** Near a chosen place, or near me. */
  const centre = near && w.place ? lib.places.get(w.place) : undefined, from = centre ? lib.at(centre) : near ? position?.at : undefined;
  const nearby = useMemo(() => (from ? lib.nearTo(from, { filter, exclude: centre?.id }) : []), [lib, from?.[0], from?.[1], filter, centre]);
  useEffect(() => { const name = (place ?? area ?? trip)?.name; document.title = name ? `${name} · Mirador` : "Mirador"; }, [place, area, trip]);

  const list = useMemo(() => (listing ? nodes(lib, area?.id, filter) : []), [lib, listing, area, filter]);
  const found = useMemo((): Found | undefined => (searching ? { text, hits: lib.search(text).filter((h) => !isFiltering(filter) || lib.matches(h.place, filter)), trips: lib.searchTrips(text) } : undefined), [lib, searching, text, filter]);
  const programmes = useMemo(() => (view === "programmes" ? lib.programmes(area).map((g) => ({ ...g, places: g.places.filter((x) => lib.matches(x.place, filter)) })).filter((g) => g.places.length) : []), [lib, view, area, filter]);
  const choices = useOffered(lib, onTrip, picks, filter);
  // The places of the present page, for the map.
  const shown = useMemo(() => (near ? nearby.map((x) => x.place) : found ? found.hits.map((h) => h.place) : tab === "trips" ? (picks ? choices.map((x) => x.place) : onTrip?.places ?? nothing) : view === "programmes" ? programmes.flatMap((g) => g.places.map((x) => x.place)) : view === "add" ? (area ? lib.below(area.id) : nothing) : inTurn(list)), [lib, area, near, nearby, found, tab, onTrip, picks, choices, view, programmes, list]);
  const onMap = useMemo(() => { const all = shown.filter((p) => !lib.isArea(p)), own = place ?? area ?? centre; return own && !lib.isArea(own) && !all.includes(own) ? [...all, own] : all; }, [lib, shown, place, area]);
  /** The first page shows countries, and the trips where they go, each as one disc. */
  const spots = useMemo((): Spot[] | undefined => {
    if (tab === "trips") return trip ? undefined : lib.trips.flatMap((t) => { const at = lib.middle(lib.placesIn(t.id)); return at ? [{ id: t.id, name: t.name, at, n: 0 }] : []; });
    if (area || place || found || view !== "home" || isFiltering(filter)) return undefined;
    return lib.children().flatMap((p) => { const at = p.countryCode && (lib.at(p) ?? lib.middle(lib.below(p.id))); return at ? [{ id: p.id, name: p.name, at, n: lib.counts(p.id).count }] : []; });
  }, [lib, tab, trip, area, place, found, view, filter]);
  const countries = useMemo(() => (spots && tab === "places" ? lib.children().flatMap((p) => p.countryCode ?? []).sort() : undefined), [lib, spots, tab]);

  // After the map was moved by hand, the list can follow it (D60). Another page starts with the whole list again.
  const frame = [tab, view, tab === "places" && area?.id, trip?.id, onTrip?.stop?.item.id, onTrip?.plan, picks, centre?.id, near && !centre && !!position, JSON.stringify(filter), found?.text].join("|");
  const [inView, setInView] = useState<Bounds>(), [only, setOnly] = useState(false);
  // Settings and back is no other page: the map is then where it was, and so is the list.
  const framed = useRef(frame); useEffect(() => { if (!(browsing || (view === "add" && wide)) || framed.current === frame) return; framed.current = frame; setInView(undefined); setOnly(false); }, [frame]);
  const moved = (b?: Bounds) => { setInView(b); if (!b) setOnly(false); };
  const following = only && inView && !place && !spots ? inView : undefined;

  const route = useShownRoute(lib, browsing ? place : undefined), wholeRoute = useWholeBox(route);
  // Beside an open route the others would only confuse.
  const trails = useTrails(lib, spots || (place && lib.routes(place).length) ? nothing : onMap);

  // Editing ends with the page.
  const edited = useEdited(), fields = useFields(), target = place ?? area ?? trip, [moving, setMoving] = useState(false);
  useEffect(() => { if (edited && target?.id !== edited) edit(undefined); setMoving(false); }, [target?.id]);

  // A field about a location shares its results and its pin with the map. Without one, a long press on an empty spot offers to add a place there.
  const adding = view === "add", picked = usePicked(), placing = usePlacing(), [spot, setSpot] = useState<At>(), offered = browsing && tab === "places" && !picked ? spot : undefined;
  useEffect(() => { setSpot(undefined); }, [frame, place?.id, !!picked]);
  useEffect(() => { if (!adding) keepLink(undefined); if (!adding && !picks) aim(undefined); }, [adding, picks]);
  // A pin that was tapped while places are chosen for a trip: the map asks whether it goes in.
  const aimed = useTarget(), [tapped, tap] = useState<string>(), wanted = picks && tapped ? shown.find((p) => p.id === tapped) : undefined, there = wanted && onTrip && inTrip(lib, onTrip, wanted); useEffect(() => { tap(undefined); }, [frame]);
  const pins = useMemo((): Pins | undefined => (picked ? { results: placing ? nobody : picked.results, at: placing ? placing.at : picked.at, close: looksAt(picked).pin, placing: !!placing, choose: (id) => { const f = picked.results.find((x) => x.id === id); if (f) picked.choose(f); } } : offered ? { results: nobody, at: offered } : undefined), [picked, placing, offered]);
  useEffect(() => { if (!placing) return; const key = (e: KeyboardEvent) => { if (e.key === "Escape") stopPlacing(); }; addEventListener("keydown", key); return () => removeEventListener("keydown", key); }, [!placing]);

  // A part of the map is being chosen, to be kept on this device. Another page ends it.
  const [keeping, setKeeping] = useState<Keeping>(), stored = useKept(keeper), kept = useMemo(() => stored.rows.flatMap((r) => (r.box ? [r.box] : [])), [stored.rows.length]);
  useEffect(() => { setKeeping(undefined); }, [key]);
  useEffect(() => { if (!keeping) return; const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setKeeping(undefined); }; addEventListener("keydown", esc); return () => removeEventListener("keydown", esc); }, [!keeping]);

  useEffect(() => { if (trip) lastTrip = trip.id; }, [trip]);
  const before = useRef(false); useEffect(() => { before.current = !!place; }, [place]);
  if (!replica.meta.token && !replica.meta.lastSync) return <SignIn />;

  /** Opens a place in the list it was tapped in, or an area as the new list. */
  const open = (p: Place) => { lastOpened = p.id; go(trip && !lib.holds(p) ? { view: "trips", trip: trip.id, stop: w.stop, place: p.id } : lib.holds(p) ? { area: p.id } : { area: listing && shown.includes(p) ? area?.id : undefined, place: p.id }); };
  const select = (id: string) => { if (tab === "trips" && !trip) return go({ view: "trips", trip: id }); if (trip && lib.item(id)) return go({ view: "trips", trip: trip.id, stop: id }); if (picks) return tap(id); const p = lib.places.get(id); if (p) open(p); };

  const above = area && !place ? lib.parent(area) : area;
  const up: Partial<Where> = tab === "trips" ? { view: "trips", trip: place || picks || w.stop ? w.trip : undefined, stop: place || picks ? w.stop : undefined } : view === "categories" || view === "small-pictures" || (view === "pictures" && !w.area) ? { view: "settings" } : view === "pictures" ? { area: w.area } : near ? (centre ? { place: centre.id } : {}) : place?.state === "rejected" ? { view: "rejected" } : view === "add" ? { area: w.area, place: w.place } : view === "programmes" ? { area: w.area } : view === "home" && above ? { area: above.id } : {};
  const top = (tab === "trips" && !w.trip) || (view === "home" && !w.area && !w.place), path = view !== "home" && view !== "programmes" ? [] : place ? lib.path(place) : area ? (view === "programmes" ? [...lib.path(area), area] : lib.path(area)) : [];
  const page = view === "settings" ? <SettingsPage lib={all} /> : view === "categories" ? <CategoriesPage lib={lib} /> : view === "pictures" || view === "small-pictures" ? <PicturesPage lib={all} area={area} small={view === "small-pictures"} key={view} /> : view === "question" ? <QuestionPage lib={lib} id={w.question ?? ""} key={w.question} />
    : tab === "trips" && !w.trip ? <TripsPage lib={lib} last={lastTrip} /> : tab === "trips" && !onTrip ? <div className="page"><p className="quiet">This trip isn't there any more.</p></div> : tab === "trips" && !gone ? place ? <PlacePage lib={all} place={place} open={open} /> : picks ? <PickPage lib={lib} view={onTrip!} offered={choices} open={open} last={lastOpened} /> : <TripPage lib={lib} view={onTrip!} open={open} last={lastOpened} /> : gone ? <div className="page"><p className="quiet">This place isn't there any more.</p></div>
    : near ? <NearPage lib={lib} centre={centre} list={following ? nearby.filter((x) => inside(lib.at(x.place), following)) : nearby} open={open} last={lastOpened} />
    : following ? <InViewPage lib={lib} list={onMap.filter((p) => p !== (place ?? area) && inside(lib.at(p), following))} open={open} last={lastOpened} />
    : view === "add" ? <AddPage lib={all} area={area} from={place} spot={w.at} open={open} key={key} /> : view === "rejected" ? <RejectedPage lib={lib} open={open} last={lastOpened} />
    : view === "programmes" ? <ProgrammesPage lib={lib} area={area} list={programmes} open={open} last={lastOpened} />
    : place ? <PlacePage lib={all} place={place} open={open} /> : <PlacesPage lib={lib} area={area} list={list} found={found} open={open} last={lastOpened} />;

  const attention = lib.questions.length + replica.refused().length > 0 || ready || ["signedOut", "outdated", "replaced"].includes(status.state);
  const says = ["Settings and sync", waiting > 0 && `${waiting} waiting to be sent`, attention && "something to decide"].filter(Boolean).join(", ");
  // On a phone the field and the keyboard need the room, except while a spot is picked: then the map has all of it.
  const withMap = !!placing || !!keeping || (prefs.map && (browsing ? wide || !(edited || fields) : adding && wide)),
    way = wide ? "wide" : "narrow", split = track(way, prefs.split[way]), unplaced = browsing && place && !lib.at(place) && !picked ? place : undefined, leaf = !!place && browsing, keep = leaf ? undefined : onTrip ? key : tab === "trips" ? "trips" : step;
  return <div className={`shell ${way} ${withMap ? "with-map" : ""} ${placing || keeping ? "placing" : ""}`} style={{ "--split": split } as CSSProperties}>
    <header className="top"><nav className="tabs" aria-label="Main">
      <button aria-current={tab === "places" && !["settings", "question", "categories", "pictures", "small-pictures"].includes(view) ? "page" : undefined} onClick={() => goTab("places")}><MapPin size={18} />Places</button><button aria-current={tab === "trips" ? "page" : undefined} onClick={() => goTab("trips")}><Luggage size={18} />Trips</button></nav>
      <span className="gap" />{(browsing || (adding && wide)) && <>{browsing && (tab === "places" || picks) && <FilterButton lib={lib} />}<button className="bar-btn" aria-label="Map" aria-pressed={prefs.map} onClick={() => setPref("map", !prefs.map)}><MapIcon size={18} /><span>Map</span></button></>}
      <button className={`round ${view === "settings" || view === "categories" ? "on" : ""}`} aria-label={says} title={says} onClick={() => go({ view: "settings" })}><Settings size={21} />{waiting > 0 && <i className="waits">{waiting}</i>}{attention && <i className="dot" />}</button></header>
    <main className="text-side" inert={(!!placing || !!keeping) && !wide}>
      {!top && <div className="up"><button className="round" aria-label="Back" onClick={() => back(up)}><ArrowLeft size={22} /></button>
        <nav className="path" aria-label="Where it is">{tab === "trips" ? <><button onClick={() => go({ view: "trips" })}>Trips</button>{trip && (place || picks) && <button onClick={() => go({ view: "trips", trip: trip.id, stop: w.stop })}>{trip.name}</button>}</> : browsing && !path.length && <button onClick={() => go({})}>Places</button>}{path.map((p) => <button key={p.id} onClick={() => go({ area: p.id })}>{p.countryCode && <span className="flag">{flag(p.countryCode)} </span>}{p.name}</button>)}</nav>
        {target && view === "home" && <span className="steps"><button className="round" aria-label="Move to another area" title="Move to another area" onClick={() => setMoving(true)}><FolderInput size={20} /></button><Add area={area} place={place} /></span>}</div>}
      {moving && target && target !== trip && <MoveSheet lib={all} place={target} close={() => setMoving(false)} />}
      <Scroll keep={keep} reveal={!leaf && before.current} key={leaf || !browsing || onTrip ? key : "list"}>{page}</Scroll></main>
    {withMap && <aside className="map-side" aria-label="Map"><Guard><Suspense fallback={<div className="map" />}><MapView lib={lib} places={spots ? nothing : onMap} spots={spots} area={tab === "places" && !near ? area : undefined} countries={countries} tint={prefs.tint} selected={place?.id} names={onMap.length < 25} journey={place || picks ? undefined : onTrip?.journey} faint={place || picks ? undefined : onTrip?.faint} look={look} size={`${way} ${split}`} box={keeping?.box} kept={kept} onBox={(box) => setKeeping((k) => k && { ...k, box })} onKeep={(view) => setKeeping(startKeeping(lib, place ? undefined : area, !!inView, view, place && wholeRoute && { name: place.name, box: wholeRoute }))} frame={keeping ? `keeping|${frame}` : picked ? `${frame}|${looksAt(picked).frame}|${!!placing}` : frame} onSelect={select} pins={pins} route={route} trails={trails}
      onPin={(at) => (placing ? movePin(at) : picked ? picked.set(at) : browsing && tab === "places" && setSpot(at))} onMiss={() => { setSpot(undefined); tap(undefined); }}
      service={usable(prefs.service, online.key)} mapKey={online.key} northUp={prefs.northUp} storedOnly={prefs.storedOnly} me={near && !centre ? position?.at : undefined} onMoved={moved} /></Suspense></Guard>
      {inView && !keeping && !spots && !place && !picked && !offered && tab === "places" && <button className="on-map" aria-pressed={only} onClick={() => setOnly(!only)}>{only ? "Show all" : "Only what is on the map"}</button>}
      {keeping ? <KeepBar keeping={keeping} change={setKeeping} close={() => setKeeping(undefined)} /> : placing ? <div className="map-bar"><p>Tap the spot, or drag the pin.</p><button className="btn main" disabled={!placing.at} onClick={() => { picked?.set(placing.at!); stopPlacing(); }}>Use this spot</button><button className="btn" onClick={stopPlacing}>Cancel</button></div>
        : wanted && onTrip ? <div className="map-bar"><p><b>{wanted.name}</b></p><button className="btn main" disabled={!!there} onClick={() => void putIn(lib, onTrip, aimed, wanted)}>{there ? "In this trip" : <><Plus size={18} />Add</>}</button><button className="btn" onClick={() => open(wanted)}>Open</button><button className="round" aria-label="Close" onClick={() => tap(undefined)}><X size={20} /></button></div>
        : offered ? <div className="map-bar"><button className="btn main" onClick={() => go({ view: "add", area: area?.id, at: spotOf(offered) })}><Plus size={18} />Add a place here</button><button className="round" aria-label="Take the pin away" title="Take the pin away" onClick={() => setSpot(undefined)}><X size={20} /></button></div>
        : unplaced && !route && <div className="no-spot"><span>{unplaced.name} has no location yet</span><button className="btn" onClick={() => openPart(unplaced.id, unplaced.locations?.length ? "location:0" : "new:location")}>Set the location</button></div>}<Divider key={way} way={way} /></aside>}
    <Toast />
  </div>;
}
