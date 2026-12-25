// Pictures to choose from, found by the server. What was found for a place is kept while the app is open, so that the next
// place of a round is there at once.
import { engine, replica } from "../app";
import type { Library } from "../core/library";
import type { Place } from "../model.gen";
import type { FoundPicture, PictureRound, TakenPicture } from "../sync/server";

export type { FoundPicture, PictureRound };
const token = () => { const t = replica.meta.token; if (!t) throw new Error("This device isn't signed in."); return t; };
export const previewPath = (id: string) => `/api/pictures/preview/${id}`;
/** What to look for. A country's name alone brings maps and flags. */
export const wordsFor = (lib: Library, p: Place) => (p.countryCode ? `${p.name} landscape` : lib.named(p));

const kept = new Map<string, Promise<PictureRound>>(), MOST = 60;
/** One round of candidates; `round` 0 is the first, and each "More" one further. `like` is the file that the place has now. */
export function look(lib: Library, p: Place, text: string, round: number, like?: string): Promise<PictureRound> {
  const key = [p.id, text, round, like].join("|"), known = kept.get(key); if (known) return known;
  const at = lib.at(p), job = (async () => engine.server.findPictures(token(), { text, round, like, links: lib.linksOf(p.id).slice(0, 20).map(({ url, kind }) => ({ url, kind })), ...(at && !p.countryCode && { at: [at[1], at[0]] as [number, number] }) }))();
  kept.set(key, job); job.catch(() => kept.delete(key)); while (kept.size > MOST) kept.delete(kept.keys().next().value!);
  return job;
}
/** Looks for the place that comes next, with its previews. */
export const ahead = (lib: Library, p: Place, like?: string) => void look(lib, p, wordsFor(lib, p), 0, like).then((r) => { for (const f of r.found.slice(0, 8)) new Image().src = previewPath(f.id); }, () => {});
/** What the server found is forgotten after a while, or when it starts again: then it is looked for once more. */
export const forget = (p: Place) => { for (const k of [...kept.keys()]) if (k.startsWith(`${p.id}|`)) kept.delete(k); };
export const take = (which: { id: string } | { url: string }): Promise<TakenPicture> => engine.server.takePicture(token(), which);
