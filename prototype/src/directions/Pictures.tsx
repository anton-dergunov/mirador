// Pictures: an album. Choose by eye, then read. The page is as wide as the screen, and a place opens over it.
import { ChevronLeft, ChevronRight, Inbox as InboxIcon, Luggage, Map as MapIcon, Plus, LayoutGrid, X } from "lucide-react";
import { useEffect, useMemo } from "react";
import { flag } from "../core/continents";
import { count } from "../core/format";
import { go } from "../core/nav";
import { MapView } from "../map/MapView";
import { ConflictPage, Found, Inbox, useSearch } from "../ui/tasks";
import { FilterButton, FilterNote, Fold, LevelControl, Pic, useFilter, useFolding, useWide } from "../ui/pieces";
import { Kinds, Path, PlaceBody, areaLine } from "../ui/place";
import { Tile, Tree, nodes, size, type Node } from "../ui/tree";
import { TripList, TripOutline, tripCover, tripLine, useOption } from "../ui/trip";
import { AreaAbout, BackButton, MapButton, goBack, hasAbout, lastPlace, mapPlaces, opener, useSpot, type DirectionProps } from "./common";

const order = (list: Node[]): string[] => list.flatMap((n) => (n.kind === "leaf" ? [n.place.id] : order(n.kids)));

export function Pictures({ lib, add }: DirectionProps) {
  const s = useSpot(lib), { w, area, place, trip, conflict } = s, wide = useWide(), open = opener(lib, s), filter = useFilter(), search = useSearch();
  const f = useFolding(`p:${area?.id ?? "home"}`, area && lib.below(area.id).length > 60 ? "names" : "short"); const [option, choose] = useOption(trip ?? ({ id: "" } as never));
  const list = useMemo(() => (area ? nodes(lib, lib.children(area.id), filter) : []), [lib, area, filter]);
  const onMap = useMemo(() => mapPlaces(lib, s, option).filter((p) => lib.matches(p, filter)), [lib, area, trip, option, filter]);
  const season = useMemo(() => lib.below("top").filter(lib.inSeason), [lib]), last = lastPlace(lib), next = lib.trips.filter((t) => tripCover(lib, t)).toSorted((a, b) => ["now", "planned", "idea", "done"].indexOf(lib.tripState(a)) - ["now", "planned", "idea", "done"].indexOf(lib.tripState(b)))[0] as (typeof lib.trips)[0] | undefined;
  const all = useMemo(() => (trip ? lib.placesIn(trip.id).filter((p) => !lib.holds(p)).map((p) => p.id) : order(list)), [list, trip]), at = place ? all.indexOf(place.id) : -1;
  const step = (n: number) => { const id = all[at + n]; if (id) go({ ...w, area: trip ? undefined : area?.id, place: id }, "replace"); };
  useEffect(() => { if (!place) return; const k = (e: KeyboardEvent) => { if ((e.target as Element).matches("input, textarea")) return; if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); if (e.key === "Escape") goBack(lib, s); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); });

  const map = <MapView lib={lib} places={onMap} countries={!area && !trip ? lib.children().filter((p) => p.countryCode) : undefined} selected={place?.id} names={onMap.length < 25} frame={`${area?.id}${trip?.id}${option}`} onSelect={(id) => (lib.holds(lib.places.get(id)!) ? go({ area: id, map: true }) : go({ ...w, area: area?.id, place: id }))} />;
  const treeProps = { lib, level: f.level, folds: f.folds, setFolds: f.setFolds, layout: "tiles" as const, open, enter: open, selected: place?.id, within: area?.id };

  const home = <><div className="p-top">{search.field}<FilterButton /></div>
    {search.text ? <Found lib={lib} text={search.text} open={open} /> : <>
      <div className="feature">{next && tripCover(lib, next) && <button className="banner" onClick={() => go({ trip: next.id })}><Pic lib={lib} place={tripCover(lib, next)!} big eager /><span><small>{tripLine(lib, next)}</small><b>{next.name}</b></span></button>}
        {last && <button className="banner" onClick={() => go({ place: last.id })}><Pic lib={lib} place={last} big eager /><span><small>Last opened</small><b>{last.name}</b></span></button>}</div>
      {season.length > 0 && <section><h2>In season now</h2><div className="shelf">{season.map((p) => <Tile key={p.id} {...treeProps} list={[]} level="names" place={p} />)}</div></section>}
      {lib.top().map((c) => <section key={c.name}><h2>{c.name}</h2><div className="covers">{c.places.filter((p) => !filter || lib.below(p.id).some((x) => lib.matches(x, filter)) || lib.matches(p, filter)).map((p) => <button key={p.id} className="cover" onClick={() => open(p)}><Pic lib={lib} place={p} big={lib.below(p.id).length > 20} /><span className="name">{p.countryCode && lib.cover(p) && <i className="flag">{flag(p.countryCode)}</i>}{p.name}</span>{lib.holds(p) && <span className="line">{areaLine(lib, p)}</span>}</button>)}</div></section>)}</>}</>;

  const areaPage = area && <><div className="p-hero">{lib.cover(area) && <Pic lib={lib} place={area} big eager />}<div><Path lib={lib} place={area} /><h1 data-title>{area.name}</h1><p>{areaLine(lib, area)}</p></div></div>
    <div className="p-tools"><LevelControl level={f.level} set={f.setLevel} areas={false} /><FilterButton /><MapButton spot={s} on={w.map} /></div>
    {hasAbout(lib, area) && <Fold title={`About ${area.name}`} open={!!(area.summary || area.note)}><AreaAbout lib={lib} area={area} /></Fold>}<FilterNote shown={size(list)} /><Tree {...treeProps} list={list} /></>;
  const tripPage = trip && <><div className="p-hero">{tripCover(lib, trip) && <Pic lib={lib} place={tripCover(lib, trip)!} big eager />}<div><h1 data-title>{trip.name}</h1><p>{tripLine(lib, trip)}</p></div></div><div className="p-tools for-trip"><MapButton spot={s} on={w.map} /></div><TripOutline lib={lib} trip={trip} style="cards" open={open} chosen={option} choose={choose} /></>;
  const main = conflict ? <div className="narrow"><h1 data-title>Two versions</h1><ConflictPage lib={lib} id={conflict} /></div> : trip ? tripPage : area ? areaPage : w.view === "trips" ? <div className="narrow"><h1 data-title>Trips</h1><TripList lib={lib} /></div> : w.view === "inbox" ? <div className="narrow"><h1 data-title>Inbox</h1><Inbox lib={lib} open={open} /></div> : home;

  const tab = (icon: React.ReactNode, name: string, on: boolean, act: () => void, n = 0) => <button aria-current={on ? "page" : undefined} onClick={act}>{icon}<span>{name}</span>{n > 0 && <i>{n}</i>}</button>;
  const nav = <nav className="p-nav" aria-label="Main">{tab(<LayoutGrid size={21} />, "Places", w.view === "home" && !trip && !(w.map && !area), () => go({}))}{tab(<MapIcon size={21} />, "Map", !!w.map && !area && !trip, () => go({ map: true }))}{tab(<Plus size={24} />, "Add", false, add)}{tab(<Luggage size={21} />, "Trips", w.view === "trips" || !!trip, () => go({ view: "trips" }))}{tab(<InboxIcon size={21} />, "Inbox", w.view === "inbox", () => go({ view: "inbox" }), lib.inbox.length + lib.proposed.length)}</nav>;

  const pics = place ? lib.picturesOf(place) : [];
  const over = place && !conflict && <div className="p-over" role="dialog" aria-label={place.name} key={place.id}>
    <div className={`p-pic ${pics.length || lib.at(place) ? "" : "empty"}`}>{pics.length || !lib.at(place) ? <Pic lib={lib} place={place} big eager /> : <MapView lib={lib} places={[place]} routes={lib.routes(place)} names frame={place.id} />}
      <button className="round close" aria-label="Close" onClick={() => goBack(lib, s)}><X size={22} /></button>
      {at >= 0 && all.length > 1 && <div className="steps"><button className="round" aria-label="Previous" disabled={at === 0} onClick={() => step(-1)}><ChevronLeft size={22} /></button><span>{at + 1} of {count(all.length, "", "").trim()}</span><button className="round" aria-label="Next" disabled={at === all.length - 1} onClick={() => step(1)}><ChevronRight size={22} /></button></div>}</div>
    <div className="p-read"><Path lib={lib} place={place} /><h1 data-title>{place.name}</h1>{place.otherNames && <p className="other-names">{place.otherNames.join(", ")}</p>}<Kinds lib={lib} place={place} />
      {pics.length > 0 && lib.routes(place).length > 0 && <div className="mini-map"><MapView lib={lib} places={[place]} routes={lib.routes(place)} frame={place.id} /></div>}
      <PlaceBody lib={lib} place={place} open={open} onMap={() => go({ area: area?.id, trip: trip?.id, map: true })} /></div></div>;

  const split = !!w.map && !conflict && w.view === "home";
  return <div className={`pictures ${wide ? "wide" : ""} ${split ? "split" : ""}`}>
    {(!place || wide || conflict) && <>{(wide || !split || !area) && nav}{(area || trip || conflict) && <span className="p-back"><BackButton lib={lib} spot={{ ...s, place: undefined }} /></span>}
      {split && !wide ? <div className="p-map">{map}{(area || trip) && <h1 className="p-map-name" data-title>{trip?.name ?? area?.name}</h1>}{(area || trip) && <span className="p-map-off"><MapButton spot={s} on /></span>}</div> : <div className="p-main"><div className="scroll" key={`${area?.id}${trip?.id}${w.view}`}>{main}</div>{split && <div className="p-map">{map}</div>}</div>}</>}
    {over}</div>;
}
