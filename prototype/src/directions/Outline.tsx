// Outline: the whole collection is one foldable list, and reading happens beside it. After Rumbo.
import { ChevronRight, ListTree } from "lucide-react";
import { useMemo } from "react";
import { MapView } from "../map/MapView";
import { count } from "../core/format";
import { go } from "../core/nav";
import { ConflictPage, Found, Inbox, useSearch } from "../ui/tasks";
import { FilterButton, FilterNote, Fold, LevelControl, Pic, Text, useFilter, useFolding, useWide } from "../ui/pieces";
import { Kinds, Path, PlaceBody, areaLine } from "../ui/place";
import { Tree, nodes, size } from "../ui/tree";
import { TripList, TripOutline, optionsOf, tripLine, useOption } from "../ui/trip";
import { AddButton, AreaAbout, BackButton, MapButton, hasAbout, lastPlace, mapPlaces, opener, startLevel, useSpot, ways, type DirectionProps } from "./common";

export function Outline({ lib, add }: DirectionProps) {
  const s = useSpot(lib), { w, area, place, trip, conflict } = s, wide = useWide(), open = opener(lib, s), filter = useFilter(), search = useSearch();
  const f = useFolding(`o:${area?.id ?? "home"}`, startLevel(lib, area)); const [option, choose] = useOption(trip ?? ({ id: "" } as never));
  const top = useMemo(() => (area ? [{ name: "", list: nodes(lib, lib.children(area.id), filter) }] : lib.top().map((c) => ({ name: c.name, list: c.places.flatMap((p) => nodes(lib, [p], filter)) })).filter((c) => c.list.length)), [lib, area, filter]);
  const last = lastPlace(lib), shown = top.reduce((n, t) => n + size(t.list), 0), hasAreas = !area || lib.children(area.id).some(lib.holds) || lib.children(area.id).length > lib.groupAbove;
  const onMap = useMemo(() => mapPlaces(lib, s, option).filter((p) => lib.matches(p, filter)), [lib, area, trip, option, filter]);
  const tree = top.map((t) => <section className="continent" key={t.name}>{t.name && <h4>{t.name}</h4>}<Tree lib={lib} list={t.list} level={f.level} folds={f.folds} setFolds={f.setFolds} layout="rows" open={open} enter={open} selected={place?.id} within={area?.id} /></section>);

  const map = <div className="o-map"><MapView lib={lib} places={onMap} countries={!area && !trip ? lib.children().filter((p) => p.countryCode) : undefined} selected={place?.id} routes={place ? lib.routes(place) : undefined} names={onMap.length < 25} frame={`${area?.id}${trip?.id}${option}`} onSelect={(id) => go({ ...w, ...(lib.holds(lib.places.get(id)!) ? { area: id, place: undefined } : { place: id }), map: true })} />
    {place && <button className="map-card" onClick={() => go({ ...w, map: undefined })}><Pic lib={lib} place={place} /><span><b>{place.name}</b><small>{place.summary ?? lib.path(place).at(-1)?.name}</small></span><ChevronRight size={20} /></button>}</div>;

  const list = <div className="pane list"><header className="bar">{(area || trip || w.view !== "home") && <BackButton lib={lib} spot={wide ? { ...s, place: undefined } : s} />}
      {area || trip || w.view !== "home" ? <div className="bar-t">{area && <Path lib={lib} place={area} />}<h1 data-title>{trip?.name ?? area?.name ?? (w.view === "trips" ? "Trips" : "Inbox")}</h1>{trip && <small>{tripLine(lib, trip)}</small>}</div> : search.field}
      {trip && <MapButton spot={s} on={w.map} />}<AddButton add={add} /></header>
    <div className="scroll">
      {trip ? <TripOutline lib={lib} trip={trip} style="fold" open={open} chosen={option} choose={choose} />
        : w.view === "trips" ? <TripList lib={lib} /> : w.view === "inbox" ? <Inbox lib={lib} open={open} />
        : search.text && !area ? <Found lib={lib} text={search.text} open={open} />
        : <>{!area && <div className="ways">{last && <button onClick={() => go({ place: last.id })}><Pic lib={lib} place={last} /><span><small>Last opened</small>{last.name}</span></button>}{ways(lib).map((x) => <button key={x.name} onClick={x.go}>{x.icon}<span>{x.name}</span><i>{x.n}</i></button>)}</div>}
          {area && !wide && hasAbout(lib, area) && <Fold title={`About ${area.name}`} open={shown < 12}><AreaAbout lib={lib} area={area} /></Fold>}
          <FilterNote shown={shown} />{tree}</>}
    </div>
    {!trip && (area || w.view === "home") && !search.text && <footer className="tools"><LevelControl level={f.level} set={f.setLevel} areas={hasAreas} /><FilterButton /><MapButton spot={s} on={w.map} /></footer>}</div>;

  const page = conflict ? <article className="page"><h1 data-title>Two versions</h1><ConflictPage lib={lib} id={conflict} /></article>
    : place ? <article className="page" key={place.id}>{lib.cover(place) && <div className="hero"><Pic lib={lib} place={place} big eager /></div>}<Path lib={lib} place={place} /><h1 data-title>{place.name}</h1>{place.otherNames && <p className="other-names">{place.otherNames.join(", ")}</p>}<Kinds lib={lib} place={place} />
        {lib.routes(place).length > 0 && <div className="mini-map"><MapView lib={lib} places={[place]} routes={lib.routes(place)} frame={place.id} /></div>}
        <PlaceBody lib={lib} place={place} open={open} onMap={() => go({ ...w, area: area?.id, map: true })} /></article>
    : area ? <article className="page" key={area.id}>{lib.cover(area) && <div className="hero"><Pic lib={lib} place={area} big eager /></div>}<h1>{area.name}</h1><p className="under">{areaLine(lib, area)}</p><AreaAbout lib={lib} area={area} /></article>
    : trip ? <article className="page trip-side"><h1>{trip.name}</h1><p className="under">{tripLine(lib, trip)}</p><div className="mini-map tall"><MapView lib={lib} places={onMap} names frame={`${trip.id}${option}`} onSelect={(id) => open(lib.places.get(id)!)} /></div>{optionsOf(lib, trip.id).length > 1 && <p className="quiet">The map shows the places of every alternative.</p>}</article>
    : <article className="page welcome"><ListTree size={30} strokeWidth={1.4} /><h1>{count(lib.below("top").length)}</h1><p className="under">in {count(lib.children().filter((p) => p.countryCode).length, "country", "countries")}</p>{last && <button className="last" onClick={() => go({ place: last.id })}><Pic lib={lib} place={last} big /><span><small>Last opened</small><b>{last.name}</b></span></button>}{lib.conflicts[0] && <button className="ask" onClick={() => go({ view: "conflict", place: lib.conflicts[0].placeId })}><span>A note was changed on two devices.</span><b>Choose</b></button>}<Text>Fold and unfold on the left. Tap a name to read it here.</Text></article>;

  if (wide) return <div className="outline wide">{list}<div className="pane read">{w.map && !conflict ? map : <div className="scroll">{page}</div>}</div></div>;
  if (w.map && !conflict) return <div className="outline"><header className="bar"><BackButton lib={lib} spot={s} /><div className="bar-t"><h1 data-title>{trip?.name ?? area?.name ?? "Map"}</h1></div><FilterButton /><MapButton spot={s} on /></header>{map}</div>;
  if (place || conflict) return <div className="outline"><header className="bar over"><BackButton lib={lib} spot={s} /></header><div className="scroll">{page}</div></div>;
  return <div className="outline">{list}</div>;
}
