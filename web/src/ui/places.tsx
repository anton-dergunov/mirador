// The lists: all countries, what is in one area, what a search found, what is on, and the trips.
import { CalendarDays, CircleSlash, Images, Lightbulb, LocateFixed, Plus } from "lucide-react";
import { useEffect, useRef } from "react";
import { continentOf } from "../core/continents";
import { allOpen, allShut } from "../core/fold";
import { count } from "../core/format";
import { isFiltering, type Hit, type Library, type Programmes } from "../core/library";
import { go } from "../core/nav";
import { usePrefs } from "../core/prefs";
import { orderPlace } from "../sync/edits";
import type { Place, Trip } from "../model.gen";
import { replica } from "../app";
import { Asks } from "./asks";
import { carry } from "./carrying";
import { FilterNote, ListTools, SearchField, useFilter, useFolding } from "./lists";
import { Links } from "./links";
import { Editable, usePage } from "./fields/part";
import { AreaAbout, areaLine, Cover, Ending, Kinds, Proposal, Title, TripRow } from "./place";
import { inTurn, Row, size, Tree, type Node } from "./tree";

export const pathLine = (lib: Library, p: Place) => lib.path(p).map((x) => x.name).join(" › ");
/** Adding starts in the area that is open. From a place it starts in the area of that place. */
export const Add = ({ area, place }: { area?: Place; place?: Place }) => <button className="round" aria-label="Add a place" title="Add a place" onClick={() => go({ view: "add", area: place ? place.parentId ?? undefined : area?.id, place: place?.id })}><Plus size={22} /></button>;
/** Shown only where there is a programme to look at. */
function WhatsOn({ lib, area }: { lib: Library; area?: Place }) {
  const n = lib.programmes(area).reduce((sum, g) => sum + g.places.length, 0);
  return n ? <button className="quiet-btn" onClick={() => go({ view: "programmes", area: area?.id })} title={`What's on at ${count(n)}`}><CalendarDays size={17} />What's on ({n})</button> : null;
}

export interface Found { text: string; hits: Hit[]; trips: Trip[] }
const MOST = 100;
function Results({ lib, found, open, last }: { lib: Library; found: Found; open: (p: Place) => void; last?: string }) {
  const { hits, trips, text } = found;
  return <><FilterNote lib={lib} shown={hits.length} />
    <div className="rows found">{hits.slice(0, MOST).map(({ place, where, text }) => <Row key={place.id} lib={lib} place={place} open={open} last={last} line={pathLine(lib, place) || lib.category(place)?.name} found={text && `${where}: ${text}`} />)}</div>
    {hits.length > MOST && <p className="quiet">The first {MOST} of {hits.length}. Another word narrows it down.</p>}
    {trips.length > 0 && <section className="trips-here"><h4>Trips</h4>{trips.map((t) => <TripRow key={t.id} lib={lib} trip={t} />)}</section>}
    {!hits.length && !trips.length && <p className="quiet">Nothing found for “{text}”.</p>}
    <button className="quiet-btn add-found" onClick={() => { carry(text); go({ view: "add" }); }}><Plus size={17} />Add “{text}”</button></>;
}

interface Props { lib: Library; area?: Place; list: Node[]; found?: Found; open: (p: Place) => void; last?: string }
export function PlacesPage({ lib, area, list, found, open, last }: Props) {
  const { layout } = usePrefs(), filtering = isFiltering(useFilter()), f = useFolding(area?.id ?? "top", area && !list.some((n) => n.kind === "area") ? allOpen : allShut);
  const tree = { lib, folds: f.folds, toggle: f.toggle, layout, open, last }, foldable = list.some((n) => n.kind === "group" || (n.kind === "area" && layout === "rows" && n.kids.length > 0));
  const own = area ? lib.children(area.id).filter((p) => !lib.isArea(p)) : [], grouping = area && own.length > 1 ? { area: area.id, on: lib.isGrouped(area.id, own) } : undefined;
  const above = list.length > 0 && <ListTools folds={foldable ? f.folds : undefined} setAll={f.setAll} grouping={grouping}><WhatsOn lib={lib} area={area} /></ListTools>, note = <FilterNote lib={lib} shown={inTurn(list).length || size(list)} />;
  if (!area) {
    const top = lib.top(), parts = top.map((c) => ({ ...c, list: c.places.flatMap((p) => list.filter((n) => n.kind !== "group" && n.place === p)) })).filter((c) => c.list.length), named = top.length > 1 || (!!top[0] && continentOf(top[0].places[0].countryCode) !== "Elsewhere");
    return <div className="page"><h1 className="unseen">Places</h1><div className="find">{top.length > 0 && <SearchField />}{top.length > 0 && <button className="round" aria-label="Near me" title="My places near me" onClick={() => go({ view: "near" })}><LocateFixed size={21} /></button>}<Add /></div>
      {found ? <Results lib={lib} found={found} open={open} last={last} /> : <><Proposals lib={lib} />{above}{note}
        {parts.map((c) => <section className="continent" key={c.name}>{named && <h4>{c.name}</h4>}<Tree {...tree} list={c.list} /></section>)}
        {!top.length && <p className="quiet">No places yet.</p>}<TurnedDown lib={lib} /></>}</div>;
  }
  const trips = lib.tripsOf(area);
  return <Editable id={area.id} key={area.id}><div className="page"><Cover lib={lib} place={area} /><Title lib={lib} place={area} /><AreaKinds lib={lib} area={area} /><p className="under">{areaLine(lib, area)}</p>
    <Proposal lib={lib} place={area} /><Asks lib={lib} place={area} />
    {trips.length > 0 && <section className="trips-here"><h4>Trips</h4>{trips.map((t) => <TripRow key={t.id} lib={lib} trip={t} />)}</section>}
    <Lacking lib={lib} area={area} /><AreaAbout lib={lib} area={area} /><Proposals lib={lib} area={area} />{above}{note}<Listed {...tree} list={list} area={area} />
    {!list.length && !filtering && <p className="quiet">Nothing here yet.</p>}<Ending lib={lib} place={area} /></div></Editable>;
}
/** The list of an area. While the area is edited, its own entries can be put in order. */
function Listed({ area, ...tree }: { area: Place } & Omit<Parameters<typeof Tree>[0], "order" | "within">) { const { on } = usePage(); return <Tree {...tree} within={area.id} order={on ? (...to) => orderPlace(replica, tree.lib, area, ...to) : undefined} />; }
/** The places of a list that are in view, once the map was moved by hand and "Only what is on the map" pressed (D60). */
export const InViewPage = ({ lib, list, open, last }: { lib: Library; list: Place[]; open: (p: Place) => void; last?: string }) => <div className="page in-view"><h1>On the map</h1>
  <p className="under">{list.length ? `${count(list.length)} in view. The list follows the map.` : "Nothing of this list is in view. Move the map, or show all again."}</p>
  <div className="rows found">{list.map((p) => <Row key={p.id} lib={lib} place={p} open={open} last={last} line={pathLine(lib, p) || lib.category(p)?.name} />)}</div></div>;

/** While an area is edited, the way to choosing pictures for everything in it. */
function Lacking({ lib, area }: { lib: Library; area: Place }) { const { on } = usePage(), n = on ? lib.withoutPicture(area).length : 0; return n ? <button className="quiet-btn" onClick={() => go({ view: "pictures", area: area.id })}><Images size={17} />{count(n)} here without a picture</button> : null; }

/** That a country is a country needn't be said, unless it is to be changed. */
function AreaKinds({ lib, area }: { lib: Library; area: Place }) { const { on, opened } = usePage(); return !lib.isArea(area) || on || opened.includes("categories") ? <Kinds lib={lib} place={area} /> : null; }

/** What agents suggested waits in a list of its own, with a quiet line to it only when there is something in it. */
function Proposals({ lib, area }: { lib: Library; area?: Place }) { const n = lib.proposed(area).length; return n ? <button className="quiet-btn proposals" onClick={() => go({ view: "proposed", area: area?.id })}><Lightbulb size={17} />Proposed ({n})</button> : null; }
export const ProposedPage = ({ lib, area, list, open, last }: { lib: Library; area?: Place; list: Place[]; open: (p: Place) => void; last?: string }) => <div className="page"><h1>Proposed{area && ` in ${area.name}`}</h1><p className="under">Suggested, and not in the collection yet. Open one to accept or skip it.</p>
  <FilterNote lib={lib} shown={list.length} /><div className="rows found">{list.map((p) => <Row key={p.id} lib={lib} place={p} open={open} last={last} line={[pathLine(lib, p), p.stateReason].filter(Boolean).join(" · ")} />)}</div>{!list.length && <p className="quiet">Nothing is proposed here.</p>}</div>;

/** What was rejected has its own list, and a quiet line to it only when there is something in it. */
function TurnedDown({ lib }: { lib: Library }) { const n = lib.rejected().length; return n ? <button className="quiet-btn turned-down" onClick={() => go({ view: "rejected" })}><CircleSlash size={17} />Rejected ({n})</button> : null; }
export const RejectedPage = ({ lib, open, last }: { lib: Library; open: (p: Place) => void; last?: string }) => <div className="page"><h1>Rejected</h1><p className="under">Kept with everything they have, and shown nowhere else.</p>
  <div className="rows found">{lib.rejected().map((p) => <Row key={p.id} lib={lib} place={p} open={open} last={last} line={p.stateReason || pathLine(lib, p) || undefined} />)}</div>{!lib.rejected().length && <p className="quiet">Nothing is rejected.</p>}</div>;

/** Every place with a programme, to see what is on: the link opens the programme, the name opens the place. */
export const ProgrammesPage = ({ lib, area, list, open, last }: { lib: Library; area?: Place; list: Programmes[]; open: (p: Place) => void; last?: string }) => <div className="page"><h1>What's on{area && ` in ${area.name}`}</h1>
  <FilterNote lib={lib} shown={list.reduce((n, g) => n + g.places.length, 0)} />
  {list.map((g) => <section className="programmes" key={g.area?.id ?? "none"}><h4>{g.area ? [pathLine(lib, g.area), g.area.name].filter(Boolean).join(" › ") : "Elsewhere"}</h4>
    {g.places.map(({ place, links }) => <div className="programme-of" key={place.id}><Row lib={lib} place={place} open={open} last={last} /><Links links={links} few={9} /></div>)}</section>)}
  {!list.length && <p className="quiet">No place with a programme here.</p>}</div>;

/** One line for each trip. The chosen one is marked, and the map shows its places; its own page comes in session 13. */
export function TripsPage({ lib, chosen }: { lib: Library; chosen?: Trip }) {
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => { if (chosen) page.current?.querySelector(".last")?.scrollIntoView({ block: "nearest" }); }, [chosen?.id]);
  return <div className="page" ref={page}><h1>Trips</h1>
    {lib.tripGroups().map((g) => <section className="trip-group" key={g.name}><h2>{g.name}</h2>{g.trips.map((t) => <TripRow key={t.id} lib={lib} trip={t} grouped last={t === chosen} />)}</section>)}
    {!lib.trips.length && <p className="quiet">No trips yet.</p>}</div>;
}
