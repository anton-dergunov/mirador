// What can be changed in a trip: its lines, where each stands, and the ticks, which are visits. Every action is one change, so
// that one Undo takes it back.
import type { Library } from "../core/library";
import { plansOf, tickDate, todayIs } from "../core/trip";
import type { Trip, TripItem, Visit } from "../model.gen";
import { atEnd, changed, editRecord, onlyVisited, orderOps, removeOps } from "./edits";
import type { Replica } from "./replica";
import { newId, type Edit, type Op, type Rec } from "./types";

/** Where a line stands: in a stop, a day, a heading or a plan (`parent`), or in the trip itself. `day` is a day inside that,
 *  counted from its start; its heading is made when the first line comes. */
export interface Spot { parent?: string; day?: number; ifTime?: boolean }
const make = (tripId: string, fields: Partial<TripItem>, id = newId()): Op => ({ op: "create", collection: "tripItems", id, fields: { tripId, ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null)) } });
const update = (now: TripItem, values: Partial<Record<keyof TripItem, unknown>>): Op[] => { const fields = changed(now as unknown as Rec, values); return Object.keys(fields).length ? [{ op: "update", collection: "tripItems", id: now.id, fields }] : []; };
export const lineName = (lib: Library, i: TripItem) => (i.placeId && lib.places.get(i.placeId)?.name) || i.text || (i.day ? `Day ${i.day}` : "A line");

/** The heading of a day, if there is one: a heading for several days stands for each of them. */
export const dayIn = (lib: Library, holder: string, day: number) => lib.itemsOf(holder).find((i) => i.kind === "day" && i.day! <= day && day < i.day! + (i.days ?? 1));
/** Where something new goes: the record that will hold it, and what has to be made for that. */
function holder(lib: Library, trip: Trip, to: Spot): { parent?: string; ops: Op[] } {
  if (!to.day) return { parent: to.parent, ops: [] };
  const inside = to.parent ?? trip.id, there = dayIn(lib, inside, to.day); if (there) return { parent: there.id, ops: [] };
  const id = newId(), later = lib.itemsOf(inside).find((i) => i.kind === "day" && i.day! > to.day!)?.position;
  return { parent: id, ops: [make(trip.id, { parentId: to.parent, kind: "day", day: to.day, position: later ? later - 0.5 : atEnd(lib.itemsOf(inside)) }, id)] };
}
/** A day without a word of its own goes with its last line. */
const emptied = (replica: Replica, lib: Library, moved: TripItem): Op[] => { const from = moved.parentId ? lib.item(moved.parentId) : undefined; return from?.kind === "day" && !from.text && !from.note && lib.itemsOf(from.id).every((i) => i === moved) ? [{ op: "delete", collection: "tripItems", id: from.id, seen: replica.seen("tripItems", from.id) }] : []; };

/** Puts a line somewhere in its trip: behind `after`, as the first one without it, or with "end" as the last one. */
export function moveItem(replica: Replica, lib: Library, trip: Trip, item: TripItem, to: Spot, after?: string) {
  const { parent, ops } = holder(lib, trip, to), rest = lib.itemsOf(parent ?? trip.id).filter((i) => i !== item);
  const here = (item.parentId ?? undefined) === parent, order = after === "end" ? [] : orderOps("tripItems", [...rest, { ...item, position: undefined }], item.id, after, (x, position): Record<string, Edit> => ({ position: { old: (x.id === item.id ? item : x).position ?? null, new: position } }));
  const own = order.find((o) => o.id === item.id), at = own?.op === "update" ? (own.fields.position.new as number) : atEnd(rest);
  const fields: Record<string, Edit> = { ...changed(item as unknown as Rec, { parentId: parent ?? null, ifTime: to.ifTime || null }), ...(at !== item.position && { position: { old: item.position ?? null, new: at } }) };
  return replica.commit(`${lineName(lib, item)}: moved`, [...ops, ...(Object.keys(fields).length ? [{ op: "update", collection: "tripItems", id: item.id, fields } as Op] : []), ...order.filter((o) => o !== own), ...(here ? [] : emptied(replica, lib, item))]);
}
/** Adds lines at the end of where they go: places, or words. Gives the id of the first. */
export async function addLines(replica: Replica, lib: Library, trip: Trip, to: Spot, lines: Pick<Partial<TripItem>, "placeId" | "text">[], more: Op[] = [], name?: string) {
  const ops = linesOps(lib, trip, to, lines), what = name ?? (lines.length === 1 ? lineName(lib, lines[0] as TripItem) : `${lines.length} places`);
  await replica.commit(`${what}: added to ${trip.name}`, [...more, ...ops]); return ops.find((o) => o.op === "create" && o.fields.kind === "item")!.id!;
}
export function linesOps(lib: Library, trip: Trip, to: Spot, lines: Pick<Partial<TripItem>, "placeId" | "text">[]): Op[] {
  const { parent, ops } = holder(lib, trip, to), end = atEnd(lib.itemsOf(parent ?? trip.id));
  return [...ops, ...lines.map((x, n) => make(trip.id, { ...x, kind: "item", parentId: parent, ifTime: to.ifTime || undefined, position: end + n }))];
}
export async function addStop(replica: Replica, lib: Library, trip: Trip, parent: string | undefined, what: Pick<Partial<TripItem>, "placeId" | "text">) {
  const id = newId(); await replica.commit(`${lineName(lib, what as TripItem)}: added to ${trip.name}`, [make(trip.id, { ...what, kind: "stop", parentId: parent, position: atEnd(lib.itemsOf(parent ?? trip.id)) }, id)]); return id;
}
export const orderStops = (replica: Replica, trip: Trip, stops: TripItem[], id: string, after?: string) => replica.commit(`${trip.name}: order`, orderOps("tripItems", stops, id, after));
/** Changes a line. `seen` is the line as its field found it. */
export const editItem = (replica: Replica, lib: Library, item: TripItem, values: Partial<Record<keyof TripItem, unknown>>, seen?: object) => editRecord(replica, "tripItems", item.id, values, lineName(lib, item), seen);
/** Takes a line away. What stands in it moves to where it stood. */
export const removeItem = (replica: Replica, lib: Library, item: TripItem) => replica.commit(`${lineName(lib, item)}: removed from the trip`, [...removeOps(replica, "tripItems", item.id), ...emptied(replica, lib, item)]);

const everything = (lib: Library, id: string): TripItem[] => lib.itemsOf(id).flatMap((i) => [...everything(lib, i.id), i]);
const erase = (replica: Replica, list: TripItem[]): Op[] => list.map((i) => ({ op: "delete", collection: "tripItems", id: i.id, seen: replica.seen("tripItems", i.id) }));
/** A second plan beside what is there. What there was before becomes the first one. */
export async function addPlan(replica: Replica, lib: Library, trip: Trip, name: string) {
  const id = newId(), first = newId(), plans = plansOf(lib, trip), here = lib.itemsOf(trip.id).filter((i) => i.kind !== "todo"), wrap = !plans.length && here.length > 0;
  await replica.commit(`${name}: added to ${trip.name}`, [...(wrap ? [make(trip.id, { kind: "option", text: "First plan", position: atEnd(here) }, first), ...here.flatMap((i) => update(i, { parentId: first }))] : []), make(trip.id, { kind: "option", text: name, position: atEnd(here) + 1 }, id)]);
  return id;
}
/** Decided: the others go, and this one becomes the trip itself. */
export const keepPlan = (replica: Replica, lib: Library, trip: Trip, plan: TripItem) => replica.commit(`${trip.name}: kept “${lineName(lib, plan)}”`, [...plansOf(lib, trip).filter((o) => o !== plan).flatMap((o) => erase(replica, [...everything(lib, o.id), o])), ...lib.itemsOf(plan.id).flatMap((i) => update(i, { parentId: null })), ...erase(replica, [plan])]);
export const removePlan = (replica: Replica, lib: Library, trip: Trip, plan: TripItem) => replica.commit(`${lineName(lib, plan)}: removed from ${trip.name}`, erase(replica, [...everything(lib, plan.id), plan]));

// ---- ticks. A place in a trip is ticked by a visit that names the trip; only a line of words has a tick of its own.
/** The visits that this trip gave a place. */
export const visitsFrom = (lib: Library, item: TripItem): Visit[] => { const p = item.placeId && lib.places.get(item.placeId); return p ? lib.visitsOf(p).filter((v) => v.tripId === item.tripId) : []; };
/** After a trip, a bare "visited" of the same place is taken to be this visit, and gets its trip and date. */
function tickOps(lib: Library, item: TripItem, today: string): Op[] {
  if (!item.placeId) return update(item, { done: true });
  if (visitsFrom(lib, item).length) return [];
  const place = lib.places.get(item.placeId), trip = lib.trip(item.tripId), date = tickDate(lib, item, today), all = place ? lib.visitsOf(place) : [];
  if (trip && onlyVisited(all) && lib.tripState(trip, today) === "done") return [{ op: "update", collection: "visits", id: all[0].id, fields: { tripId: { old: null, new: item.tripId }, ...(date && { date: { old: null, new: date } }) } }];
  return [{ op: "create", collection: "visits", id: newId(), fields: { placeId: item.placeId, tripId: item.tripId, ...(date && { date }) } }];
}
export function tickItems(replica: Replica, lib: Library, items: TripItem[], today = todayIs()) {
  const once = items.filter((i, n) => !i.placeId || items.findIndex((x) => x.placeId === i.placeId) === n);
  return replica.commit(items.length === 1 ? `${lineName(lib, items[0])}: ${items[0].placeId ? "visited" : "done"}` : `${items.length} lines: ticked`, once.flatMap((i) => tickOps(lib, i, today)));
}
/** Takes a tick back, with its visit. What was written about the visit goes too, so the page asks first. */
export function untick(replica: Replica, lib: Library, item: TripItem) {
  return replica.commit(`${lineName(lib, item)}: ${item.placeId ? "not visited" : "not done"}`, item.placeId ? visitsFrom(lib, item).flatMap((v) => removeOps(replica, "visits", v.id)) : update(item, { done: false }));
}
/** A line of words becomes one of my places. Its tick becomes a visit. */
export function makePlace(replica: Replica, lib: Library, item: TripItem, placeId: string) {
  const now = { ...item, placeId }, ticks = item.done && !visitsFrom(lib, now).length ? tickOps(lib, now, todayIs()) : [];
  return replica.commit(`${item.text}: ${lib.places.get(placeId)?.name}`, [...update(item, { placeId, text: null, ...(item.done && { done: false }) }), ...ticks]);
}
/** Lines of the checklist. */
export const addTodos = (replica: Replica, lib: Library, trip: Trip, all: string[]) => replica.commit(all.length === 1 ? `${all[0]}: added to the checklist` : `${trip.name}: checklist`, all.map((text, n) => make(trip.id, { kind: "todo", text, position: atEnd(lib.itemsOf(trip.id)) + n })));
