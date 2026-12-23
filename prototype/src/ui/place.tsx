// The parts of a place's page. Each direction puts them in its own order and shape.
import { CalendarDays, Check, ChevronRight, ExternalLink, GitCompare, MapPin, Navigation, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { flag } from "../core/continents";
import { count, date, duration, googleMaps, googleSearch, host, km, monthSpan } from "../core/format";
import type { Library } from "../core/library";
import type { Link, Place } from "../core/model";
import { go } from "../core/nav";
import { addVisit, change, setNote, setVisited } from "../core/store";
import { CategoryIcon, linkIcon, linkKind } from "./icons";
import { Fold, Pic, RatingControl, RatingMark, Text } from "./pieces";

export function Links({ links, few = 5 }: { links: Link[]; few?: number }) {
  const [all, set] = useState(false); const shown = all ? links : links.slice(0, links.length === few + 1 ? few + 1 : few);
  return <ul className="links">{shown.map((l) => { const kind = l.kind ?? "other", I = linkIcon[kind]; return <li key={l.id}><a href={l.url} target="_blank" rel="noreferrer" className={kind}>
    <I size={17} /><span><b>{l.title ?? (kind === "other" ? host(l.url) : linkKind[kind])}</b><small>{l.title && kind !== "other" ? `${linkKind[kind]} · ` : ""}{(l.title || kind !== "other") && host(l.url)}{l.note && ` · ${l.note}`}</small></span></a></li>; })}
    {shown.length < links.length && <li><button className="plain" onClick={() => set(true)}>{links.length - shown.length} more</button></li>}</ul>;
}

export function Path({ lib, place }: { lib: Library; place: Place }) {
  const c = lib.country(place);
  return <nav className="path" aria-label="Where it is">{lib.path(place).map((p) => <button key={p.id} onClick={() => go({ area: p.id })}>{p === c && p.countryCode && <span className="flag">{flag(p.countryCode)} </span>}{p.name}</button>)}</nav>;
}
export const Kinds = ({ lib, place }: { lib: Library; place: Place }) => <span className="kinds">{(place.categoryIds ?? []).map((id) => lib.categories.get(id)!).map((c) => <span key={c.id}><CategoryIcon category={c} size={15} />{c.name}</span>)}</span>;

export function MyNote({ lib, place }: { lib: Library; place: Place }) {
  const [text, set] = useState<string>(); const conflict = lib.conflict(place.id);
  if (text !== undefined) return <form className="note-edit" onSubmit={(e) => { e.preventDefault(); setNote(place, text); set(undefined); }}>
    <textarea autoFocus value={text} rows={6} onChange={(e) => set(e.target.value)} aria-label="My note" /><div><button type="button" className="btn" onClick={() => set(undefined)}>Cancel</button><button className="btn main">Save</button></div></form>;
  return <>{conflict && <button className="ask" onClick={() => go({ view: "conflict", place: place.id })}><GitCompare size={18} /><span>This note was changed on two devices.</span><b>Choose</b></button>}
    {place.note ? <section className="mine my-note"><header><h4>My note</h4><button className="round small" aria-label="Edit my note" onClick={() => set(place.note)}><Pencil size={16} /></button></header><Text>{place.note}</Text></section>
      : <button className="add-note" onClick={() => set("")}><Pencil size={16} />Add a note</button>}</>;
}

/** Been there: one tap makes a visit without a date. Each visit can have a date and a word about it. */
export function Visits({ lib, place }: { lib: Library; place: Place }) {
  const list = lib.visitsOf(place); const [adding, setAdding] = useState(false); const [when, setWhen] = useState(""); const [what, setWhat] = useState("");
  return <section className="visits">
    <div className="visit-head">{list.length ? <span className="been"><Check size={17} strokeWidth={2.6} />{list.length > 1 ? `Visited ${list.length} times` : "Visited"}</span> : <button className="btn" onClick={() => setVisited(lib, place, true)}><Check size={17} />Visited</button>}
      {list.length > 0 && !adding && <button className="plain" onClick={() => setAdding(true)}><Plus size={16} />Another visit</button>}</div>
    {list.map((v) => { const trip = v.tripId && lib.trip(v.tripId); return (v.date || v.note || trip || list.length > 1) ? <div className="visit" key={v.id}><CalendarDays size={16} /><div><b>{date(v.date) || "Some time ago"}</b>{trip && <button className="plain" onClick={() => go({ trip: trip.id })}>{trip.name}</button>}{v.note && <Text>{v.note}</Text>}</div>
      <button className="round small" aria-label="Remove this visit" onClick={() => change("Visit removed", [["visits", v.id, { deleted: true }]])}><Trash2 size={15} /></button></div> : <button key={v.id} className="plain undo-visit" onClick={() => setVisited(lib, place, false)}>Not visited after all</button>; })}
    {adding && <form className="visit-add" onSubmit={(e) => { e.preventDefault(); addVisit(place, when, what); setAdding(false); setWhen(""); setWhat(""); }}><input type="date" aria-label="When" value={when} onChange={(e) => setWhen(e.target.value)} /><input aria-label="A word about it" placeholder="A word about it" value={what} onChange={(e) => setWhat(e.target.value)} />
      <button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button><button className="btn main">Add</button></form>}
  </section>;
}

export function Glance({ lib, place }: { lib: Library; place: Place }) {
  const s = lib.season(place), items = [[place.duration && duration(place.duration), "takes"], [place.distanceKm && km(place.distanceKm), "long"], [place.ascentM && `${place.ascentM} m`, "up"],
    [s && (monthSpan(s.months) || s.text), s?.from ? `season, as ${s.from.name}` : s?.months?.length && s.text ? s.text : "season"]].filter(([v]) => v);
  return items.length ? <dl className="glance">{items.map(([v, k]) => <div key={k as string} className={String(k).length > 60 ? "long" : ""}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null;
}

const factNames: Record<string, string> = { opening: "Open", price: "Price", booking: "Booking", access: "Access", transport: "Getting there", facilities: "Facilities" };
export function Practical({ lib, place, open }: { lib: Library; place: Place; open?: boolean }) {
  const facts = Object.entries(place.facts ?? {}), spots = (place.locations ?? []).filter((l) => l.label || l.address || (l.lat !== undefined && !lib.isArea(place)));
  if (!facts.length && !spots.length && !lib.pagesOf(place.id).length) return null;
  return <><Fold title="Practical details" open={open} count={facts.length ? facts.map(([k]) => (factNames[k] ?? k).toLowerCase()).join(", ") : undefined}>
    <dl className="facts">{facts.map(([k, f]) => <div key={k}><dt>{factNames[k] ?? k}</dt><dd><Text inline>{f.text}</Text>{(f.checkedAt || f.source) && <small>{f.checkedAt && `checked ${date(f.checkedAt)}`}{f.source && <> <a href={f.source} target="_blank" rel="noreferrer">{host(f.source)}</a></>}</small>}</dd></div>)}
      {spots.map((l, i) => <div key={i}><dt>{i ? "Also at" : "Location"}</dt><dd>{[l.label, l.address].filter(Boolean).join(", ")}{l.lat !== undefined && <small>{l.lat.toFixed(4)}, {l.lon!.toFixed(4)}{l.precision === "approximate" && " (approximate)"}</small>}</dd></div>)}</dl>
  </Fold>{lib.pagesOf(place.id).map((p) => <Fold key={p.id} title={p.title}><Text>{p.body}</Text></Fold>)}</>;
}

export function Actions({ lib, place, onMap }: { lib: Library; place: Place; onMap?: () => void }) {
  const at = lib.at(place), words = [place.name, lib.path(place).findLast((p) => lib.category(p)?.builtIn !== "group")?.name].filter(Boolean).join(", ");
  return <div className="actions"><a className="btn main" href={at ? googleMaps(at) : googleSearch(words)} target="_blank" rel="noreferrer"><Navigation size={17} />Open in Google Maps</a>
    {onMap && at && <button className="btn" onClick={onMap}><MapPin size={17} />On my map</button>}
    <a className="btn" href={`https://www.google.com/search?q=${encodeURIComponent(words)}`} target="_blank" rel="noreferrer"><Search size={17} />Search the web</a></div>;
}

export function Near({ lib, place, open }: { lib: Library; place: Place; open: (p: Place) => void }) {
  const list = lib.near(place);
  return list.length ? <section className="near"><h4>My places nearby</h4><ul>{list.map(({ place: p, km: d }) => <li key={p.id}><button onClick={() => open(p)}><Pic lib={lib} place={p} /><span><b>{p.name}</b><small>{km(d)} <RatingMark rating={lib.rating(p)} size={10} /></small></span></button></li>)}</ul></section> : null;
}
export function PartOf({ lib, place }: { lib: Library; place: Place }) {
  const also = (place.alsoIn ?? []).map((id) => lib.places.get(id)!).filter(Boolean), trips = lib.tripsOf(place);
  return also.length || trips.length ? <section className="part-of">{also.length > 0 && <p><small>Also in</small>{also.map((p) => <button key={p.id} className="chip" onClick={() => go({ area: p.id })}>{p.name}</button>)}</p>}
    {trips.length > 0 && <p><small>In trips</small>{trips.map((t) => <button key={t.id} className="chip" onClick={() => go({ trip: t.id })}>{t.name}<ChevronRight size={15} /></button>)}</p>}</section> : null;
}
export function Credit({ lib, place }: { lib: Library; place: Place }) {
  const p = lib.picturesOf(place)[0]; if (!p?.credit && !p?.licence) return null;
  return <small className="credit"><a href={p.source} target="_blank" rel="noreferrer">{p.credit || "Wikimedia Commons"}{p.licence && `, ${p.licence}`}<ExternalLink size={11} /></a></small>;
}
export const About = ({ place }: { place: Place }) => (place.summary ? <div className="about"><Text>{place.summary}</Text></div> : null);

/** All of it in the usual order: what I think first, facts after. */
export function PlaceBody({ lib, place, open, onMap }: { lib: Library; place: Place; open: (p: Place) => void; onMap?: () => void }) {
  const links = lib.linksOf(place.id), programme = links.filter((l) => l.kind === "programme"), rest = links.filter((l) => l.kind !== "programme");
  return <div className="place-body">
    <div className="verdict"><RatingControl lib={lib} place={place} /><Visits lib={lib} place={place} /></div>
    <MyNote lib={lib} place={place} /><About place={place} /><Glance lib={lib} place={place} />
    {programme.length > 0 && <Links links={programme} />}
    <Actions lib={lib} place={place} onMap={onMap} />
    {rest.length > 0 && <section><h4>Links</h4><Links links={rest} /></section>}
    <Practical lib={lib} place={place} /><PartOf lib={lib} place={place} /><Near lib={lib} place={place} open={open} /><Credit lib={lib} place={place} />
  </div>;
}
export const areaLine = (lib: Library, p: Place) => { const n = lib.below(p.id).length, v = lib.visitedBelow(p); return `${count(n)}${v ? `, ${v} visited` : ""}`; };
