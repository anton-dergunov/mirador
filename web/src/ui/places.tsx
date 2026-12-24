// Areas, places and trips, in a plain form. Session 06 brings folding, tiles, filters and search.
import { CircleCheck, GitFork, MapPinPlus, Pencil } from "lucide-react";
import { replica } from "../app";
import { continentOf, flag } from "../core/continents";
import { count, date, duration, host, monthSpan } from "../core/format";
import type { Library } from "../core/library";
import { go } from "../core/nav";
import type { Conflict, Place } from "../model.gen";
import { fieldName, setVisited } from "../sync/edits";
import { linkIcon, linkKind } from "./icons";
import { Pic, RatingMark, Text, useAction, VisitedMark } from "./pieces";
import { recordName } from "./words";

/** Questions about a place, or about something that belongs to it. */
const about = (lib: Library, p: Place): Conflict[] => lib.questions.filter((q) => q.recordId === p.id || (lib.record(q.collection, q.recordId) as { placeId?: string } | undefined)?.placeId === p.id);
export const questionLine = (lib: Library, q: Conflict) => (q.kind === "delete" ? `${recordName(lib, q.collection, q.recordId)}: delete or keep?` : `${recordName(lib, q.collection, q.recordId)}: two versions of the ${fieldName(q.field)}`);
export const Ask = ({ lib, q }: { lib: Library; q: Conflict }) => <button className="ask" onClick={() => go({ view: "question", question: q.id })}><GitFork size={19} /><span>{questionLine(lib, q)}</span><b>Choose</b></button>;
const Asks = ({ lib, place }: { lib: Library; place: Place }) => { const list = about(lib, place); return list.length ? <div className="asks">{list.map((q) => <Ask key={q.id} lib={lib} q={q} />)}</div> : null; };

function Row({ lib, place }: { lib: Library; place: Place }) {
  const holds = lib.holds(place), line = holds ? count(lib.below(place.id).length) : (place.note ?? place.summary ?? lib.category(place)?.name)?.split("\n")[0];
  return <button className="row" onClick={() => go(holds ? { area: place.id } : { place: place.id })}><Pic lib={lib} place={place} /><span className="what"><span className="name">{place.name}</span>{line && <span className="line">{line}</span>}</span>
    <span className="marks">{about(lib, place).length > 0 && <span className="asking" role="img" aria-label="Has a question"><GitFork size={16} /></span>}<RatingMark rating={lib.rating(place)} /><VisitedMark on={lib.visited(place)} /></span></button>;
}
const Rows = ({ lib, list }: { lib: Library; list: Place[] }) => <div className="rows">{list.map((p) => <Row key={p.id} lib={lib} place={p} />)}</div>;

export function PlacesPage({ lib }: { lib: Library }) {
  const top = lib.top();
  return <div className="page"><h1 className="unseen">Places</h1>
    {top.map((c) => <section className="continent" key={c.name}>{(top.length > 1 || continentOf(c.places[0].countryCode) !== "Elsewhere") && <h4>{c.name}</h4>}<Rows lib={lib} list={c.places} /></section>)}
    {!top.length && <p className="quiet">No places yet.</p>}
    <div className="actions end"><button className="btn" onClick={() => go({ view: "add" })}><MapPinPlus size={18} />Add a place</button></div></div>;
}

function Details({ lib, place }: { lib: Library; place: Place }) {
  const { note, summary, facts } = place, links = lib.linksOf(place.id), season = lib.season(place);
  const glance = [["Takes", duration(place.duration)], ["Season", season && [monthSpan(season.months), season.text].filter(Boolean).join(": ")], ["Distance", place.distanceKm && `${place.distanceKm} km`]].filter(([, v]) => v);
  return <>
    {note && <div className="my-note"><h4>My note</h4><Text>{note}</Text></div>}
    {summary && <Text>{summary}</Text>}
    {glance.length > 0 && <dl className="glance">{glance.map(([k, v]) => <div key={k as string}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    {links.length > 0 && <ul className="links">{links.map((l) => { const kind = l.kind ?? "other", I = linkIcon[kind]; return <li key={l.id}><a href={l.url} target="_blank" rel="noreferrer"><I size={18} /><span><b>{l.title ?? host(l.url)}</b><small>{linkKind[kind]}, {host(l.url)}</small></span></a></li>; })}</ul>}
    {facts && Object.keys(facts).length > 0 && <dl className="facts">{Object.entries(facts).map(([k, f]) => <div key={k}><dt>{k}</dt><dd>{f.text}</dd></div>)}</dl>}
  </>;
}

export function AreaPage({ lib, area }: { lib: Library; area: Place }) {
  return <div className="page"><div className="title"><h1>{area.countryCode && flag(area.countryCode) && <span className="flag">{flag(area.countryCode)} </span>}{area.name}</h1><button className="btn" onClick={() => go({ view: "edit", area: area.id })}><Pencil size={17} />Edit</button></div>
    <p className="under">{count(lib.below(area.id).length)}</p>
    <div className="place-body"><Asks lib={lib} place={area} /><Details lib={lib} place={area} /></div>
    <Rows lib={lib} list={lib.children(area.id)} />
    <div className="actions end"><button className="btn" onClick={() => go({ view: "add", area: area.id })}><MapPinPlus size={18} />Add a place here</button></div></div>;
}

export function PlacePage({ lib, place }: { lib: Library; place: Place }) {
  const visits = lib.visitsOf(place), { busy, run, problem } = useAction(), kinds = (place.categoryIds ?? []).flatMap((id) => lib.categories.get(id)?.name ?? []);
  return <article className="page place"><div className="title"><h1>{place.name}</h1><button className="btn" onClick={() => go({ view: "edit", place: place.id })}><Pencil size={17} />Edit</button></div>
    {!!place.otherNames?.length && <p className="under">{place.otherNames.join(", ")}</p>}
    <p className="kinds">{kinds.join(", ")}<RatingMark rating={lib.rating(place)} size={16} /></p>
    <div className="place-body"><Asks lib={lib} place={place} />
      <div className="visit-head"><button className="btn" aria-pressed={visits.length > 0} disabled={busy} onClick={() => run(() => setVisited(replica, lib, place, !visits.length))}>{visits.length > 0 && <CircleCheck size={16} strokeWidth={2.2} aria-hidden />}{visits.length ? "Visited" : "Mark as visited"}</button>
        {visits.some((v) => v.date) && <span className="quiet">{visits.flatMap((v) => (v.date ? [date(v.date)] : [])).join(", ")}</span>}</div>{problem}
      <Details lib={lib} place={place} />
      <div className="actions"><button className="btn" onClick={() => go({ view: "add", area: place.id })}><MapPinPlus size={18} />Add a place here</button></div></div></article>;
}

export const TripsPage = ({ lib }: { lib: Library }) => <div className="page"><h1>Trips</h1>
  {lib.tripGroups().map((g) => <section className="trip-group" key={g.name}><h2>{g.name}</h2>{g.trips.map((t) => <p className="trip-row" key={t.id}><b>{t.name}</b><small>{date(t.date)}</small></p>)}</section>)}
  {!lib.trips.length && <p className="quiet">No trips yet.</p>}</div>;
