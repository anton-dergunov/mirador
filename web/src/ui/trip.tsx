// A trip: its stops with their nights, and what is to be seen from each, with a tick for what was done. The map beside it shows
// the same: all stops, or the places of the open one. Only the name is needed; everything else is there when it is of use.
import { ArrowRight, BedDouble, Check, CheckCheck, CirclePlus, MapPin, Minus, Pencil, Plus, Split, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { replica } from "../app";
import { flag } from "../core/continents";
import { count, date, duration } from "../core/format";
import type { Library } from "../core/library";
import { go } from "../core/nav";
import { daysIn, groupsOf, linesIn, nightsOf, nightsPlanned, plansOf, sectionsOf, tripDate, type Group as Lines, type Stop } from "../core/trip";
import type { Place, Trip, TripItem, Visit } from "../model.gen";
import { removeOps } from "../sync/edits";
import { addStop, editItem, keepPlan, lineName, moveItem, orderStops, removePlan, tickItems, untick, visitsFrom } from "../sync/trips";
import { carry } from "./carrying";
import { PlacePicker } from "./fields/area";
import { Choices } from "./fields/draft";
import { edit, Editable, EditButton, More, Part, usePage } from "./fields/part";
import { PageField } from "./fields/place";
import { LineField } from "./fields/text";
import { DayField, groupName, LineItemField, PlanField, putTrip, spotOf, StopField, timeText, WhenField } from "./fields/trip";
import { VisitField } from "./fields/visits";
import { ways } from "./icons";
import { Fold, lasting } from "./lists";
import { Ordered, OrderedGroups } from "./order";
import { Pic, RatingMark, Text, useAction } from "./pieces";
import { LinkList, OwnNote, states } from "./place";
import { Before } from "./prepare";
import { aim, choosePlan, type TripView } from "./trip-view";
import { dayName, stopDates } from "./words";

type Open = (p: Place) => void;
interface Props { lib: Library; view: TripView; open: Open; last?: string }
const at = (v: TripView, stop?: string) => ({ view: "trips" as const, trip: v.trip.id, stop });
/** The lists that show every day, also those without anything. */
const split = lasting<Record<string, boolean>>({});

export function TripPage(props: Props) {
  const { lib, view } = props, { trip, stops } = view, plans = plansOf(lib, trip), when = whenLine(lib, view);
  return <Editable id={trip.id} key={trip.id}><article className="page place trip-page">
    <div className="title"><Part id="name" label="name" className="name-part" field={(close) => <LineField label="Name" start={trip.name} required="It needs a name." close={close} write={(now, was) => putTrip(trip, { name: now }, { name: was })} />}><h1>{trip.name}</h1></Part><EditButton id={trip.id} /></div>
    <Part id="own:when" label="when" className="when" empty={!when} field={(close) => <WhenField lib={lib} trip={trip} close={close} stops={stops.length > 0} />}><p className="under">{when}</p></Part>
    <div className="place-body"><OwnNote lib={lib} text={trip.note} write={(now, was) => putTrip(trip, { note: now }, { note: was })} />
      {plans.length > 0 && <Plans lib={lib} view={view} plans={plans} />}<Strip lib={lib} view={view} /><Outline {...props} /><Before lib={lib} view={view} />
      <LinkList lib={lib} place={trip} links={lib.linksOf(trip.id)} /><Texts lib={lib} trip={trip} />
      <Empty when={!!when} /><Ending lib={lib} trip={trip} /></div></article></Editable>;
}
/** "Planned · 13 to 27 January 2027 · 12 of 14 nights". */
function whenLine(lib: Library, { trip, stops }: TripView) {
  const made = nightsOf(stops), planned = nightsPlanned(trip), d = date(tripDate(lib, trip)), state = lib.tripState(trip), countries = new Set(sectionsOf(lib, stops).flatMap((s) => (s.country ? [s.country] : []))).size;
  const nights = made && planned && made !== planned ? `${made} of ${count(planned, "night")}` : made || planned ? count(made || planned!, "night") : "";
  return [trip.outcome === "dropped" ? "Didn't happen" : state !== "done" && (d || nights) && states[state], d, nights, countries > 1 && count(countries, "country", "countries")].filter(Boolean).join(" · ");
}
function Empty({ when }: { when: boolean }) {
  const { on, opened, open } = usePage(); if (!on) return when || opened.includes("own:when") ? null : <button className="add-note" onClick={() => open("own:when")}><Pencil size={16} />When is it?</button>;
  return <More items={[...(when ? [] : [["own:when", "When"] as [string, string]]), ["new:plan", "Another plan"], ["new:link", "Link"], ["new:page", "Long text"]]} />;
}
const Texts = ({ lib, trip }: { lib: Library; trip: Trip }) => <>{lib.pagesOf(trip.id).map((p) => <Part key={p.id} id={`page:${p.id}`} label={p.title} field={(close) => <PageField lib={lib} place={trip} close={close} page={p} />}><Fold id={p.id} title={p.title}><Text>{p.body ?? ""}</Text></Fold></Part>)}
  <Part id="new:page" label="text" empty field={(close) => <PageField lib={lib} place={trip} close={close} />} /><Part id="new:plan" label="plan" empty field={(close) => <PlanField lib={lib} trip={trip} close={close} made={(id) => { choosePlan(trip.id, id); go({ view: "trips", trip: trip.id }, "replace"); }} />} /></>;

// ---- alternatives for the whole trip
function Plans({ lib, view, plans }: { lib: Library; view: TripView; plans: TripItem[] }) {
  const { trip, plan } = view, now = plans.find((o) => o.id === plan)!, { on } = usePage(), [asked, ask] = useState<"keep" | "remove">(), { busy, run, problem } = useAction();
  const act = () => run(async () => { await (asked === "keep" ? keepPlan : removePlan)(replica, lib, trip, now); go(at(view), "replace"); }).then(() => ask(undefined));
  return <section className="plans">{plans.length > 1 && <div className="t-tabs" role="tablist" aria-label="Plans">{plans.map((o) => <button key={o.id} role="tab" aria-selected={o === now} onClick={() => { ask(undefined); choosePlan(trip.id, o.id); go(at(view), "replace"); }}>{lineName(lib, o)}</button>)}</div>}
    <Part id={`plan:${now.id}`} label="this plan" empty={!now.note && !on} className="plan-note" field={(close) => <PlanField key={now.id} lib={lib} trip={trip} plan={now} close={close} />}>{on && <b>{lineName(lib, now)}</b>}{now.note && <Text>{now.note}</Text>}</Part>
    {on && (asked ? <div className="sure"><p><b>{asked === "keep" ? `Keep only “${lineName(lib, now)}”?` : `Delete “${lineName(lib, now)}”?`}</b> {asked === "keep" ? "The other plans go." : "Everything in this plan goes with it."} Undo brings them back.</p>{problem}<div className="actions"><button className="btn main" disabled={busy} onClick={act}>{asked === "keep" ? "Keep only this" : "Delete"}</button><button className="btn" onClick={() => ask(undefined)}>Cancel</button></div></div>
      : <div className="more"><button className="chip" onClick={() => ask("keep")}><Check size={16} />Keep only this one</button><button className="chip" onClick={() => ask("remove")}><Trash2 size={16} />Delete this one</button></div>)}</section>;
}

// ---- the stops
/** The whole journey on one line, each stop as wide as its nights. */
function Strip({ lib, view }: { lib: Library; view: TripView }) {
  const made = view.stops.filter((s) => !s.item.skipped); if (made.length < 3 || !nightsOf(made)) return null; const parts = sectionsOf(lib, made);
  return <nav className="strip" aria-label="The stops by their nights">{parts.flatMap((part, i) => part.stops.map((s) => <button key={s.item.id} className={i % 2 ? "odd" : ""} style={{ flexGrow: s.nights || 0.6 }} aria-current={s === view.stop ? "true" : undefined} aria-label={`${s.name}, ${s.nights === undefined ? "nights not known" : count(s.nights, "night")}`} title={s.name} onClick={() => go(at(view, s === view.stop ? undefined : s.item.id))}>{s.n}</button>))}</nav>;
}
function Outline(props: Props) {
  const { lib, view } = props, { trip, stops, stop, root } = view, { on, opened, open } = usePage(), left = linesIn(lib, root).filter((i) => !stops.some((s) => within(lib, i, s.item))), adding = opened.includes("own:stop");
  const add = !(lib.tripState(trip) === "done") || on ? <button className="quiet-btn" onClick={() => { edit(trip.id); open("own:stop"); }}><MapPin size={17} />{stops.length ? "Add a stop" : "Add a town to stay in"}</button> : null;
  const field = adding && <StopAdder lib={lib} view={view} />;
  if (!stops.length) return <section className="outline"><List {...props} holder={root} more={!adding && add} />{field}</section>;
  const done = lib.tripState(trip) === "done", made = done && !on ? stops.filter((s) => !s.item.skipped) : stops, parts = sectionsOf(lib, made), named = new Set(parts.map((p) => p.country)).size > 1, gone = stops.filter((s) => !made.includes(s)), row = (s: Stop) => <StopRow key={s.item.id} {...props} stop={s} open_={s === stop} />;
  return <section className="outline">{on ? <Ordered items={stops.map((s) => ({ id: s.item.id, name: s.name, node: row(s) }))} move={(id, after) => orderStops(replica, trip, stops.map((s) => s.item), id, after)} />
    : parts.map((part, i) => <section key={i} className="in-country">{named && part.country && <h3>{part.country.countryCode && <span className="flag">{flag(part.country.countryCode)} </span>}<button onClick={() => go({ area: part.country!.id })}>{part.country.name}</button> <small>{[stopDates(part.from, part.to), part.nights && count(part.nights, "night")].filter(Boolean).join(" · ")}</small></h3>}{part.stops.map(row)}</section>)}
    {gone.length > 0 && <Fold id="not-made" title="Planned, but not made" count={gone.length}>{gone.map(row)}</Fold>}
    {field || add}{left.length > 0 && <section className="left-over"><h3>Not in a stop</h3><List {...props} holder={root} /></section>}</section>;
}
const within = (lib: Library, i: TripItem, stop: TripItem) => { for (let x: TripItem | undefined = i; x; x = x.parentId ? lib.item(x.parentId) : undefined) if (x === stop) return true; return false; };

function StopRow({ stop: s, open_: shown, ...props }: Props & { stop: Stop; open_: boolean }) {
  const { lib, view } = props, { on, opened, open, close } = usePage(), id = `stop:${s.item.id}`, box = useRef<HTMLDivElement>(null), lines = linesIn(lib, s.item.id), ticked = lines.filter(lib.ticked).length, only = view.stops.length === 1, a = s.item.arrival, W = a && ways[a.by ?? "other"];
  // The one that was opened from the map or the strip may be out of sight.
  useLayoutEffect(() => { if (shown && !only) box.current?.scrollIntoView({ block: "nearest" }); }, [shown]);
  const nights = (by: number) => void editItem(replica, lib, s.item, { nights: Math.max(0, (s.item.nights ?? 0) + by) });
  return <div className={`stop ${shown ? "open" : ""} ${s.item.skipped ? "skipped" : ""}`} ref={box}>{W && <p className="leg"><W.I size={15} aria-label={W.name} /><span>{[!a.text && W.name, a.text].filter(Boolean).join(" ")}</span></p>}
    <div className="stop-line"><button className="stop-head" data-id={s.item.id} aria-expanded={shown} disabled={only} onClick={() => go(at(view, shown ? undefined : s.item.id))}><i className="num">{s.item.skipped ? "–" : s.n}</i><span><b>{s.name}</b><small>{[stopDates(s.from, s.to), s.nights !== undefined && !(on && !s.item.skipped) && count(s.nights, "night"), lines.length > 0 && (ticked ? `${ticked} of ${lines.length}` : count(lines.length, "to see", "to see"))].filter(Boolean).join(" · ")}</small></span></button>
      {on && !opened.includes(id) && <span className="stop-edit">{!s.item.skipped && <span className="step"><button className="round small" aria-label={`One night less in ${s.name}`} disabled={!s.item.nights} onClick={() => nights(-1)}><Minus size={16} /></button><b><BedDouble size={14} aria-hidden /> {s.item.nights ?? "?"}</b><button className="round small" aria-label={`One night more in ${s.name}`} onClick={() => nights(1)}><Plus size={16} /></button></span>}<button className="round small" aria-label={`Edit the stop ${s.name}`} onClick={() => open(id)}><Pencil size={16} /></button></span>}</div>
    {opened.includes(id) && <StopField lib={lib} trip={view.trip} item={s.item} close={() => close(id)} />}
    {shown && <div className="stop-body">{s.item.note && <Text>{s.item.note}</Text>}{!s.item.note && lines.length === 0 && <p className="quiet small">Nothing planned here yet.</p>}<List {...props} holder={s.item.id} stop={s} more={s.place && <button className="quiet-btn" onClick={() => props.open(s.place!)}><ArrowRight size={17} />About {s.name}</button>} /></div>}</div>;
}
/** Town after town: the field stays open and empty, ready for the next one. */
function StopAdder({ lib, view }: { lib: Library; view: TripView }) {
  const { close } = usePage(), { run, problem } = useAction(), [n, next] = useState(0), parent = view.root === view.trip.id ? undefined : view.root, add = (what: { placeId?: string; text?: string }) => run(async () => { await addStop(replica, lib, view.trip, parent, what); next(n + 1); });
  return <Choices label="Where do you stay?" close={() => close("own:stop")}><PlacePicker key={n} lib={lib} hint="Town, village or park" areas choose={(p) => void add({ placeId: p.id })} other={(text) => <><li><button type="button" onClick={() => void add({ text })}><CirclePlus size={18} /><span>“{text}”<small>as a word, without a place on the map</small></span></button></li>
    <li><button type="button" onClick={() => { carry(text); aim({ trip: view.trip.id, to: { parent }, stop: true }); go({ view: "add" }); }}><MapPin size={18} /><span>Find “{text}”<small>and add it to my places</small></span></button></li></>} />{problem}</Choices>;
}

// ---- the lines of a stop, or of a trip without stops
function List({ holder, stop, more, ...props }: Props & { holder: string; stop?: Stop; more?: ReactNode }) {
  const { lib, view, last } = props, { trip, stops } = view, { on } = usePage(), all = split.use(), whole = !!all[holder], { run, problem } = useAction(), [fresh, setFresh] = useState<string>();
  const lastStop = stops.findLast((s) => !s.item.skipped), known = !stop && stops.length ? 0 : daysIn(trip, stop, stop === lastStop), groups = groupsOf(lib, trip, holder, 0), stored = Math.max(0, ...groups.map((g) => (g.day ?? 0) + (g.item?.days ?? 1) - 1)), byDay = whole ? groupsOf(lib, trip, holder, Math.max(known ?? stored + 1, 1)) : groups;
  const past = lib.tripState(trip) === "done", told = past && !on && linesIn(lib, view.root).some(lib.ticked), lines = linesIn(lib, holder), left = lines.filter((i) => !lib.ticked(i)), drag = on && lines.length > 0, several = byDay.some((g) => g.kind === "day" || g.kind === "heading" || g.kind === "choice");
  const line = (i: TripItem, g?: Lines) => <Line key={i.id} {...props} item={i} group={g} last={last === i.placeId ? last : undefined} fresh={fresh === i.id} touch={setFresh} />, head = (g: Lines) => (g.kind === "plain" ? several && g.lines.length + +drag > 0 && <h4 className="t-head">Any day</h4> : <Head lib={lib} view={view} holder={holder} group={g} />);
  const shown = byDay.map((g) => (told ? { ...g, lines: g.lines.filter(lib.ticked) } : g)).filter((g) => g.lines.length || (g.kind === "day" || g.kind === "heading" ? !told || g.item?.text || g.item?.note : drag && (g.kind === "ifTime" || several)));
  const add = (to = {}) => { aim({ trip: trip.id, to: { ...(holder !== trip.id && { parent: holder }), ...to } }); go({ ...at(view, stop?.item.id), pick: true }); };
  return <div className="t-list">{drag ? <OrderedGroups groups={shown.map((g) => ({ id: g.key, head: head(g), fixed: g.kind === "choice", items: g.lines.map((i) => ({ id: i.id, name: lineName(lib, i), node: line(i, g) })) }))} move={(id, key, after) => { const g = byDay.find((x) => x.key === key)!, item = lib.item(id)!, to = spotOf(g, holder, trip); return moveItem(replica, lib, trip, item, { ...to, ifTime: to.ifTime ?? (!!item.ifTime && !!g.item && item.parentId === g.item.id) }, after); }} />
      : shown.map((g) => <section key={g.key} className={g.depth ? "deeper" : ""}>{head(g)}{g.lines.map((i) => line(i, g))}</section>)}
    {told && left.length > 0 && <Fold id="also-planned" title="Also planned" count={left.length}>{left.map((i) => line(i))}</Fold>}{problem}
    <div className="t-more"><button className="quiet-btn" onClick={() => add()}><Plus size={17} />Add places</button>
      {known !== 0 && (!past || on) && lines.length > 0 && <button className="quiet-btn" aria-pressed={whole} onClick={() => split.set({ ...all, [holder]: !whole })}><Split size={17} />{whole ? "Hide empty days" : stored ? "All days" : "By day"}</button>}
      {left.length > 2 && !told && (past || lib.tripState(trip) === "now") && <button className="quiet-btn" onClick={() => void run(() => tickItems(replica, lib, left))}><CheckCheck size={17} />Tick all {left.length}</button>}{more}</div></div>;
}
/** The hours of a day's places together, as far as they are known. */
function hours(lib: Library, lines: TripItem[]) {
  const all = lines.flatMap((i) => (i.placeId && !i.ifTime ? [lib.places.get(i.placeId)?.duration] : [])), known = all.filter((d) => d?.unit === "h"), min = known.reduce((n, d) => n + d!.min, 0), max = known.reduce((n, d) => n + (d!.max ?? d!.min), 0), r = (n: number) => Math.round(n * 2) / 2;
  return known.length > 1 ? `${duration({ min: r(min), max: r(max), unit: "h" })}${known.length < all.length ? " and more" : ""}` : "";
}
function Head({ lib, view, holder, group: g }: { lib: Library; view: TripView; holder: string; group: Lines }) {
  const { item } = g, long = hours(lib, g.lines), title = <><b>{g.day ? dayName(g) : groupName(g)}</b>{g.day && item?.text && <span className="t-title"><Text inline>{item.text}</Text></span>}{g.day && g.dates && <small>day {g.day}</small>}{long && <small>{long}</small>}</>;
  const plus = g.day && <button className="round small" aria-label={`Add places to ${dayName(g)}`} title="Add places" onClick={() => { aim({ trip: view.trip.id, to: spotOf(g, holder, view.trip) }); go({ ...at(view, view.stop?.item.id), pick: true }); }}><Plus size={17} /></button>;
  return <div className={`t-day ${g.kind}`}>{item && (g.day || g.kind === "heading") ? <Part id={`day:${item.id}`} label={groupName(g)} className="t-head" field={(close) => <DayField lib={lib} trip={view.trip} item={item} close={close} />}>{title}</Part> : <h4 className="t-head">{title}</h4>}{plus}{item?.note && <div className="t-note"><Text>{item.note}</Text></div>}</div>;
}

function Line({ lib, view, item: i, group, open, last, fresh, touch }: Props & { item: TripItem; group?: Lines; fresh: boolean; touch: (id?: string) => void }) {
  const p = i.placeId ? lib.places.get(i.placeId) : undefined, on = lib.ticked(i), visit = on && p ? visitsFrom(lib, i).at(-1) : undefined, name = p?.name ?? i.text ?? "A place that isn't there any more", { busy, run, problem } = useAction(), [asked, ask] = useState(false), [writing, write] = useState(false), { on: editing } = usePage();
  const tick = () => { if (!on) { touch(i.id); return void run(() => tickItems(replica, lib, [i])); } if (visit?.note && !asked) return ask(true); ask(false); write(false); void run(() => untick(replica, lib, i)); };
  const said = visit && [visit.date !== day(group) && (fresh || (visit.date !== view.trip.date && view.stop?.from !== visit.date?.split("/")[0])) && date(visit.date), visit.note].filter(Boolean).join(" · ");
  return <div className={`t-item ${on ? "on" : ""} ${last ? "last" : ""}`} data-item={i.id}><button className="tick" role="checkbox" aria-checked={on} aria-label={name} disabled={busy} onClick={tick}>{on && <Check size={16} strokeWidth={3} />}</button>
    <div className="t-what"><Part id={`line:${i.id}`} label={name} className="t-line" field={(close) => <LineItemField lib={lib} view={view} item={i} close={close} />}>
      {p ? <button className="t-place" data-id={p.id} onClick={() => open(p)}><Pic lib={lib} place={p} /><span><b>{p.name}</b> <RatingMark rating={lib.rating(p)} size={11} />{(i.time || i.text) && <span className="t-extra">{[timeText(i), i.text].filter(Boolean).join(" · ")}</span>}{!i.text && !i.time && <Kind lib={lib} place={p} />}{i.ifTime && group?.kind !== "ifTime" && <small>if there is time</small>}</span></button>
        : <div className="t-text">{i.time && <time>{timeText(i)}</time>} <Text inline>{i.text ?? name}</Text>{i.ifTime && group?.kind !== "ifTime" && <small>if there is time</small>}</div>}{i.note && <div className="t-note"><Text>{i.note}</Text></div>}</Part>
      {visit && !writing && (said || fresh || editing) && <button className="t-said" onClick={() => write(true)}>{said}{(fresh || editing) && !visit.note && <span className="link">{said ? " · " : ""}Add a word</span>}</button>}{writing && visit && p && <Written place={p} visit={visit} close={() => { write(false); touch(undefined); }} />}
      {asked && <div className="sure"><p>There is a note about this visit. It goes too.</p><div className="actions"><button className="btn main" onClick={tick}>Remove the visit</button><button className="btn" onClick={() => ask(false)}>Keep it</button></div></div>}{problem}</div></div>;
}
const day = (g?: Lines) => (g?.dates ? [g.dates.from, g.dates.to].filter(Boolean).join("/") : undefined);
const Written = ({ place, visit, close }: { place: Place; visit: Visit; close: () => void }) => <VisitField place={place} visit={visit} focus={false} close={close} />;
const Kind = ({ lib, place }: { lib: Library; place: Place }) => { const s = [lib.category(place)?.name, duration(place.duration)].filter(Boolean).join(" · "); return s ? <small>{s}</small> : null; };

/** Deleting a trip takes its plan with it, and never a place or a visit. */
function Ending({ lib, trip }: { lib: Library; trip: Trip }) {
  const { on } = usePage(), [asked, ask] = useState(false), { busy, run, problem } = useAction(); if (!on) return null;
  const end = () => run(async () => { await replica.commit(`${trip.name}: deleted`, [...lib.linksOf(trip.id).flatMap((l) => removeOps(replica, "links", l.id)), ...lib.pagesOf(trip.id).flatMap((p) => removeOps(replica, "pages", p.id)), ...allItems(lib, trip.id).map((i) => ({ op: "delete" as const, collection: "tripItems", id: i.id, seen: replica.seen("tripItems", i.id) })), ...removeOps(replica, "trips", trip.id)]); go({ view: "trips" }, "replace"); });
  if (!asked) return <div className="ending"><button className="btn" onClick={() => ask(true)}><Trash2 size={17} />Delete this trip</button></div>;
  return <div className="sure"><p><b>Delete {trip.name}?</b> Its plan goes too. The places and visits stay. Undo brings it back.</p>{problem}<div className="actions"><button className="btn main" disabled={busy} onClick={end}>Delete</button><button className="btn" onClick={() => ask(false)}>Keep it</button></div></div>;
}
const allItems = (lib: Library, id: string): TripItem[] => lib.itemsOf(id).flatMap((i) => [...allItems(lib, i.id), i]);
