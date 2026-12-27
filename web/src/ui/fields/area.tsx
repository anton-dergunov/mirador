// Choosing a place or an area: a search field, and below it the areas as a tree.
import { Check, ChevronDown, Search, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { flag } from "../../core/continents";
import type { Library } from "../../core/library";
import type { Place } from "../../model.gen";
import { CategoryIcon } from "../icons";

const MOST = 12;
const Name = ({ lib, p }: { lib: Library; p: Place }) => <>{p.countryCode ? <span className="flag">{flag(p.countryCode)}</span> : <CategoryIcon category={lib.category(p)} size={18} />}<span>{p.name}<small>{lib.path(p).map((x) => x.name).join(" › ")}</small></span></>;
const Field = ({ text, set, hint, focus }: { text: string; set: (s: string) => void; hint: string; focus?: boolean }) => <div className="search"><Search size={18} /><input type="search" aria-label={hint} placeholder={hint} autoComplete="off" autoFocus={focus} value={text} onChange={(e) => set(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />{text && <button type="button" aria-label="Clear" onClick={() => set("")}><X size={17} /></button>}</div>;

/** Any place, by its name; with `areas` those that hold others come first. `other` is what can be done with the words themselves. */
export function PlacePicker({ lib, choose, not = () => false, hint = "Find a place", areas, other }: { lib: Library; choose: (p: Place) => void; not?: (p: Place) => boolean; hint?: string; areas?: boolean; other?: (text: string) => ReactNode }) {
  const [text, set] = useState(""), all = text.trim() ? lib.search(text).filter((h) => !h.where && !not(h.place)) : [], found = (areas ? all.toSorted((a, b) => +lib.holds(b.place) - +lib.holds(a.place)) : all).slice(0, areas ? 6 : MOST);
  return <div className="picker"><Field text={text} set={set} hint={hint} focus /><ul>{found.map(({ place: p }) => <li key={p.id}><button type="button" onClick={() => choose(p)}><Name lib={lib} p={p} /></button></li>)}{text.trim() && other?.(text.trim())}</ul>{text.trim() && !found.length && !other && <p className="quiet small">Nothing found.</p>}</div>;
}

/** An area. The tree shows what holds places; the search finds anything, because anything can hold something. */
export function AreaPicker({ lib, value, choose, not = () => false, top = true, focus }: { lib: Library; value?: string | null; choose: (id: string | null) => void; not?: (p: Place) => boolean; top?: boolean; focus?: boolean }) {
  const start = value ? lib.places.get(value) : undefined, [text, set] = useState(""), [open, setOpen] = useState(() => new Set(start ? lib.path(start).map((p) => p.id) : []));
  const typed = text.trim(), found = typed ? lib.search(typed).filter((h) => !h.where && !not(h.place)).map((h) => h.place).sort((a, b) => +lib.holds(b) - +lib.holds(a)).slice(0, MOST) : [];
  const flip = (id: string) => setOpen((all) => { const next = new Set(all); if (!next.delete(id)) next.add(id); return next; });
  const branch = (id: string | undefined, depth: number, above: string[]) => lib.children(id).filter((p) => lib.holds(p) && !not(p) && !above.includes(p.id)).map((p) => {
    const inside = lib.children(p.id).some((x) => lib.holds(x) && !not(x)), shown = open.has(p.id);
    return <li key={p.id}><div style={{ paddingLeft: depth * 20 }}>{inside ? <button type="button" className="fold-it" aria-expanded={shown} aria-label={`${shown ? "Fold" : "Unfold"} ${p.name}`} onClick={() => flip(p.id)}><ChevronDown size={17} className={shown ? "" : "shut-arrow"} /></button> : <span className="fold-it" />}
      <button type="button" aria-pressed={p.id === value} onClick={() => choose(p.id)}>{p.countryCode && <span className="flag">{flag(p.countryCode)}</span>}<span>{p.name}</span>{p.id === value && <Check size={17} />}</button></div>{shown && inside && <ul>{branch(p.id, depth + 1, [...above, p.id])}</ul>}</li>;
  });
  return <div className="picker"><Field text={text} set={set} hint="Find an area" focus={focus} />
    {typed ? <ul>{found.map((p) => <li key={p.id}><button type="button" aria-pressed={p.id === value} onClick={() => choose(p.id)}><Name lib={lib} p={p} /></button></li>)}{!found.length && <li className="quiet small">Nothing found.</li>}</ul>
      : <ul className="tree">{top && <li><div><span className="fold-it" /><button type="button" aria-pressed={!value} onClick={() => choose(null)}><span>No area (top level)</span>{!value && <Check size={17} />}</button></div></li>}{branch(undefined, 0, [])}</ul>}</div>;
}
