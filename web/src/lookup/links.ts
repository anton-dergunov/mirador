// The places that a kept link is about, read by the server from the page: a reel, an article, a video (docs/architecture.md,
// "Looking up details"). They are only names to look for. Nothing is added by itself.
import { engine, replica } from "../app";
import { plain, type Library } from "../core/library";
import { kindOf } from "../core/shared";
import type { LinkRead, NamedPlace } from "../sync/server";

export type { LinkRead };

/** A link to a map says where something is, or nothing: there is no page to read. */
export const worthReading = (url: string) => kindOf(url) !== "map";

const kept = new Map<string, Promise<LinkRead>>(), MOST = 30;
/** What a page names is kept while the app is open: the same link is often pasted again, for the next place in it. */
export function readLink(url: string): Promise<LinkRead> {
  const before = kept.get(url); if (before) return before;
  const job = (async () => { const token = replica.meta.token; if (!token) throw new Error("This device isn't signed in."); return engine.server.readLink(token, url); })();
  // One that couldn't be read is asked again the next time.
  const drop = () => { if (kept.get(url) === job) kept.delete(url); }; kept.set(url, job); job.then((x) => { if (x.why) drop(); }, drop);
  while (kept.size > MOST) kept.delete(kept.keys().next().value!);
  return job;
}

const isOne = (places: NamedPlace[], typed: string) => { const t = plain(typed.trim()); return places.find((p) => plain(p.name) === t); };
export interface Suggested { /** What the search field starts with. */ fill?: string; /** What stands there as buttons. */ offer: NamedPlace[] }
/** A single name goes into the field, unless something stands there already, or the link has its place already. Whatever
 *  isn't in the field is offered, so a name that was cleared can be had back. */
export function suggest(places: NamedPlace[], typed: string, there: boolean): Suggested {
  const offer = isOne(places, typed) ? [] : places;
  return places.length === 1 && !typed.trim() && !there ? { fill: places[0]!.name, offer } : { offer };
}
/** The area that the page gives for a name, to look for both together. */
export const areaFor = (places: NamedPlace[], typed: string) => isOne(places, typed)?.area || undefined;
/** Whether one of my places has this name already. */
export const known = (lib: Library, { name }: NamedPlace) => [...lib.places.values()].some((p) => !p.state && [p.name, ...(p.otherNames ?? [])].some((n) => plain(n) === plain(name)));

const LONG = 90;
/** What is said when there is nothing to offer. A title helps to remember what the page was about. */
export function about({ title, places, why }: LinkRead): string {
  if (places.length) return ""; if (why) return `The page wasn't read: ${why}.`;
  return title ? `The page names no place: “${title.length > LONG ? `${title.slice(0, LONG).trimEnd()}…` : title}”` : "The page names no place.";
}
