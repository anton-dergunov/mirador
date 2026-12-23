// The records as loaded, plus this device's own edits on top. Nothing is sent anywhere; Reset forgets the edits.
import { useMemo, useSyncExternalStore } from "react";
import { Library } from "./library";
import { names, type Collections, type Data, type Name, type Place, type Rating, type TripItem } from "./model";
import { useSwitches } from "./switches";

const KEY = "mirador-mockup-edits";
type Edits = { [K in Name]?: Record<string, Partial<Collections[K]>> };
let base: Data | undefined; let merged: Data | undefined; let edits: Edits = {}; let before: { edits: Edits; what: string } | undefined;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
const subscribe = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));

function merge() {
  merged = Object.fromEntries(names.map((name) => {
    const mine = { ...(edits[name] as Record<string, object> | undefined) };
    const list = (base![name] as { id: string }[]).map((r) => { const e = mine[r.id]; delete mine[r.id]; return e ? { ...r, ...e } : r; });
    return [name, [...list, ...Object.values(mine)]];
  })) as unknown as Data;
  tell();
}

export let mediaBase = "";
export async function load() {
  let answer = await fetch("private/data.json").catch(() => undefined);
  mediaBase = "private/pictures/";
  if (!answer?.ok || new URLSearchParams(location.search).has("sample")) { answer = await fetch("sample/data.json"); mediaBase = "sample/pictures/"; }
  base = { ...Object.fromEntries(names.map((n) => [n, []])), ...(await answer.json()) } as Data;
  try { edits = JSON.parse(localStorage.getItem(KEY) ?? "{}"); } catch { edits = {}; }
  merge();
}

/** One change, with a word for the undo message. */
export function change(what: string, list: { [K in Name]: [K, string, Partial<Collections[K]>] }[Name][]) {
  before = { edits, what };
  const next = { ...edits } as Record<string, Record<string, object>>;
  for (const [name, id, fields] of list) next[name] = { ...next[name], [id]: { ...next[name]?.[id], ...fields, id } };
  edits = next as Edits;
  localStorage.setItem(KEY, JSON.stringify(edits));
  merge();
}
export function undo() { if (before) { edits = before.edits; before = undefined; localStorage.setItem(KEY, JSON.stringify(edits)); merge(); } }
export function dismiss() { before = undefined; merged = { ...merged! }; tell(); }
export function reset() { edits = {}; before = undefined; localStorage.removeItem(KEY); merge(); }
export const useLastChange = () => useSyncExternalStore(subscribe, () => before?.what);

export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), (n) => "0123456789abcdefghijklmnopqrstuvwxyz"[n % 36]).join("");

export function useLibrary(): Library {
  const data = useSyncExternalStore(subscribe, () => merged!);
  const { ratings, group } = useSwitches();
  return useMemo(() => new Library(data, ratings === "filled", group === "off" ? Infinity : +group), [data, ratings, group]);
}

// ---- what can be changed in the mockup
export const rate = (p: Place, rating?: Rating) => change(rating ? "Rated" : "Rating removed", [["places", p.id, { rating }]]);
export function setVisited(lib: Library, p: Place, on: boolean) {
  if (on) return change("Marked as visited", [["visits", newId(), { placeId: p.id }]]);
  change("Visits removed", lib.visitsOf(p).map((v) => ["visits", v.id, { deleted: true }]));
}
export const addVisit = (p: Place, date?: string, note?: string) => change("Visit added", [["visits", newId(), { placeId: p.id, date: date || undefined, note: note || undefined }]]);
export const setNote = (p: Place, note: string) => change("Note saved", [["places", p.id, { note: note.trim() || undefined }]]);
/** A tick at a place in a trip is a visit, with the trip and, when the trip has dates, that day's date. */
export function tick(lib: Library, i: TripItem, date?: string) {
  const on = !lib.ticked(i);
  if (!i.placeId) return change(on ? "Done" : "Not done", [["tripItems", i.id, { done: on }]]);
  const place = lib.places.get(i.placeId)!;
  if (on) return change("Visited", [["visits", newId(), { placeId: i.placeId, tripId: i.tripId, date }]]);
  change("Visit removed", lib.visitsOf(place).filter((v) => v.tripId === i.tripId).map((v) => ["visits", v.id, { deleted: true }]));
}
