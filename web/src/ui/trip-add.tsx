// Putting places into a trip: from the trip, out of what is in a town or near it; and from a place, into one of the trips.
import { Check, CirclePlus, Luggage, MapPin, Plus, Search, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { replica } from "../app";
import { date, km } from "../core/format";
import { isFiltering, Library, type Filter } from "../core/library";
import { back, go, goInstead } from "../core/nav";
import { around, groupsOf, linesIn, rootOf, stopFor, toAdd, tripDate } from "../core/trip";
import type { Place, Trip } from "../model.gen";
import { addRecord } from "../sync/edits";
import { addLines, addStop, editItem, makePlace, removeItem } from "../sync/trips";
import { carry } from "./carrying";
import { Box, useDraft } from "./fields/draft";
import { edit } from "./fields/part";
import { groupName, spotOf } from "./fields/trip";
import { FilterNote, Fold, lasting, Sheet, useFilter } from "./lists";
import { useAction } from "./pieces";
import { Row } from "./tree";
import { aim, useTarget, type Target, type TripView } from "./trip-view";

const looking = lasting("");
/** What the page for adding offers, and the map with it: what was searched for, or what is in the town and near it. */
export function useOffered(lib: Library, view: TripView | undefined, on: boolean, filter: Filter): { place: Place; km?: number }[] {
  const text = looking.use().trim(), base = useMemo(() => (on && view ? toAdd(lib, view.trip, view.stop) : []), [lib, on, view?.trip, view?.stop?.item]);
  return useMemo(() => { const all = on && text ? lib.search(text).filter((h) => !h.where).map((h): { place: Place; km?: number } => ({ place: h.place })) : base; return isFiltering(filter) ? all.filter((x) => lib.matches(x.place, filter)) : all; }, [base, text, filter, lib, on]);
}
/** Where the places go: as it was asked for, or else into the open list. */
const goalOf = (view: TripView, target?: Target) => (target?.trip === view.trip.id && !target.stop && !target.item ? target : { trip: view.trip.id, to: { parent: view.holder === view.trip.id ? undefined : view.holder } });
export const inTrip = (lib: Library, view: TripView, p: Place) => linesIn(lib, view.root).find((i) => i.placeId === p.id);
export const putIn = (lib: Library, view: TripView, target: Target | undefined, p: Place) => addLines(replica, lib, view.trip, goalOf(view, target).to, [{ placeId: p.id }]);

const FIRST = 60;
export function PickPage({ lib, view, offered, open, last }: { lib: Library; view: TripView; offered: { place: Place; km?: number }[]; open: (p: Place) => void; last?: string }) {
  const { trip, stop, holder } = view, text = looking.use(), typed = text.trim(), target = useTarget(), goal = goalOf(view, target), { busy, run, problem } = useAction(), [all, showAll] = useState(false), filtering = isFiltering(useFilter());
  const group = groupsOf(lib, trip, holder, goal.to.day ?? 0).find((g) => { const s = spotOf(g, holder, trip); return s.parent === goal.to.parent && s.day === goal.to.day && !!s.ifTime === !!goal.to.ifTime; }), into = [stop?.name ?? trip.name, group && group.kind !== "plain" && groupName(group)].filter(Boolean).join(", ");
  const inside = offered.filter((x) => x.km === undefined), near = offered.filter((x) => x.km !== undefined), one = ({ place: p, km: far }: { place: Place; km?: number }) => {
    const there = inTrip(lib, view, p), here = there && linesIn(lib, holder).includes(there), done = there && lib.ticked(there);
    return <div className="pickable" key={p.id}><Row lib={lib} place={p} open={open} last={last} line={[far !== undefined && km(far), there && !here && "elsewhere in this trip", lib.category(p)?.name].filter(Boolean).join(" · ") || undefined} />
      <button className="round lined" aria-pressed={!!here} disabled={busy || (here && done)} aria-label={here ? `Take ${p.name} out again` : `Add ${p.name}`} title={here ? "Take it out again" : "Add"} onClick={() => void run(() => (here ? removeItem(replica, lib, there) : putIn(lib, view, target, p)))}>{here ? <Check size={19} /> : <Plus size={19} />}</button></div>;
  }, rows = (list: typeof offered) => <div className="rows">{(all ? list : list.slice(0, FIRST)).map(one)}{!all && list.length > FIRST && <button className="quiet-btn" onClick={() => showAll(true)}>Show all {list.length}</button>}</div>;
  return <div className="page place picking-places"><h1>Add places</h1><p className="under">to {into}</p>
    <div className="search"><Search size={19} /><input type="search" aria-label="Find a place to add" placeholder="Search all places, or type anything" autoComplete="off" value={text} onChange={(e) => looking.set(e.target.value)} />{text && <button aria-label="Clear" onClick={() => looking.set("")}><X size={18} /></button>}</div>
    <FilterNote lib={lib} shown={offered.length} />{problem}
    {typed ? <>{rows(offered)}<div className="as-words"><button className="as-it-is" disabled={busy} onClick={() => void run(async () => { await addLines(replica, lib, trip, goal.to, [{ text: typed }]); looking.set(""); })}><CirclePlus size={20} /><span><b>Add “{typed}”</b><small>only as a line of this trip</small></span></button>
      <button className="as-it-is" onClick={() => { carry(typed); looking.set(""); aim({ trip: trip.id, to: goal.to }); go({ view: "add", area: stop?.place && lib.holds(stop.place) ? stop.place.id : undefined }); }}><MapPin size={20} /><span><b>Find “{typed}”</b><small>and add it to my places and to this trip</small></span></button></div></>
    : <>{inside.length > 0 && <section>{stop && near.length > 0 && <h4>In {stop.name}</h4>}{rows(inside)}</section>}{near.length > 0 && <section>{inside.length > 0 && <h4>Near it</h4>}{rows(near)}</section>}
      {!offered.length && !filtering && <p className="quiet">{stop ? `No places in ${stop.name} yet.` : "Nothing says yet where this trip goes."} Search for one, or type anything.</p>}</>}
    <div className="actions"><button className="btn main" onClick={() => { looking.set(""); back({ view: "trips", trip: trip.id, stop: stop?.item.id }); }}>Done</button></div></div>;
}

// ---- a new trip
export async function newTrip(name: string, more: Partial<Trip> = {}) { return (await addRecord(replica, "trips", { name, ...more }, `${name}: added`)) as string; }
export function NewTrip({ close }: { close: () => void }) {
  const draft = useDraft("", async (now) => { if (!now.trim()) return; const id = await newTrip(now.trim()); edit(id); go({ view: "trips", trip: id }); });
  return <Box label="New trip" draft={draft} close={close} save="Add"><input aria-label="What is it called?" placeholder="A name is enough" value={draft.value} autoFocus onChange={(e) => draft.set(e.target.value)} /></Box>;
}

// ---- from a place's page
/** A town, region or country becomes a stop. Everything else goes to the stop that it is seen from, or into the list. */
async function into(lib: Library, trip: Trip, place: Place) {
  const root = rootOf(lib, trip), parent = root === trip.id ? undefined : root; if (lib.isArea(place)) return addStop(replica, lib, trip, parent, { placeId: place.id });
  return addLines(replica, lib, trip, { parent: stopFor(lib, trip, place)?.item.id ?? parent }, [{ placeId: place.id }]);
}
export function AddToTrip({ lib, place }: { lib: Library; place: Place }) { const [open, set] = useState(false); return <><button className="round lined" aria-label="Add to a trip" title="Add to a trip" onClick={() => set(true)}><Luggage size={18} /></button>{open && <Trips lib={lib} place={place} close={() => set(false)} />}</>; }
function Trips({ lib, place, close }: { lib: Library; place: Place; close: () => void }) {
  const { busy, run, problem } = useAction(), [name, set] = useState(""), done = (t: Trip) => lib.tripState(t) === "done", has = (t: Trip) => lib.placesIn(t.id).includes(place), put = (t: Trip) => run(() => into(lib, t, place)).then((ok) => { if (ok) close(); });
  const row = (t: Trip): ReactNode => <button key={t.id} className="trip-row" disabled={busy || has(t)} onClick={() => void put(t)}><b>{t.name}</b><small>{has(t) ? "in it already" : date(tripDate(lib, t))}</small></button>, all = lib.tripGroups().flatMap((g) => g.trips), old = all.filter(done);
  const make = () => run(async () => { const id = await newTrip(name.trim()); await addRecord(replica, "tripItems", { tripId: id, kind: lib.isArea(place) ? "stop" : "item", placeId: place.id, position: 1 }, `${place.name}: added to ${name.trim()}`); }).then((ok) => { if (ok) close(); });
  return <Sheet title={`Add ${place.name} to`} close={close}><div>{all.filter((t) => !done(t)).map(row)}</div><form className="look-for" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void make(); }}><input aria-label="A new trip" placeholder="A new trip" value={name} onChange={(e) => set(e.target.value)} /><button className="btn" disabled={busy || !name.trim()}>Add</button></form>{problem}{old.length > 0 && <Fold id="past-trips" title="Past trips" count={old.length}>{old.map(row)}</Fold>}</Sheet>;
}
/** A new place, or one that was found to be there already, goes where the trip waits for it. */
export async function joinTrip(id: string, target: Target) {
  const lib = new Library(replica.data()), trip = lib.trip(target.trip), item = target.item ? lib.item(target.item) : undefined; if (!trip) return go({ place: id }, "replace");
  if (item) await (item.kind === "stop" ? editItem(replica, lib, item, { placeId: id, text: null }) : makePlace(replica, lib, item, id)); else if (target.stop) await addStop(replica, lib, trip, target.to.parent, { placeId: id }); else await addLines(replica, lib, trip, target.to, [{ placeId: id }]);
  const stop = [item, target.to.parent ? lib.item(target.to.parent) : undefined].flatMap((x) => (x ? around(lib, x) : [])).find((x) => x.kind === "stop" && x !== item); goInstead({ view: "trips", trip: trip.id, stop: stop?.id });
}
