// One place: what I think first, facts after. An area shows the same parts under "About".
import { CalendarDays, CircleCheck, MapPinPlus, Navigation, Pencil, Search } from "lucide-react";
import { replica } from "../app";
import { count, date, duration, googleMaps, googleSearch, host, km, monthSpan } from "../core/format";
import type { Library } from "../core/library";
import { go } from "../core/nav";
import type { Link, Place, Trip } from "../model.gen";
import { onlyVisited, setVisited } from "../sync/edits";
import { Asks } from "./asks";
import { CategoryIcon } from "./icons";
import { Fold } from "./lists";
import { Links } from "./links";
import { Pic, RatingMark, Text, useAction } from "./pieces";

type Open = (p: Place) => void;
interface One { lib: Library; place: Place }

/** The first category says what it is; the others are only "also". */
export function Kinds({ lib, place }: One) {
  const [main, ...also] = (place.categoryIds ?? []).flatMap((id) => lib.categories.get(id) ?? []), rating = lib.rating(place);
  return main || rating ? <p className="kinds">{main && <><CategoryIcon category={main} size={16} />{main.name}</>}{also.length > 0 && <small>also {also.map((c) => c.name).join(", ")}</small>}<RatingMark rating={rating} size={16} /></p> : null;
}

/** One tap makes a visit without a date, and one tap takes it back, but never a visit that says more. */
function Visits({ lib, place }: One) {
  const list = lib.visitsOf(place), { busy, run, problem } = useAction(), told = list.filter((v) => v.date || v.note || v.tripId), bare = onlyVisited(list);
  return <section className="visits"><div className="visit-head">{list.length === 0 || bare ? <button className="btn" aria-pressed={bare} disabled={busy} onClick={() => run(() => setVisited(replica, lib, place, !bare))}>{bare && <CircleCheck size={16} strokeWidth={2.2} aria-hidden />}{bare ? "Visited" : "Mark as visited"}</button>
      : <span className="been"><CircleCheck size={17} strokeWidth={2.2} aria-hidden />{list.length === 1 ? "Visited" : list.length === 2 ? "Visited twice" : `Visited ${list.length} times`}</span>}</div>{problem}
    {told.length > 0 && list.map((v) => { const trip = v.tripId ? lib.trip(v.tripId) : undefined; return <div className="visit" key={v.id}><CalendarDays size={16} /><div><b>{date(v.date) || "Some time ago"}</b>{trip && <button className="plain" onClick={() => go({ view: "trips", trip: trip.id })}>{trip.name}</button>}{v.note && <Text>{v.note}</Text>}</div></div>; })}</section>;
}

function Glance({ lib, place }: One) {
  const s = lib.season(place), when = s && (monthSpan(s.months) || s.text), said = s?.months?.length ? s.text : undefined;
  const items = [[duration(place.duration), "takes"], [place.distanceKm && km(place.distanceKm), "long"], [place.ascentM && `${place.ascentM} m`, "up"], [when, ["season", s?.from && `as ${s.from.name}`, said].filter(Boolean).join(", ")]].filter(([v]) => v);
  return items.length ? <dl className="glance">{items.map(([v, k]) => <div key={String(k)} className={String(k).length > 60 ? "long" : ""}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null;
}

function Actions({ lib, place }: One) {
  const at = lib.at(place), above = lib.path(place).findLast((p) => lib.category(p)?.builtIn !== "group"), words = [place.name, above?.name].filter(Boolean).join(", ");
  return <div className="actions"><a className="btn" href={at && !lib.isArea(place) ? googleMaps(at) : googleSearch(words)} target="_blank" rel="noreferrer"><Navigation size={17} />Open in Google Maps</a>
    <a className="btn" href={`https://www.google.com/search?q=${encodeURIComponent(words)}`} target="_blank" rel="noreferrer"><Search size={17} />Search the web</a></div>;
}

const factNames: Record<string, string> = { opening: "Open", price: "Price", booking: "Booking", access: "Access", transport: "Getting there", facilities: "Facilities" };
function Practical({ lib, place }: One) {
  const facts = Object.entries(place.facts ?? {}), spots = (place.locations ?? []).filter((l) => l.label || l.address || (l.lat != null && !lib.isArea(place))), name = (k: string) => factNames[k] ?? k;
  return <>{facts.length + spots.length > 0 && <Fold id={`${place.id}:details`} title="Practical details" count={facts.map(([k]) => name(k).toLowerCase()).join(", ") || undefined}><dl className="facts">
    {facts.map(([k, f]) => <div key={k}><dt>{name(k)}</dt><dd><Text inline>{f.text}</Text>{(f.checkedAt || f.source) && <small>{f.checkedAt && `checked ${date(f.checkedAt)} `}{f.source && (/^https?:/.test(f.source) ? <a href={f.source} target="_blank" rel="noreferrer">{host(f.source)}</a> : f.source)}</small>}</dd></div>)}
    {spots.map((l, i) => <div key={i}><dt>{i ? "Also at" : "Location"}</dt><dd>{[l.label, l.address].filter(Boolean).join(", ")}{l.lat != null && l.lon != null && <small>{l.lat.toFixed(4)}, {l.lon.toFixed(4)}{l.precision === "approximate" && " (approximate)"}</small>}</dd></div>)}</dl></Fold>}
    {lib.pagesOf(place.id).map((p) => <Fold key={p.id} id={p.id} title={p.title}><Text>{p.body ?? ""}</Text></Fold>)}</>;
}

const states = { idea: "Idea", planned: "Planned", now: "Under way", done: "Past" };
/** A trip in one line, the same everywhere: its name, its state, and when. */
export const TripRow = ({ lib, trip, grouped, last }: { lib: Library; trip: Trip; grouped?: boolean; last?: boolean }) => <button className={`trip-row ${last ? "last" : ""}`} onClick={() => go({ view: "trips", trip: trip.id })}><b>{trip.name}</b>
  <small>{[(!grouped || lib.tripState(trip) === "now") && states[lib.tripState(trip)], date(trip.date)].filter(Boolean).join(" · ")}</small></button>;

function AlsoIn({ lib, place }: One) {
  const also = (place.alsoIn ?? []).flatMap((id) => lib.places.get(id) ?? []);
  return also.length ? <p className="also-in"><small>Also in</small>{also.map((p) => <button key={p.id} className="chip" onClick={() => go({ area: p.id })}>{p.name}</button>)}</p> : null;
}
function PartOf({ lib, place }: One) {
  const trips = lib.tripsOf(place);
  return place.alsoIn?.length || trips.length ? <section className="part-of"><AlsoIn lib={lib} place={place} />
    {trips.length > 0 && <><h4>Trips</h4>{trips.map((t) => <TripRow key={t.id} lib={lib} trip={t} />)}</>}</section> : null;
}
function Near({ lib, place, open }: One & { open: Open }) {
  const list = lib.near(place);
  return list.length ? <section className="near"><h4>My places nearby</h4><ul>{list.map(({ place: p, km: d }) => <li key={p.id}><button onClick={() => open(p)}><Pic lib={lib} place={p} /><span><b>{p.name}</b><small>{km(d)} <RatingMark rating={lib.rating(p)} size={12} /></small></span></button></li>)}</ul></section> : null;
}

/** The parts that a place and an area have in common. A country can't be ticked off as visited; a park that holds places can. */
function Body({ lib, place, links }: One & { links: Link[] }) {
  const first = links.toSorted((a, b) => +(b.kind === "programme") - +(a.kind === "programme"));
  return <>{!lib.isArea(place) && <Visits lib={lib} place={place} />}
    {place.note && <section className="my-note"><h4>My note</h4><Text>{place.note}</Text></section>}
    {place.summary && <Text>{place.summary}</Text>}<Glance lib={lib} place={place} />
    {lib.category(place)?.builtIn !== "group" && <Actions lib={lib} place={place} />}
    {first.length > 0 && <section><h4>Links</h4><Links links={first} about={(l) => (l.categoryId ? lib.categories.get(l.categoryId)?.name : undefined)} /></section>}
    <Practical lib={lib} place={place} /></>;
}
/** An area's own words, links and plans. Links that stand above a group of its list aren't repeated. */
export function AreaAbout({ lib, area }: { lib: Library; area: Place }) {
  const links = lib.linksLeft(area.id), { summary, note, duration: takes, season, facts, locations } = area, own = lib.isArea(area);
  if (lib.category(area)?.builtIn === "group" && !(summary || note || takes || season || facts || locations?.length || links.length || lib.pagesOf(area.id).length)) return null;
  return <Fold id={`${area.id}:about`} title={`About ${area.name}`}><div className="place-body"><Body lib={lib} place={area} links={links} />{!own && <AlsoIn lib={lib} place={area} />}</div></Fold>;
}

export const EditButton = ({ to }: { to: Parameters<typeof go>[0] }) => <button className="btn" onClick={() => go({ view: "edit", ...to })}><Pencil size={17} />Edit</button>;

export function PlacePage({ lib, place, open }: One & { open: Open }) {
  return <article className="page place"><div className="title"><h1>{place.name}</h1><EditButton to={{ place: place.id }} /></div>
    {!!place.otherNames?.length && <p className="under">{place.otherNames.join(", ")}</p>}<Kinds lib={lib} place={place} />
    <div className="place-body"><Asks lib={lib} place={place} /><Body lib={lib} place={place} links={lib.linksOf(place.id)} /><PartOf lib={lib} place={place} /><Near lib={lib} place={place} open={open} />
      <div className="actions"><button className="btn" onClick={() => go({ view: "add", area: place.id })}><MapPinPlus size={18} />Add a place here</button></div></div></article>;
}
export const areaLine = (lib: Library, p: Place) => { const n = lib.below(p.id).length, v = lib.visitedBelow(p); return `${count(n)}${v ? `, ${v} visited` : ""}`; };
