// One place: what I think first, facts after. An area shows the same parts under "About". Each part can turn into its field.
import { Check, Navigation, Pencil, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { siGooglemaps } from "simple-icons";      // CC0 1.0
import { replica } from "../app";
import { flag } from "../core/continents";
import { count, date, duration, googleDirections, googleMaps, googleSearch, host, km, monthSpan } from "../core/format";
import type { Library } from "../core/library";
import { timesIn, tripDate } from "../core/trip";
import { besideLine } from "../core/route";
import { back, go } from "../core/nav";
import type { Link, Page, Place, Trip } from "../model.gen";
import { accept, editRecord, insideCount, removePlace, skip } from "../sync/edits";
import { Asks } from "./asks";
import { Box, useDraft } from "./fields/draft";
import { AlsoInField, CategoriesField, CountryField, DurationField, FactField, factNames, LinkField, LocationField, NumberField, PageField, put, SeasonField } from "./fields/place";
import { Editable, EditButton, More, Part, usePage } from "./fields/part";
import { LookupField } from "./fields/lookup";
import { LineField, Lines, TextField } from "./fields/text";
import { Visits } from "./fields/visits";
import { CategoryIcon } from "./icons";
import { Fold } from "./lists";
import { Links } from "./links";
import { PictureField } from "./fields/picture";
import { isWay, RouteSection, useBeside } from "./route";
import { inNumbers } from "./tree";
import { AddToTrip } from "./trip-add";
import { headingsOf, Hero, Pic, RatingMark, ReadByModel, Stars, Text, unformatted, useAction } from "./pieces";

type Open = (p: Place) => void;
interface One { lib: Library; place: Place }

/** The first category says what it is; the others are only "also". */
export function Kinds({ lib, place }: One) {
  const [main, ...also] = (place.categoryIds ?? []).flatMap((id) => lib.categories.get(id) ?? []);
  return <div className="kinds"><Part id="categories" label="categories" empty={!main} className="kind" field={(close) => <CategoriesField lib={lib} place={place} close={close} />}>{main && <span className="kind-in"><CategoryIcon category={main} size={16} />{main.name}{also.length > 0 && <small>also {also.map((c) => c.name).join(", ")}</small>}</span>}</Part>
    {(!lib.isArea(place) || place.rating) && <Stars value={lib.rating(place)} set={(r) => void editRecord(replica, "places", place.id, { rating: r ?? null }, place.name)} size={19} />}</div>;
}

/** My own words. They can always be written, without the Edit button. */
export function OwnNote({ lib, text, write }: { lib: Library; text?: string | null; write: (now: string | null, was: string | null) => Promise<unknown> }) {
  const { opened, open, close } = usePage();
  if (opened.includes("own:note")) return <section className="my-note writing"><TextField lib={lib} label="My note" start={text ?? ""} close={() => close("own:note")} write={write} /></section>;
  if (!text) return <button className="add-note" onClick={() => open("own:note")}><Pencil size={16} />Add a note</button>;
  return <section className="my-note"><header><h4>My note</h4><button className="round small" aria-label="Edit my note" onClick={() => open("own:note")}><Pencil size={16} /></button></header><Text>{text}</Text></section>;
}
const MyNote = ({ lib, place }: One) => <OwnNote lib={lib} text={place.note} write={(now, was) => put(place, "note", now, was)} />;

function Glance({ lib, place }: One) {
  const s = lib.season(place), when = s && (monthSpan(s.months) || s.text), said = s?.months?.length ? s.text : undefined, { on, opened } = usePage(), f = { lib, place };
  const word = ["season", s?.from && `as ${s.from.name}`, said].filter(Boolean).join(", "), item = (v?: string, k: ReactNode = "") => <><dt>{k}</dt><dd>{v}</dd></>;
  if (!(place.duration || place.distanceKm || place.ascentM || when) && !(on && ["duration", "distance", "ascent", "season"].some((x) => opened.includes(x)))) return null;
  return <dl className="glance"><Part id="duration" label="how long it takes" className="one" empty={!place.duration} field={(close) => <DurationField {...f} close={close} />}>{item(duration(place.duration), <>takes{place.duration?.byModel && <ReadByModel />}</>)}</Part>
    <Part id="distance" label="distance" className="one" empty={!place.distanceKm} field={(close) => <NumberField {...f} close={close} field="distanceKm" label="Distance" unit="km" />}>{item(place.distanceKm ? km(place.distanceKm) : "", "long")}</Part>
    <Part id="ascent" label="ascent" className="one" empty={!place.ascentM} field={(close) => <NumberField {...f} close={close} field="ascentM" label="Ascent" unit="m up" />}>{item(`${place.ascentM} m`, "up")}</Part>
    <Part id="season" label="season" className={`one ${word.length > 60 ? "long" : ""}`} empty={!when} field={(close) => <SeasonField {...f} close={close} />}>{item(when ?? "", word)}</Part></dl>;
}

/** Out of the way as two icons. The map gets the exact position, or the name of an area. */
function Actions({ lib, place }: One) {
  const at = lib.at(place), words = lib.named(place);
  return <div className="out"><a className="round lined" aria-label="Open in Google Maps" title="Open in Google Maps" href={at && !lib.isArea(place) ? googleMaps(at) : googleSearch(words)} target="_blank" rel="noreferrer"><svg width={18} height={18} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={siGooglemaps.path} /></svg></a>
    {at && !lib.isArea(place) && <a className="round lined" aria-label="Directions in Google Maps" title="Directions in Google Maps" href={googleDirections(at)} target="_blank" rel="noreferrer"><Navigation size={18} /></a>}
    <a className="round lined" aria-label="Search the web" title="Search the web" href={`https://www.google.com/search?q=${encodeURIComponent(words)}`} target="_blank" rel="noreferrer"><Search size={18} /></a><AddToTrip lib={lib} place={place} /></div>;
}

/** The first long text of a walk or a trail is its guide, and stands open. Other texts are folded, as on any other page. */
const guideOf = (lib: Library, place: Place): Page | undefined => (!lib.holds(place) && isWay(lib, place) ? lib.pagesOf(place.id)[0] : undefined);
const PageLine = ({ page }: { page: Page }) => <div className="page-line"><b>{page.title}</b><small>{unformatted((page.body ?? "").split("\n").find((x) => x.trim()) ?? "")}</small></div>;
/** It comes last, so that nothing short has to be looked for below a long text. */
function Guide({ lib, place }: One) {
  const { on } = usePage(), page = guideOf(lib, place), box = useRef<HTMLDivElement>(null), body = page?.body ?? "", parts = useMemo(() => headingsOf(body), [body]); if (!page) return null;
  return <section className="guide"><Part id={`page:${page.id}`} label={page.title} field={(close) => <PageField lib={lib} place={place} close={close} page={page} />}>{on ? <PageLine page={page} /> : <><h2>{page.title}</h2>
    {parts.length > 0 && <nav className="chips" aria-label="Contents">{parts.map((h, i) => <button key={i} className="chip" onClick={() => h.find(box.current!)?.scrollIntoView({ block: "start" })}>{h.name}</button>)}</nav>}<div ref={box}><Text>{body}</Text></div></>}</Part></section>;
}

/** Opening times, prices and the like, and longer texts: only when there are some. */
function Practical({ lib, place }: One) {
  const { on, opened } = usePage(), facts = Object.entries(place.facts ?? {}), name = (k: string) => factNames[k] ?? k, f = { lib, place }, adding = opened.includes("new:fact"), guide = guideOf(lib, place);
  return <>{(facts.length > 0 || adding) && <Fold id="details" title="Practical details" held={on || adding} count={facts.map(([k]) => name(k).toLowerCase()).join(", ") || undefined}><dl className="facts">
    {facts.map(([k, x]) => <Part key={k} id={`fact:${k}`} label={name(k)} className="one" field={(close) => <FactField {...f} close={close} name={k} />}><dt>{name(k)}</dt><dd><Text inline>{x.text}</Text>{(x.checkedAt || x.source) && <small>{x.checkedAt && `${x.byModel ? "looked up" : "checked"} ${date(x.checkedAt)} `}{x.source && (/^https?:/.test(x.source) ? <a href={x.source} target="_blank" rel="noreferrer">{host(x.source)}</a> : x.source)}</small>}{x.byModel && <ReadByModel />}</dd></Part>)}
    <Part id="new:fact" label="practical detail" empty field={(close) => <FactField {...f} close={close} />} /></dl></Fold>}
    {lib.pagesOf(place.id).filter((p) => p !== guide).map((p) => <Part key={p.id} id={`page:${p.id}`} label={p.title} field={(close) => <PageField {...f} close={close} page={p} />}>{on ? <PageLine page={p} /> : <Fold id={p.id} title={p.title}><Text>{p.body ?? ""}</Text></Fold>}</Part>)}
    <Part id="new:page" label="text" empty field={(close) => <PageField {...f} close={close} />} /></>;
}
/** Where it is, in words. The numbers help nobody who reads, so they are only in the field. */
function Where({ lib, place }: One) {
  const { on, opened } = usePage(), f = { lib, place }, spots = (place.locations ?? []).map((l, i) => ({ i, words: [l.label, l.address].filter(Boolean).join(", "), rough: l.precision === "approximate" })).filter((x) => on || x.words);
  if (!spots.length && !opened.includes("new:location")) return null;
  return <section className="where"><h4>{spots.length > 1 ? "Locations" : "Location"}</h4>{spots.map(({ i, words, rough }) => <Part key={i} id={`location:${i}`} label="location" className="one" field={(close) => <LocationField {...f} close={close} index={i} />}><p>{words || "On the map"}{rough && <small> (approximate)</small>}</p></Part>)}
    <Part id="new:location" label="location" empty field={(close) => <LocationField {...f} close={close} />} /></section>;
}

export const states = { idea: "Idea", planned: "Planned", now: "Under way", done: "Past" };
/** A trip in one line, the same everywhere: its name, its state, and when. */
export const TripRow = ({ lib, trip, grouped, of, last }: { lib: Library; trip: Trip; grouped?: boolean; /** The area whose page it stands on: then it says when the trip was there. */ of?: Place; last?: boolean }) => { const there = of && timesIn(lib, trip, of); return <button className={`trip-row ${last ? "last" : ""}`} onClick={() => go({ view: "trips", trip: trip.id })}><b>{trip.name}</b>
  <small>{[(!grouped || lib.tripState(trip) === "now") && (trip.outcome === "dropped" ? "Didn't happen" : states[lib.tripState(trip)]), there ? there.map(date).join(", ") : date(tripDate(lib, trip))].filter(Boolean).join(" · ")}</small></button>; };

/** Where else it is listed. The path above the title says where it is at home. */
function Listed({ lib, place }: One) {
  const also = (place.alsoIn ?? []).flatMap((id) => lib.places.get(id) ?? []), { opened } = usePage(); if (!also.length && !opened.includes("also")) return null;
  return <section className="listed"><Part id="also" label="also shown in" empty={!also.length} field={(close) => <AlsoInField lib={lib} place={place} close={close} />}><p className="also-in"><small>Also in</small>{also.map((p) => <button key={p.id} className="chip" onClick={() => go({ area: p.id })}>{p.name}</button>)}</p></Part></section>;
}
function PartOf({ lib, place }: One) {
  const trips = lib.tripsOf(place);
  return trips.length ? <section className="part-of"><h4>Trips</h4>{trips.map((t) => <TripRow key={t.id} lib={lib} trip={t} />)}</section> : null;
}
/** Along a route they stand in the order in which one passes them; otherwise the nearest come first. */
const FIRST = 12;
function Near({ lib, place, open }: One & { open: Open }) {
  const along = useBeside(lib, place), [all, showAll] = useState(false), list = along.length ? along.map((x) => ({ place: x.place, where: besideLine(x) })) : lib.near(place).map((x) => ({ place: x.place, where: km(x.km) }));
  return list.length ? <Fold id="near" title={along.length ? "My places near the route" : "My places nearby"} count={list.length}><ul className={`near ${along.length ? "along" : ""}`}>{(all ? list : list.slice(0, FIRST)).map(({ place: p, where }) => <li key={p.id}><button onClick={() => open(p)}><Pic lib={lib} place={p} /><span><b>{p.name}</b><small>{where} <RatingMark rating={lib.rating(p)} size={12} /></small></span></button></li>)}</ul>
    {!all && list.length > FIRST && <button className="quiet-btn all-near" onClick={() => showAll(true)}>Show all {list.length}</button>}
    <button className="quiet-btn all-near" onClick={() => go({ view: "near", place: place.id })}>All nearby, on the map</button></Fold> : null;
}

/** The links that stand here. Those about a category that the list shows as a group stand above that group, and are edited there. */
export function LinkList({ lib, place, links }: One & { links: Link[] }) {
  const { on, opened } = usePage(), about = (l: Link) => (l.categoryId ? lib.categories.get(l.categoryId)?.name : undefined), adding = opened.includes("new:link");
  if (!links.length && !adding) return null;
  return <Fold id="links" title="Links" start held={on || adding}><Links links={links.toSorted((a, b) => +(b.kind === "programme") - +(a.kind === "programme"))} about={about} of={{ lib, place }} />
    <Part id="new:link" label="link" empty field={(close) => <LinkField lib={lib} place={place} close={close} />} /></Fold>;
}

/** Deleting, at the very end of a page that is being edited, and only after a question. */
export function Ending({ lib, place }: One) {
  const { on } = usePage(), [asked, ask] = useState(false), { busy, run, problem } = useAction(); if (!on) return null;
  const held = insideCount(replica, place.id), end = () => run(async () => { await removePlace(replica, place); go(place.parentId ? { area: place.parentId } : {}, "replace"); });
  if (!asked) return <div className="ending"><button className="btn" onClick={() => ask(true)}><Trash2 size={17} />Delete this {lib.isArea(place) ? "area" : "place"}</button></div>;
  return <div className="sure"><p><b>Delete {place.name}?</b> {held > 0 && `${count(held)} in it ${held === 1 ? "moves" : "move"} to ${lib.parent(place)?.name ?? "the top level"}. `}It can be brought back with Undo.</p>{problem}
    <div className="actions"><button className="btn main" disabled={busy} onClick={end}>Delete</button><button className="btn" onClick={() => ask(false)}>Keep it</button></div></div>;
}
function ReasonField({ place, close }: { place: Place; close: () => void }) {
  const draft = useDraft(place.stateReason ?? "", (now, was) => put(place, "stateReason", now.trim() || null, was || null));
  return <Box label="Why it was rejected" draft={draft} close={close}><Lines label="Why it was rejected" value={draft.value} set={draft.set} focus /></Box>;
}
/** Something an agent suggested. Deciding leads back to the list, where it was left. */
export function Proposal({ lib, place }: One) {
  const { busy, run, problem } = useAction(); if (place.state !== "proposed") return null;
  const inside = lib.proposed(place).length, above = lib.path(place).filter((p) => p.state).map((p) => p.name);
  const decide = async (work: () => Promise<unknown>) => { if (await run(work)) back(place.parentId ? { area: place.parentId } : {}); };
  return <section className="rejected-note"><p><b>Proposed.</b> {place.stateReason}</p>
    {above.length > 0 && <p className="quiet small">Accepting it also adds {above.join(", ")}.</p>}{inside > 0 && <p className="quiet small">{inside} more {inside === 1 ? "is" : "are"} proposed inside it. Skipping it skips {inside === 1 ? "that one" : "them"} too.</p>}{problem}
    <div className="actions"><button className="btn main" disabled={busy} onClick={() => void decide(() => accept(replica, lib, place))}><Check size={17} />Accept</button><button className="btn" disabled={busy} onClick={() => void decide(() => skip(replica, lib, place))}><X size={17} />Skip</button></div></section>;
}
export function Rejected({ lib, place }: One) {
  const { busy, run, problem } = useAction(), { open, opened } = usePage(); if (place.state !== "rejected") return null;
  return <section className="rejected-note"><p><b>Rejected.</b> {!opened.includes("own:why") && place.stateReason}</p><Part id="own:why" label="reason" empty field={(close) => <ReasonField place={place} close={close} />} />{problem}
    <div className="actions"><button className="btn" disabled={busy} onClick={() => run(() => accept(replica, lib, place, "restored"))}><RotateCcw size={17} />Restore</button>{!opened.includes("own:why") && <button className="plain" onClick={() => open("own:why")}>{place.stateReason ? "Change the reason" : "Add a reason"}</button>}</div></section>;
}

/** The parts that a place and an area have in common. A country can't be ticked off as visited; a park that holds places can. */
function Body({ lib, place, links }: One & { links: Link[] }) {
  const kind = lib.category(place)?.builtIn;
  const empty: [boolean, string, string][] = [[!lib.isArea(place), "lookup", "Look up details"], [!lib.cover(place), "picture", "Picture"], [!place.otherNames?.length, "names", "Other names"], [!place.categoryIds?.length, "categories", "Category"], [!place.summary, "summary", "Description"], [true, "new:link", "Link"], [!place.season && !lib.season(place), "season", "Season"], [!place.duration, "duration", "How long"],
    [!place.distanceKm, "distance", "Distance"], [!place.ascentM, "ascent", "Ascent"], [!lib.isArea(place), "new:route", lib.routes(place).length ? "Another route" : "Route"], [true, "new:location", place.locations?.length ? "Another location" : "Location"], [true, "new:fact", "Practical detail"], [true, "new:page", "Long text"], [!place.alsoIn?.length, "also", "Also in another area"], [kind === "country" && !place.countryCode, "country", "Country code"]];
  return <>{!lib.isArea(place) ? <Visits lib={lib} place={place} end={<Actions lib={lib} place={place} />} /> : kind !== "group" && <Actions lib={lib} place={place} />}<MyNote lib={lib} place={place} />
    <Part id="summary" label="description" empty={!place.summary} field={(close) => <TextField lib={lib} label="Description" start={place.summary ?? ""} close={close} write={(now, was) => put(place, "summary", now, was)} />}><section><h4>Description</h4><Text>{place.summary ?? ""}</Text></section></Part><Glance lib={lib} place={place} />
    {!lib.isArea(place) && <RouteSection lib={lib} place={place} />}
    <LinkList lib={lib} place={place} links={links} /><Practical lib={lib} place={place} /><Where lib={lib} place={place} /><Listed lib={lib} place={place} />
    {!lib.isArea(place) && <Part id="lookup" label="details looked up" empty field={(close) => <LookupField lib={lib} place={place} close={close} />} />}<More items={empty.flatMap(([on, id, label]): [string, string][] => (on ? [[id, label]] : []))} /></>;
}
/** An area's own words, links and plans. Links that stand above a group of its list aren't repeated. */
export function AreaAbout({ lib, area }: { lib: Library; area: Place }) {
  const links = lib.linksLeft(area.id), { summary, note, duration: takes, season, facts, locations } = area, { on, opened } = usePage(), body = <div className="place-body"><Body lib={lib} place={area} links={links} /></div>;
  if (on || opened.length) return <section className="about-open">{body}</section>;
  if (lib.category(area)?.builtIn === "group" && !(summary || note || takes || season || facts || locations?.length || links.length || lib.pagesOf(area.id).length)) return null;
  return <Fold id={`${area.id}:about`} title="About">{body}</Fold>;
}

/** The picture on top, which a tap opens in full size, or changes while the page is edited. */
export const Cover = ({ lib, place }: One) => <Part id="picture" label="picture" className="hero-part" empty={!lib.cover(place)} field={(close) => <PictureField lib={lib} place={place} close={close} />}><Hero lib={lib} place={place} /></Part>;

/** The name, with what else it is called. */
export function Title({ lib, place }: One) {
  const code = place.countryCode && flag(place.countryCode), names = place.otherNames ?? [], { on } = usePage();
  return <><div className="title"><Part id="name" label="name" className="name-part" field={(close) => <LineField label="Name" start={place.name} required="It needs a name." close={close} write={(now, was) => put(place, "name", now, was)} />}><h1>{code && lib.holds(place) && <span className="flag">{code} </span>}{place.name}</h1></Part><EditButton id={place.id} /></div>
    <Part id="names" label="other names" className="names" empty={!names.length} field={(close) => <NamesField place={place} close={close} />}><p className="under">{names.join(", ")}</p></Part>
    <Part id="country" label="country code" empty={!place.countryCode || !on} field={(close) => <CountryField lib={lib} place={place} close={close} />}><p className="under">Country code {place.countryCode}</p></Part></>;
}
function NamesField({ place, close }: { place: Place; close: () => void }) {
  const list = (s: string) => [...new Set(s.split("\n").map((x) => x.trim()).filter(Boolean))], draft = useDraft((place.otherNames ?? []).join("\n"), (now, was) => put(place, "otherNames", list(now), list(was)));
  return <Box label="Other names" draft={draft} close={close}><p className="quiet small">One on each line: the official name, the local one, a former one. Search finds them all.</p><Lines label="Other names" value={draft.value} set={draft.set} focus /></Box>;
}

export function PlacePage({ lib, place, open }: One & { open: Open }) {
  return <Editable id={place.id} key={place.id}><article className="page place"><Cover lib={lib} place={place} /><Title lib={lib} place={place} /><Kinds lib={lib} place={place} />
    <div className="place-body"><Proposal lib={lib} place={place} /><Rejected lib={lib} place={place} /><Asks lib={lib} place={place} /><Body lib={lib} place={place} links={lib.linksOf(place.id)} /><PartOf lib={lib} place={place} /><Near lib={lib} place={place} open={open} /><Guide lib={lib} place={place} /><Ending lib={lib} place={place} /></div></article></Editable>;
}
export const areaLine = (lib: Library, p: Place) => { const v = lib.visitedBelow(p); return `${inNumbers(lib.counts(p.id), count)}${v ? `, ${v} visited` : ""}`; };
