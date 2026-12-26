// Looking for a place on the internet: one field for a name, an address or a pasted link, and what was found, numbered as on the map.
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { already, guessCategory } from "../core/guess";
import type { Library } from "../core/library";
import { parseSpot } from "../core/spot";
import { searchEach, type Found, type Region } from "../lookup";
import type { Place } from "../model.gen";
import { CategoryIcon } from "./icons";

export interface Looked { found: Found[]; state: "" | "looking" | "none" | "failed" }
const PAUSE = 350, nobody: Found[] = [];
/** Three letters say enough to look for; in Chinese or Japanese already two. A link or numbers aren't looked for. */
const enough = (t: string) => t.length >= (/[\u2e80-\u9fff\uac00-\ud7af]/.test(t) ? 2 : 3) && !/^(https?:|geo:)/i.test(t) && !parseSpot(t);
/** Looks while somebody types, after a short pause. `or` is a second text, for when the first finds nothing. `names` takes the
 *  place of both: several names of the same place, which are all looked for. It has to stay the same object while nothing changes. */
export function useFinder(text: string, { near, or, names }: { near?: [number, number]; or?: string; names?: string[][] } = {}): Looked {
  const typed = text.trim(), about = near?.map((x) => x.toFixed(1)).join(), [now, set] = useState<Looked>({ found: nobody, state: "" });
  useEffect(() => {
    if (!enough(typed)) return set({ found: nobody, state: "" });
    const stop = new AbortController(); set((was) => ({ ...was, state: "looking" }));
    const wait = setTimeout(() => searchEach(names ?? [[typed, or ?? ""]], { near, signal: stop.signal }).then((found) => { if (!stop.signal.aborted) set({ found, state: found.length ? "" : "none" }); }, () => { if (!stop.signal.aborted) set({ found: nobody, state: "failed" }); }), PAUSE);
    return () => { clearTimeout(wait); stop.abort(); };
  }, [typed, or, names, about]);
  return now;
}

export const FinderField = ({ label, hint, text, set, focus }: { label: string; hint: string; text: string; set: (t: string) => void; focus?: boolean }) => <div className="search finder"><Search size={19} /><input type="search" enterKeyHint="search" aria-label={label} placeholder={hint} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} autoFocus={focus} value={text} onChange={(e) => set(e.target.value)}
  onKeyDown={(e) => { if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.currentTarget.blur(); /* The keyboard goes, and the results can be seen. */ } }} />{text && <button type="button" aria-label="Clear" onClick={() => set("")}><X size={18} /></button>}</div>;

const said = (kind: string) => { const [key, value] = kind.split(":"); return (value === "yes" ? key : value).replaceAll("_", " "); };
/** Where it is, from the city to the country, each name once. */
export const regionLine = (r: Region) => [...new Set([r.city ?? r.county, r.state, r.country].filter(Boolean))].join(", ");
/** `choose` gets a result; one of my own places, if it is one, goes to `mine`. */
export function FoundList({ lib, found, chosen, choose, mine }: { lib: Library; found: Found[]; chosen?: string; choose: (f: Found) => void; mine?: (p: Place) => void }) {
  const list = useMemo(() => found.map((f) => ({ f, category: guessCategory(lib, f), own: mine && already(lib, f) })), [lib, found]);
  return list.length ? <ol className="found-list" aria-label="Found on the internet">{list.map(({ f, category, own }, i) => <li key={f.id}><button type="button" aria-pressed={chosen === undefined ? undefined : chosen === f.id} onClick={() => (own ? mine!(own) : choose(f))}><i>{i + 1}</i><span><b>{f.name}</b><small>{own ? "Already in your places" : [category ? category.name : said(f.kind), regionLine(f)].filter(Boolean).join(" · ")}</small></span><CategoryIcon category={category} size={18} /></button></li>)}</ol> : null;
}
/** What is to be said about the search: never an error, because everything else still works. */
export function Status({ looked, text, children }: { looked: Looked; text: string; children?: ReactNode }) {
  const t = text.trim(), link = /^https?:/i.test(t) && !parseSpot(t);
  const words = link ? "This link says no position. Open it in the browser, and copy the longer address from there." : looked.state === "looking" ? (looked.found.length ? "" : "Looking…") : looked.state === "failed" ? "The internet can't be searched now. Everything else works." : looked.state === "none" ? `Nothing found on the internet for “${t}”.` : "";
  return words ? <p className="quiet small finder-says" role="status">{words}{children}</p> : null;
}
