// Map: the map never leaves the screen. Lists, places and trips are a panel beside it, or a sheet over it on the phone.
import { ChevronRight, LocateFixed } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { flag } from "../core/continents";
import { isFiltering } from "../core/library";
import { MapView } from "../map/MapView";
import { ConflictPage, Found, Inbox, useSearch } from "../ui/tasks";
import { FilterButton, FilterNote, Fold, LevelControl, Pic, useFilter, useFolding, useWide } from "../ui/pieces";
import { Kinds, Path, PlaceBody, areaLine } from "../ui/place";
import { Tree, nodes, size } from "../ui/tree";
import { TripList, TripOutline, optionsOf, tripLine, useOption } from "../ui/trip";
import { AddButton, AreaAbout, BackButton, hasAbout, mapPlaces, opener, startLevel, useSpot, ways, type DirectionProps } from "./common";

type Height = "peek" | "half" | "full";
const heights = (): Record<Height, number> => ({ peek: 148, half: Math.round(innerHeight * 0.5), full: innerHeight - 56 });

export function MapFirst({ lib, add }: DirectionProps) {
  const s = useSpot(lib), { w, area, place, trip, conflict } = s, wide = useWide(), open = opener(lib, s), filter = useFilter(), search = useSearch();
  const f = useFolding(`m:${area?.id ?? "home"}`, startLevel(lib, area) === "areas" ? "areas" : "names"); const [first] = trip ? optionsOf(lib, trip.id).filter((o) => lib.itemsOf(o.id).length) : []; const [picked, choose] = useOption(trip ?? ({ id: "" } as never)); const option = picked || first?.id;
  const [seen, setSeen] = useState<Set<string>>(), [only, setOnly] = useState(false), [height, setHeight] = useState<Height>("half"), [drag, setDrag] = useState<number>(), [width, setWidth] = useState(410);
  const home = !area && !place && !trip && w.view === "home";
  const everything = useMemo(() => mapPlaces(lib, s, option).filter((p) => lib.matches(p, filter)), [lib, area, trip, option, filter]);
  const world = useMemo(() => (home && !isFiltering(filter) ? lib.children().filter((p) => p.countryCode) : undefined), [lib, home, filter]);
  const places = useMemo(() => (world ? [] : place && !everything.includes(place) ? [...everything, place] : everything), [world, everything, place]);
  const list = useMemo(() => nodes(lib, lib.children(area?.id), filter), [lib, area, filter]);
  const visible = only && seen && !world ? places.filter((p) => seen.has(p.id)) : undefined;
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => { scroll.current?.scrollTo(0, 0); }, [area?.id, place?.id, trip?.id, w.view]);
  useEffect(() => { if (!wide && height === "peek" && (place || trip)) setHeight("half"); }, [place?.id, trip?.id]);

  // Dragging: the sheet's height on the phone, the panel's width on the tablet.
  const start = useRef({ at: 0, from: 0, moved: false });
  const grip = {
    onPointerDown: (e: PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = { at: wide ? e.clientX : e.clientY, from: wide ? width : heights()[height], moved: false }; },
    onPointerMove: (e: PointerEvent) => { if (!e.currentTarget.hasPointerCapture(e.pointerId)) return; const d = (wide ? e.clientX : -e.clientY) - (wide ? start.current.at : -start.current.at); if (Math.abs(d) > 4) start.current.moved = true; if (wide) setWidth(Math.min(innerWidth * 0.6, Math.max(320, start.current.from + d))); else setDrag(Math.min(heights().full, Math.max(110, start.current.from + d))); },
    onPointerUp: () => { if (wide) return; const h = heights(); if (!start.current.moved) setHeight(height === "half" ? "full" : "half"); else { const y = drag ?? h[height]; setHeight((Object.keys(h) as Height[]).reduce((a, b) => (Math.abs(h[b] - y) < Math.abs(h[a] - y) ? b : a))); } setDrag(undefined); },
  };
  const sheet = heights()[height], pad = wide ? { left: width + 50, top: 60, right: 60, bottom: 50 } : { left: 30, right: 30, top: 70, bottom: Math.min(sheet, heights().half) + 24 };

  const toggleSeen = !world && !place && !trip && <button className="chip" aria-pressed={only} onClick={() => setOnly(!only)}>In view{seen ? ` ${places.filter((p) => seen.has(p.id)).length}` : ""}</button>;
  const body = conflict ? <><h1 data-title>Two versions</h1><ConflictPage lib={lib} id={conflict} /></>
    : place ? <article className="m-place" key={place.id}><div className="m-head">{lib.cover(place) && <Pic lib={lib} place={place} big eager />}<div><Path lib={lib} place={place} /><h1 data-title>{place.name}</h1><Kinds lib={lib} place={place} /></div></div><PlaceBody lib={lib} place={place} open={open} /></article>
    : trip ? <><h1 data-title>{trip.name}</h1><p className="under">{tripLine(lib, trip)}</p><TripOutline lib={lib} trip={trip} style="tabs" open={open} chosen={option} choose={choose} /></>
    : w.view === "trips" ? <><h1 data-title>Trips</h1><TripList lib={lib} /></> : w.view === "inbox" ? <><h1 data-title>Inbox</h1><Inbox lib={lib} open={open} /></>
    : search.text ? <Found lib={lib} text={search.text} open={open} />
    : area ? <><div className="m-area">{lib.cover(area) && <Pic lib={lib} place={area} />}<div><Path lib={lib} place={area} /><h1 data-title>{area.name}</h1><p className="under">{areaLine(lib, area)}</p></div></div>
        <div className="m-tools"><LevelControl level={f.level} set={f.setLevel} areas={lib.children(area.id).some(lib.holds) || lib.children(area.id).length > lib.groupAbove} /></div>
        {hasAbout(lib, area) && <Fold title={`About ${area.name}`}><AreaAbout lib={lib} area={area} /></Fold>}<FilterNote shown={size(list)} />
        {visible ? (visible.length ? <Tree lib={lib} list={visible.map((p) => ({ kind: "leaf" as const, place: p }))} level={f.level} folds={f.folds} setFolds={f.setFolds} layout="rows" open={open} enter={open} /> : <p className="quiet">None of these places are in this part of the map.</p>)
          : <Tree lib={lib} list={list} level={f.level} folds={f.folds} setFolds={f.setFolds} layout="rows" open={open} enter={open} within={area.id} />}</>
    : <><div className="ways">{ways(lib).map((x) => <button key={x.name} onClick={x.go}>{x.icon}<span>{x.name}</span><i>{x.n}</i></button>)}</div><FilterNote shown={everything.length} />
        {isFiltering(filter) ? <Tree lib={lib} list={list} level="areas" folds={f.folds} setFolds={f.setFolds} layout="rows" open={open} enter={open} />
          : lib.top().map((c) => <section className="lands" key={c.name}><h4>{c.name}</h4>{c.places.map((p) => <button key={p.id} className={seen && p.countryCode && !seen.has(p.id) ? "away" : ""} onClick={() => open(p)}><span className="flag">{p.countryCode ? flag(p.countryCode) : ""}</span><span>{p.name}</span><i>{lib.below(p.id).length || ""}</i><ChevronRight size={17} /></button>)}</section>)}</>;

  return <div className={`mapfirst ${wide ? "wide" : ""}`} style={{ "--w": `${width}px`, "--h": `${drag ?? sheet}px` } as React.CSSProperties}>
    <MapView lib={lib} places={places} countries={world} selected={place?.id} routes={place ? lib.routes(place) : undefined} names={f.level === "short" || f.level === "all" || places.length < 15} pad={pad} frame={`${area?.id}${trip?.id}${option}${w.view}`} onMove={setSeen}
      onSelect={(id) => open(lib.places.get(id)!)} onEmpty={() => { if (!wide && !place) setHeight("peek"); }} />
    <div className="m-top">{!home && <BackButton lib={lib} spot={s} />}{home && search.field}{!home && toggleSeen}<span className="gap" /><FilterButton /><AddButton add={add} /></div>
    <button className="round m-here" aria-label="Where I am" onClick={() => navigator.geolocation?.getCurrentPosition((p) => (globalThis as { mapNow?: { easeTo: (o: object) => void } }).mapNow?.easeTo({ center: [p.coords.longitude, p.coords.latitude], zoom: 13 }))}><LocateFixed size={20} /></button>
    <div className={`m-panel ${drag !== undefined ? "dragging" : ""}`}><button className="grip" aria-label={wide ? "Drag to change the width" : "Drag to change the height"} {...grip}><i /></button><div className="scroll" ref={scroll}>{body}</div></div>
  </div>;
}
