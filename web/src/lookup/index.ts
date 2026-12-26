// Finding places on the internet, by name or by position, straight from the device (R77). The rest of the app knows only
// what stands here: which service answers is a matter of `photon.ts`, and another one would be another file like it.
import { photon } from "./photon";

/** Where something is, in words. */
export interface Region { countryCode?: string; country?: string; state?: string; county?: string; city?: string }
/** One place that was found. `kind` is OpenStreetMap's type, such as "tourism:museum". */
export interface Found extends Region { id: string; name: string; kind: string; at: [lon: number, lat: number]; address?: string }
/** What is around a position: named things, the nearest first, and the area even where nothing has a name. */
export interface Around { region?: Region; found: Found[] }
export interface Service {
  /** Where the data is from, kept with a location that was taken from it. */
  source: string;
  /** `near` prefers what is close to it, and never hides what is well known elsewhere. */
  search: (text: string, near: [number, number] | undefined, signal: AbortSignal | undefined) => Promise<Found[]>;
  reverse: (at: [number, number], signal: AbortSignal | undefined) => Promise<Around>;
}
const service: Service = photon;
export const SOURCE = service.source;

/** The service couldn't be reached, or refused. Nothing is wrong with what was asked. */
export class Unreachable extends Error { constructor() { super("The search on the internet didn't answer."); } }

const MOST = 200, known = new Map<string, Promise<unknown>>();
/** An answer is kept while the app is open: going back to a search asks nobody. A failure or a cancelled one isn't. */
function once<T>(key: string, signal: AbortSignal | undefined, ask: () => Promise<T>): Promise<T> {
  const before = known.get(key); if (before) return before as Promise<T>;
  const answer = ask(), drop = () => { if (known.get(key) === answer) known.delete(key); }; known.set(key, answer);
  // Cancelled and asked again at once: the new question must not get the cancelled answer.
  signal?.addEventListener("abort", drop); answer.then(() => signal?.removeEventListener("abort", drop), drop);
  if (known.size > MOST) known.delete(known.keys().next().value!);
  return answer;
}
export const forget = () => known.clear();

/** About 10 km: enough to prefer what is near, and all that the service gets to know. */
const roughly = (at?: [number, number]): [number, number] | undefined => at && [+at[0].toFixed(1), +at[1].toFixed(1)];
interface Options { near?: [number, number]; signal?: AbortSignal }
/** The texts are tried one after the other, until something is found: "Old Mill, Lower Lakes", then "Old Mill". */
export async function search(texts: string | string[], { near, signal }: Options = {}): Promise<Found[]> {
  const rough = roughly(near);
  for (const text of new Set([texts].flat().map((t) => t.trim()).filter(Boolean))) {
    const found = await once(`${text}|${rough}`, signal, () => service.search(text, rough, signal)); if (found.length) return found;
    signal?.throwIfAborted();
  }
  return [];
}
/** Several names of the same place, each a list of texts as above. What the first finds stands first, and each result once. One
 *  that gets no answer doesn't hold up the others, but then nothing found isn't certain. */
export async function searchEach(names: string[][], options: Options = {}): Promise<Found[]> {
  const said = await Promise.allSettled(names.map((texts) => search(texts, options))), all = said.flatMap((x) => (x.status === "fulfilled" ? x.value : [])), failed = said.find((x) => x.status === "rejected");
  if (!all.length && failed) throw failed.reason;
  return all.filter((x, i) => all.findIndex((y) => y.id === x.id) === i);
}
export const reverse = (at: [number, number], { signal }: Omit<Options, "near"> = {}): Promise<Around> => once(`@${at}`, signal, () => service.reverse(at, signal));
