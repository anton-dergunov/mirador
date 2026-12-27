// What can be changed, as operations. Only fields that really changed are sent, each with the value seen before.
import { positionIn, type Library } from "../core/library";
import { kindOf } from "../core/shared";
import type { Category, Fact, Link, Location, Picture, Place, Visit } from "../model.gen";
import type { Replica } from "./replica";
import type { FoundDetail, Variant } from "./server";
import { newId, same, settingId, type Edit, type Name, type Op, type Rec, type Waiting } from "./types";

export function changed(now: Rec, values: Record<string, unknown>): Record<string, Edit> {
  return Object.fromEntries(Object.entries(values).filter(([k, v]) => !same(now[k], v)).map(([k, v]) => [k, { old: now[k] ?? null, new: v ?? null }]));
}
const label: Record<string, string> = {
  name: "name", otherNames: "other names", parentId: "area", alsoIn: "other areas", categoryIds: "categories", state: "state", stateReason: "reason", summary: "description",
  note: "note", rating: "rating", locations: "location", border: "border", season: "season", duration: "how long it takes", distanceKm: "distance", ascentM: "ascent", facts: "practical details",
  countryCode: "country code", position: "order", alsoPositions: "order", group: "group", icon: "icon", date: "date", areaIds: "areas", outcome: "outcome", text: "text", parts: "stages", url: "address", title: "title", body: "text", kind: "kind", value: "value",
  placeId: "place", tripId: "trip", visitId: "visit", caption: "caption", noPicture: "no picture", keepSmall: "picture kept", file: "picture", credit: "credit", source: "source", time: "time", timeEnd: "end", day: "day", days: "number of days", dayEnd: "last day", nights: "nights", arrival: "way there", skipped: "left out", done: "done", ifTime: "if there is time",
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
/** `country` is one that isn't in the collection yet: it is made with the place that goes into it, and one Undo takes both back. So it is with a link. */
export async function addPlace(replica: Replica, fields: Partial<Place> & { name: string }, country?: Partial<Place> & { name: string }, link?: Pick<Link, "url" | "kind">): Promise<string> {
  const id = newId(), above = country && newId();
  await replica.commit(country ? `${fields.name}, and ${country.name}: added` : `${fields.name}: added`, [...(country ? [{ op: "create", collection: "places", id: above!, fields: { ...country } } as Op] : []), { op: "create", collection: "places", id, fields: { ...fields, ...(above && { parentId: above }) } }, ...(link ? [{ op: "create", collection: "links", id: newId(), fields: { placeId: id, url: link.url, ...(link.kind && { kind: link.kind }), position: 1 } } as Op] : [])]);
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

/** Gives a place what was looked up and chosen, in one change, so that one Undo takes all of it back. Facts say where they are
 *  from and in which month, and what a model read keeps its mark until somebody has looked at it (D87). */
export function takeDetails(replica: Replica, id: string, taken: FoundDetail[], month = new Date().toLocaleDateString("sv").slice(0, 7)) {
  const now = replica.get("places", id) as Place | undefined; if (!now || now.deleted) return Promise.reject(new Error("This place isn't there any more."));
  const values: Partial<Place> = {}, facts: Record<string, Fact> = {}, links: Op[] = [];
  for (const x of taken) {
    if (x.kind === "site") {
      const kind = kindOf(x.value), name = new URL(x.value).hostname.replace(/^www\./, "").split(".")[0], position = atEnd(replica.data().links.filter((l) => !l.deleted && l.placeId === id)) + links.length;
      links.push({ op: "create", collection: "links", id: newId(), fields: { placeId: id, url: x.value, kind: kind === "other" ? "official" : kind, ...(kind === "social" && { title: `${name[0].toUpperCase()}${name.slice(1)} page` }), position } });
    } else if (x.kind === "summary") values.summary = x.value;
    else if (x.kind === "duration") values.duration = { ...x.value, ...(x.byModel && { byModel: true }) };
    else if (x.kind === "location") {
      const all = now.locations ?? [], i = Math.max(0, all.findIndex((l) => l.lat != null)), was: Location | undefined = all[i], address = was?.address ?? x.value.address;
      values.locations = [...all.slice(0, i), { ...was, ...x.value, ...(address && { address }) }, ...all.slice(i + 1)];
    } else facts[x.kind] = { text: x.value, source: x.url || x.source, checkedAt: month, ...(x.byModel && { byModel: true }) };
  }
  if (Object.keys(facts).length) values.facts = { ...now.facts, ...facts };
  const fields = changed(now as unknown as Rec, values);
  return replica.commit(`${now.name}: details looked up`, [...(Object.keys(fields).length ? [{ op: "update", collection: "places", id, fields } as Op] : []), ...links]);
}

/** Gives a place one or more variants of its route, in one change. A place that isn't on the map yet gets the start as its location. */
export function addRoutes(replica: Replica, id: string, variants: Variant[]) {
  const now = replica.get("places", id) as Place | undefined; if (!now || now.deleted) return Promise.reject(new Error("This place isn't there any more."));
  const first = atEnd(replica.data().routes.filter((r) => !r.deleted && r.placeId === id)), [lon, lat] = variants[0].start, all = now.locations ?? [];
  return replica.commit(`${now.name}: route added`, [...variants.map((v, i): Op => ({ op: "create", collection: "routes", id: newId(), fields: { placeId: id, parts: v.parts, ...(v.name && { name: v.name }), ...(v.source && { source: v.source }), position: first + i } })),
    ...(all.some((l) => l.lat != null) ? [] : [{ op: "update", collection: "places", id, fields: { locations: { old: now.locations ?? null, new: [{ ...all[0], lat, lon, precision: "exact", source: "start of the route" }, ...all.slice(1)] } } } as Op])]);
}

type Placed = { id: string; position?: number };
/** The position for something new at the end of a list. */
export const atEnd = (list: Placed[]) => Math.max(0, ...list.map((x) => x.position ?? 0)) + 1;
/** Moves one entry of a list to stand after another one, or before all without one. Mostly only its own position is written: a
 *  number between its new neighbours. Only where there is none, the whole list is numbered anew. Positions stay above 0, which
 *  is stored as nothing. `write` turns a position into fields, for lists where it is kept elsewhere. */
export function orderOps<T extends Placed>(collection: Name, list: T[], id: string, after?: string, write = (x: T, position: number): Record<string, Edit> => ({ position: { old: x.position ?? null, new: position } })): Op[] {
  const moved = list.find((x) => x.id === id), rest = list.filter((x) => x.id !== id), at = after === undefined ? 0 : rest.findIndex((x) => x.id === after) + 1;
  if (!moved || (after !== undefined && !at) || list[at] === moved) return [];
  const op = (x: T, position: number): Op => ({ op: "update", collection, id: x.id, fields: write(x, position) });
  const before = at ? rest[at - 1].position : 0, next = at < rest.length ? rest[at].position : (before ?? 0) + 2;
  if (before !== undefined && next !== undefined) { const middle = (before + next) / 2; if (middle > before && middle < next && (at === 0 || before > 0)) return [op(moved, middle)]; }
  return [...rest.slice(0, at), moved, ...rest.slice(at)].flatMap((x, i) => (x.position === i + 1 ? [] : [op(x, i + 1)]));
}
/** What stands right before an entry, leaving out the one that is being moved. */
export const behind = (list: Placed[], moved: string, before?: string) => { const rest = list.filter((x) => x.id !== moved); return rest[rest.findIndex((x) => x.id === before) - 1]?.id; };
/** Moves one entry of a list by some steps. */
export function moveOps(collection: Name, list: Placed[], id: string, by: number): Op[] {
  const from = list.findIndex((x) => x.id === id), to = from + by; if (from < 0 || to < 0 || to >= list.length) return [];
  return orderOps(collection, list, id, list.filter((x) => x.id !== id)[to - 1]?.id);
}
/** Moves a place within the list of an area, whatever is its home: behind `after`, or where only a part of the list is shown
 *  and nothing of it stands before, right in front of `before`. */
export function orderPlace(replica: Replica, lib: Library, area: Place, id: string, after?: string, before?: string) {
  const list = lib.children(area.id).map((place) => ({ id: place.id, position: positionIn(place, area.id), place }));
  return replica.commit(`${area.name}: order`, orderOps("places", list, id, after ?? behind(list, id, before), ({ place }, position): Record<string, Edit> => (place.parentId === area.id ? { position: { old: place.position ?? null, new: position } }
    : { alsoPositions: { old: place.alsoPositions ?? null, new: { ...place.alsoPositions, [area.id]: position } } })));
}

const used = (replica: Replica, id: string) => ({ places: replica.data().places.filter((p) => !p.deleted && p.categoryIds?.includes(id)), links: replica.data().links.filter((l) => !l.deleted && l.categoryId === id) });
/** How many places, whatever their state, and links have this category. */
export const usedBy = (replica: Replica, id: string) => { const { places, links } = used(replica, id); return { places: places.length, links: links.length }; };
/** What a category is still found by, for the guesses and for agents: names it had, without the present one. */
const names = (now: string, ...before: (string | undefined)[]) => { const list = [...new Set(before.filter((n): n is string => !!n && n !== now))]; return list.length ? list : null; };
interface Kind { name: string; group: string; icon: string | null }
/** Makes a category, or changes one. `was` is what the form started from, and `icon` the one it shows now: after a new name it
 *  stays, whatever that name suggests. Into another group it comes as the last one, so that a group stays together. */
export async function saveCategory(replica: Replica, all: Category[], id: string | undefined, now: Kind, was: Kind, icon: string): Promise<string> {
  const c = id === undefined ? undefined : replica.get("categories", id), own = id ?? newId(), moves: Op[] = [];
  if (!c || now.group !== was.group) {
    const list = c ? all : [...all, { id: own } as Category], rest = list.filter((x) => x.id !== own), last = rest.findLastIndex((x) => x.group === now.group);
    moves.push(...orderOps("categories", list, own, (last < 0 ? rest.at(-1) : rest[last])?.id));
  }
  const mine = moves.find((op) => op.id === own), others = moves.filter((op) => op !== mine), position = mine?.op === "update" ? mine.fields.position.new : undefined;
  if (!c) { await replica.commit(`${now.name}: added`, [{ op: "create", collection: "categories", id: own, fields: { name: now.name, group: now.group, ...(now.icon && { icon: now.icon }), position: position ?? all.length + 1 } }, ...others]); return own; }
  const fields = changed({ id: own, ...was, otherNames: c.otherNames, position: c.position }, { ...now, ...(now.name !== was.name && { otherNames: names(now.name, ...(c.otherNames ?? []), c.name), ...(!c.builtIn && !now.icon && { icon }) }), ...(position !== undefined && { position }) });
  if (Object.keys(fields).length) await replica.commit(`${was.name}: ${Object.keys(fields).filter((f) => f !== "otherNames").map(fieldName).join(", ")}`, [{ op: "update", collection: "categories", id: own, fields }, ...others]);
  return own;
}
/** Puts everything of one category into another, and takes the first away: one change, so one Undo brings all of it back. */
export function mergeCategory(replica: Replica, from: Category, into: Category) {
  const { places, links } = used(replica, from.id);
  return replica.commit(`${from.name}: merged into ${into.name}`, [
    ...places.map((p): Op => ({ op: "update", collection: "places", id: p.id, fields: { categoryIds: { old: p.categoryIds, new: [...new Set(p.categoryIds!.map((id) => (id === from.id ? into.id : id)))] } } })),
    ...links.map((l): Op => ({ op: "update", collection: "links", id: l.id, fields: { categoryId: { old: from.id, new: into.id } } })),
    { op: "update", collection: "categories", id: into.id, fields: { otherNames: { old: into.otherNames ?? null, new: names(into.name, ...(into.otherNames ?? []), from.name, ...(from.otherNames ?? [])) } } },
    { op: "delete", collection: "categories", id: from.id, seen: replica.seen("categories", from.id) }]);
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

const removed = (replica: Replica, list: Picture[]) => list.flatMap((x) => removeOps(replica, "pictures", x.id));
const without = (p: Place, value: true | null): Op[] => ((p.noPicture ?? null) === value ? [] : [{ op: "update", collection: "places", id: p.id, fields: { noPicture: { old: p.noPicture ?? null, new: value } } }]);
/** Gives a place its picture. The one from before goes and a new record comes, so that two devices that choose at the same time
 *  never lead to a question. `file` is there when it was added on this device and the server doesn't have it yet. */
export function choosePicture(replica: Replica, lib: Library, p: Place, chosen: Pick<Picture, "file" | "source" | "credit">, file?: Waiting) {
  const now = lib.picturesOf(p); if (now[0]?.file === chosen.file) return Promise.resolve(undefined);
  return replica.commit(`${p.name}: picture`, [...removed(replica, now), { op: "create", collection: "pictures", id: newId(), fields: { placeId: p.id, file: chosen.file, ...(chosen.source && { source: chosen.source }), ...(chosen.credit && { credit: chosen.credit }), position: 1 } }, ...without(p, null)], file);
}
/** It has none, on purpose: it isn't asked for again. */
export const noPicture = (replica: Replica, lib: Library, p: Place) => replica.commit(`${p.name}: no picture`, [...removed(replica, lib.picturesOf(p)), ...without(p, true)]);
export const keepSmall = (replica: Replica, p: Place, picture: Picture) => editRecord(replica, "pictures", picture.id, { keepSmall: true }, p.name);

/** A single visit that says nothing but "I was there". Only such a one may go with one tap. */
export const onlyVisited = (list: Visit[]) => list.length === 1 && !list[0].date && !list[0].note && !list[0].tripId;
export function setVisited(replica: Replica, lib: Library, p: Place, on: boolean) {
  if (on) return replica.commit(`${p.name}: visited`, [{ op: "create", collection: "visits", id: newId(), fields: { placeId: p.id } }]);
  const visits = lib.visitsOf(p);
  if (!onlyVisited(visits)) return Promise.reject(new Error("These visits have a date, a note or a trip, so they aren't removed."));
  return replica.commit(`${p.name}: not visited`, visits.map((v: Visit): Op => ({ op: "delete", collection: "visits", id: v.id, seen: replica.seen("visits", v.id) })));
}
