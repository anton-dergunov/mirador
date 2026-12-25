// What can be changed, as operations. Only fields that really changed are sent, each with the value seen before.
import type { Library } from "../core/library";
import type { Place, Visit } from "../model.gen";
import type { Replica } from "./replica";
import { newId, same, settingId, type Edit, type Name, type Op, type Rec } from "./types";

export function changed(now: Rec, values: Record<string, unknown>): Record<string, Edit> {
  return Object.fromEntries(Object.entries(values).filter(([k, v]) => !same(now[k], v)).map(([k, v]) => [k, { old: now[k] ?? null, new: v ?? null }]));
}
const label: Record<string, string> = {
  name: "name", otherNames: "other names", parentId: "area", alsoIn: "other areas", categoryIds: "categories", state: "state", stateReason: "reason", summary: "description",
  note: "note", rating: "rating", locations: "location", season: "season", duration: "how long it takes", distanceKm: "distance", ascentM: "ascent", facts: "practical details",
  countryCode: "country code", position: "order", date: "date", areaIds: "areas", outcome: "outcome", text: "text", url: "address", title: "title", body: "text", kind: "kind", value: "value",
  placeId: "place", tripId: "trip", visitId: "visit", caption: "caption", time: "time", timeEnd: "end", day: "day", dayEnd: "last day", nights: "nights", done: "done", ifTime: "if there is time",
};
export const fieldName = (path: string) => { const [f, key] = path.split("."); return key ?? label[f] ?? f; };

/** Changes fields of a record. The message says what waits, and is kept in the history. `seen` is the record as it was
 *  when a form was opened: what arrived since then was not seen, and must lead to a question and not be overwritten. */
export function editRecord(replica: Replica, collection: Name, id: string, values: Record<string, unknown>, name: string, seen?: object) {
  const now = (seen ?? replica.get(collection, id)) as Rec | undefined;
  if (!now) return Promise.reject(new Error("This record isn't there any more."));
  const fields = changed(now, values), what = Object.keys(fields).map(fieldName).join(", ");
  return replica.commit(`${name}: ${what}`, Object.keys(fields).length ? [{ op: "update", collection, id, fields }] : []);
}
/** `country` is one that isn't in the collection yet: it is made with the place that goes into it, and one Undo takes both back. */
export async function addPlace(replica: Replica, fields: Partial<Place> & { name: string }, country?: Partial<Place> & { name: string }): Promise<string> {
  const id = newId(), above = country && newId();
  await replica.commit(country ? `${fields.name}, and ${country.name}: added` : `${fields.name}: added`, [...(country ? [{ op: "create", collection: "places", id: above!, fields: { ...country } } as Op] : []), { op: "create", collection: "places", id, fields: { ...fields, ...(above && { parentId: above }) } }]);
  return id;
}

const states = (places: Place[], state: Place["state"] | null): Op[] => places.map((p) => ({ op: "update", collection: "places", id: p.id, fields: changed(p as unknown as Rec, { state, stateReason: null }) }));
/** Takes a proposed or rejected place into the collection, with the areas above it: inside a hidden area nobody would find it. */
export const accept = (replica: Replica, lib: Library, p: Place, word = "accepted") => replica.commit(`${p.name}: ${word}`, states([...lib.path(p), p].filter((x) => x.state), null));
/** Skips a proposal, and with an area what is proposed inside it. It is kept as rejected, so that it isn't proposed again. */
export const skip = (replica: Replica, lib: Library, p: Place) => replica.commit(`${p.name}: skipped`, states([p, ...lib.proposed(p)], "rejected"));

/** A record that belongs to a place, such as a link: made, or taken away. The message names the place. */
export async function addRecord(replica: Replica, collection: Name, fields: Record<string, unknown>, message: string) {
  const id = newId(); await replica.commit(message, [{ op: "create", collection, id, fields: Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined)) }]);
  return id;
}
export const removeRecord = (replica: Replica, collection: Name, id: string, message: string) => replica.commit(message, removeOps(replica, collection, id));

type Placed = { id: string; position?: number };
/** The position for something new at the end of a list. */
export const atEnd = (list: Placed[]) => Math.max(0, ...list.map((x) => x.position ?? 0)) + 1;
/** Moves one entry of a list. Only the positions that differ are written. */
export function moveOps(collection: Name, list: Placed[], id: string, by: number): Op[] {
  const from = list.findIndex((x) => x.id === id), to = from + by; if (from < 0 || to < 0 || to >= list.length) return [];
  const next = [...list]; next.splice(to, 0, ...next.splice(from, 1));
  return next.flatMap((x, i): Op[] => ((x.position ?? 0) === i + 1 ? [] : [{ op: "update", collection, id: x.id, fields: { position: { old: x.position ?? null, new: i + 1 } } }]));
}

/** A setting for all devices. */
export function setSetting(replica: Replica, key: string, value: unknown, name: string) {
  const id = settingId(key), now = replica.get("settings", id) as Rec | undefined;
  if (now && !now.deleted) return editRecord(replica, "settings", id, { value }, name);
  return replica.commit(`${name}: set`, [{ op: "create", collection: "settings", id, fields: { key, value } }]);
}

/** Everything directly inside a record of a tree, whatever its state. */
const inside = (records: Rec[], id: string) => records.filter((r) => !r.deleted && r.parentId === id);
/** Deletes a record. What is inside it moves one level up, and is never deleted with it. */
export function removeOps(replica: Replica, collection: Name, id: string): Op[] {
  const now = replica.get(collection, id) as Rec | undefined;
  if (!now || now.deleted) return [];
  const kids = collection === "places" || collection === "tripItems" ? inside(replica.data()[collection] as unknown as Rec[], id) : [];
  return [...kids.map((k): Op => ({ op: "update", collection, id: k.id, fields: { parentId: { old: id, new: now.parentId ?? null } } })), { op: "delete", collection, id, seen: replica.seen(collection, id) }];
}
export const removePlace = (replica: Replica, p: Place) => replica.commit(`${p.name}: deleted`, removeOps(replica, "places", p.id));
export const insideCount = (replica: Replica, id: string) => inside(replica.data().places as unknown as Rec[], id).length;

/** A single visit that says nothing but "I was there". Only such a one may go with one tap. */
export const onlyVisited = (list: Visit[]) => list.length === 1 && !list[0].date && !list[0].note && !list[0].tripId;
export function setVisited(replica: Replica, lib: Library, p: Place, on: boolean) {
  if (on) return replica.commit(`${p.name}: visited`, [{ op: "create", collection: "visits", id: newId(), fields: { placeId: p.id } }]);
  const visits = lib.visitsOf(p);
  if (!onlyVisited(visits)) return Promise.reject(new Error("These visits have a date, a note or a trip, so they aren't removed."));
  return replica.commit(`${p.name}: not visited`, visits.map((v: Visit): Op => ({ op: "delete", collection: "visits", id: v.id, seen: replica.seen("visits", v.id) })));
}
