// The details of a place, looked up by the server (docs/architecture.md, "Looking up details"). What is offered, and what is
// ticked beforehand, is decided here; nothing is stored before somebody takes it.
import { engine, replica } from "../app";
import { distance, type Library } from "../core/library";
import { samePage } from "../core/shared";
import type { Place } from "../model.gen";
import type { Details, DetailsAsk, FoundDetail } from "../sync/server";

export type { Details, FoundDetail };
/** One line to tick. `now` says that the place has another value already, which this one would replace. */
export interface Offer { id: string; row: FoundDetail; now: boolean; ticked: boolean }

/** Farther than this from an approximate position (in km), it is another place of the same name. */
const ELSEWHERE = 10;
const rough = (p: Place) => p.locations?.find((l) => l.lat != null)?.precision === "approximate";
/** The server takes only what is within 200 m of a position, so an approximate one isn't sent: then the exact one is looked for too. */
export function askFor(lib: Library, p: Place): DetailsAsk {
  const at = rough(p) ? undefined : lib.at(p), links = lib.linksOf(p.id).toSorted((a, b) => +(b.kind === "official") - +(a.kind === "official"));
  return { names: [p.name, ...(p.otherNames ?? [])].slice(0, 10), area: lib.areaName(p) ?? "", links: links.slice(0, 20).map(({ url, kind }) => ({ url, kind })), ...(at && { at: [at[1], at[0]] }) };
}

const kept = new Map<string, Promise<Details>>(), MOST = 60;
/** What was found for a place is kept while the app is open, as long as nothing changes that was asked with. */
export function lookUp(lib: Library, p: Place): Promise<Details> {
  const ask = askFor(lib, p), key = JSON.stringify([p.id, ask, lib.asksGoogle]), known = kept.get(key); if (known) return known;
  const job = (async () => { const token = replica.meta.token; if (!token) throw new Error("This device isn't signed in."); return engine.server.lookUp(token, ask); })();
  kept.set(key, job); job.catch(() => kept.delete(key)); while (kept.size > MOST) kept.delete(kept.keys().next().value!);
  return job;
}

const plain = (s?: string | null) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
/** Whether the place has something of this kind, and whether it is the same. */
function present(lib: Library, p: Place, x: FoundDetail): "none" | "same" | "other" {
  if (x.kind === "site") return lib.linksOf(p.id).some((l) => samePage(l.url, x.value)) ? "same" : "none";      // One more link replaces nothing.
  if (x.kind === "summary") return p.summary ? "same" : "none";      // Words that are there are never offered to be replaced.
  if (x.kind === "location") return lib.at(p) ? "other" : "none";
  if (x.kind === "duration") { const d = p.duration; return !d ? "none" : d.min === x.value.min && (d.max ?? d.min) === (x.value.max ?? x.value.min) && d.unit === x.value.unit ? "same" : "other"; }
  const fact = p.facts?.[x.kind]; return !fact ? "none" : plain(fact.text) === plain(x.value) ? "same" : "other";
}
/** What there is to take. Only what is certain and replaces nothing is ticked. `away` is how far (in km) from the approximate
 *  position the place was found, if that is too far to be the same one: then nothing is offered. */
export function offers(lib: Library, p: Place, { found }: Details): { list: Offer[]; away?: number } {
  const at = lib.at(p), spot = found.find((x) => x.kind === "location"), far = at && spot?.kind === "location" ? distance(at, [spot.value.lon, spot.value.lat]) : 0;
  if (far > ELSEWHERE) return { list: [], away: far };
  const list = found.map((row, i) => ({ id: `${row.kind}:${i}`, row, is: present(lib, p, row) })).filter((x) => x.is !== "same");
  return { list: list.map(({ id, row, is }) => ({ id, row, now: is === "other", ticked: row.sure && is === "none" && found.filter((x) => x.kind === row.kind && x.sure).length === 1 })) };
}
/** Ticks a line or unticks it. Of several values for the same thing only one can be taken. */
export const tick = (list: Offer[], on: string[], x: Offer): string[] => (on.includes(x.id) ? on.filter((id) => id !== x.id) : [...on.filter((id) => list.find((o) => o.id === id)?.row.kind !== x.row.kind), x.id]);
