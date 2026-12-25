// What stands around a list: how it is shown, what is folded, the filter, and the search field.
import { Check, ChevronDown, ChevronsDownUp, ChevronsUpDown, Funnel, LayoutGrid, ListTree, Search, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { allOpen, allShut, isOpen, toggled, type Folds } from "../core/fold";
import { isFiltering, type Filter, type Library, type Rating } from "../core/library";
import { setPref, usePrefs } from "../core/prefs";
import { CategoryIcon } from "./icons";
import { RatingMark } from "./pieces";

/** A value that stays while the app is open, whatever page is shown. */
export function lasting<T>(start: T) {
  let now = start; const watchers = new Set<() => void>(), watch = (f: () => void) => (watchers.add(f), () => void watchers.delete(f));
  return { set: (v: T) => { now = v; watchers.forEach((f) => f()); }, use: () => useSyncExternalStore(watch, () => now) };
}

/** Room for text and map side by side; otherwise the map is above the text. */
const wideScreen = () => innerWidth >= 900 || (innerWidth >= 640 && innerWidth > innerHeight);
const onResize = (f: () => void) => { addEventListener("resize", f); return () => removeEventListener("resize", f); };
export const useWide = () => useSyncExternalStore(onResize, wideScreen);

// ---- folding
const folding = new Map<string, Folds>(), foldWatchers = new Set<() => void>(), watchFolds = (f: () => void) => (foldWatchers.add(f), () => void foldWatchers.delete(f));
export function useFolding(key: string, start: Folds) {
  const now = useSyncExternalStore(watchFolds, () => folding.get(key) ?? start);
  const put = (f: Folds) => { folding.set(key, f); foldWatchers.forEach((x) => x()); };
  return { folds: now, toggle: (id: string) => put(toggled(now, id)), setAll: (open: boolean) => put(open ? allOpen : allShut) };
}
/** One part of a page that folds. `id` keeps it as it was left: the same one on several places keeps it for all of them.
 *  `start` is how it stands before the first tap; `held` keeps it open, because what is in it is being edited. */
export function Fold({ id, title, count, start = false, held, children }: { id: string; title: ReactNode; count?: ReactNode; start?: boolean; held?: boolean; children: ReactNode }) {
  const f = useFolding(`part:${id}`, start ? allOpen : allShut), open = isOpen(f.folds, id);
  if (held) return <section className="fold open"><div className="fold-head held"><ChevronDown size={18} /><span>{title}</span></div><div className="fold-body">{children}</div></section>;
  return <section className={`fold ${open ? "open" : ""}`}><button className="fold-head" aria-expanded={open} onClick={() => f.toggle(id)}><ChevronDown size={18} /><span>{title}</span>{count !== undefined && <em>{count}</em>}</button>{open && <div className="fold-body">{children}</div>}</section>;
}
/** The row above a list: fold or unfold everything, and at its end how the list is shown. `grouping` is there when the
 *  list has places of its own to group. */
export function ListTools({ folds, setAll, grouping, children }: { folds?: Folds; setAll: (open: boolean) => void; grouping?: { area: string; on: boolean }; children?: ReactNode }) {
  const { layout, grouped } = usePrefs(), open = !!folds && (folds.open || folds.except.size > 0), tiles = layout === "tiles";
  return <div className="list-tools">{folds && <button className="quiet-btn" onClick={() => setAll(!open)}>{open ? <ChevronsDownUp size={17} /> : <ChevronsUpDown size={17} />}{open ? "Fold all" : "Unfold all"}</button>}{children}<span className="gap" />
    {grouping && <button className="round" aria-label="Group by category" title="Group by category" aria-pressed={grouping.on} onClick={() => setPref("grouped", { ...grouped, [grouping.area]: !grouping.on })}><ListTree size={19} /></button>}
    <button className="round" aria-label="Tiles" title="Tiles" aria-pressed={tiles} onClick={() => setPref("layout", tiles ? "rows" : "tiles")}><LayoutGrid size={19} /></button></div>;
}

// ---- the filter: one for lists, search results and the map
const filter = lasting<Filter>({});
export const useFilter = filter.use;
/** Shows what is proposed among the places, or alone, or not at all. The rest of the filter stays. */
export const showProposals = (f: Filter, proposals?: Filter["proposals"]) => filter.set({ ...f, proposals });
export function FilterButton({ lib }: { lib: Library }) {
  const f = useFilter(), [open, setOpen] = useState(false), n = +!!f.proposals + +!!f.visited + +!!f.rating + +!!f.season + (f.groups?.length ?? 0);
  return <><button className="bar-btn" aria-label={n ? `Filter, ${n} on` : "Filter"} aria-pressed={n > 0} onClick={() => setOpen(true)}><Funnel size={18} /><span>Filter</span>{n > 0 && <i>{n}</i>}</button>
    {open && <Sheet title="Show only" close={() => setOpen(false)}><Filters lib={lib} /></Sheet>}</>;
}
const Chip = ({ on, set, children }: { on: boolean; set: () => void; children: ReactNode }) => <button className="chip" aria-pressed={on} onClick={set}>{on && <Check size={15} />}{children}</button>;
const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
function Filters({ lib }: { lib: Library }) {
  const f = useFilter(), { visited, rating, season, groups = [], categories = [] } = f, all = [...lib.categories.values()].filter((c) => !c.builtIn), put = (x: Filter) => filter.set({ ...f, ...x });
  return <div className="filters">
    {all.length > 0 && <h4>Type of place</h4>}<div className="chips">{[...new Set(all.map((c) => c.group))].map((g) => <Chip key={g} on={groups.includes(g)} set={() => put({ groups: flip(groups, g), categories: categories.filter((c) => lib.categories.get(c)?.group !== g) })}>{g}</Chip>)}</div>
    {groups.map((g) => { const inside = all.filter((c) => c.group === g); return inside.length > 1 && <div className="narrow-types" key={g}><small>{g}: everything, or only</small><div className="chips">{inside.map((c) => <Chip key={c.id} on={categories.includes(c.id)} set={() => put({ categories: flip(categories, c.id) })}><CategoryIcon category={c} size={16} />{c.name}</Chip>)}</div></div>; })}
    <h4>Been there</h4><div className="chips"><Chip on={visited === "no"} set={() => put({ visited: visited === "no" ? undefined : "no" })}>Not visited</Chip><Chip on={visited === "yes"} set={() => put({ visited: visited === "yes" ? undefined : "yes" })}>Visited</Chip></div>
    <h4>Rating</h4><div className="chips">{([3, 4, 5] as Rating[]).map((r) => <Chip key={r} on={rating === r} set={() => put({ rating: rating === r ? undefined : r })}><RatingMark rating={r} />{r < 5 && "or more"}</Chip>)}</div>
    <h4>Season</h4><div className="chips"><Chip on={!!season} set={() => put({ season: !season || undefined })}>In season now</Chip></div>
    {lib.proposed().length > 0 && <><h4>Proposed</h4><div className="chips"><Chip on={f.proposals === "with"} set={() => showProposals(f, f.proposals === "with" ? undefined : "with")}>Show with the others</Chip><Chip on={f.proposals === "only"} set={() => showProposals(f, f.proposals === "only" ? undefined : "only")}>Only proposed</Chip></div></>}
    {isFiltering(f) && <button className="plain" onClick={() => filter.set({})}>Show everything</button>}
  </div>;
}
/** What is being filtered, said above the list, with a way out. */
export function FilterNote({ lib, shown }: { lib: Library; shown: number }) {
  const f = useFilter(), only = f.proposals === "only";
  if (!isFiltering(f)) return f.proposals ? <p className="filter-note"><span>With proposed ones</span><button className="plain" onClick={() => showProposals(f, "only")}>Only these</button><button className="plain" onClick={() => showProposals(f)}>Hide them</button></p> : null;
  const types = (f.groups ?? []).flatMap((g) => { const only = (f.categories ?? []).flatMap((id) => { const c = lib.categories.get(id); return c?.group === g ? [c.name] : []; }); return only.length ? only : [g]; });
  const what = [only && "proposed", ...types.map((t) => t.toLowerCase()), f.visited && (f.visited === "yes" ? "visited" : "not visited"), f.rating && `${f.rating} stars${f.rating < 5 ? " or more" : ""}`, f.season && "in season now"].filter(Boolean).join(", ");
  return <p className="filter-note"><span>{shown} shown: {what}</span>{only && <button className="plain" onClick={() => showProposals(f, "with")}>With the others</button>}<button className="plain" onClick={() => filter.set({})}>Show everything</button></p>;
}

// ---- search. What is searched for stays while a result is open, so that Back returns to the results.
const searched = lasting("");
export const useSearch = searched.use;
export const SearchField = () => {
  const text = useSearch();
  return <label className="search"><Search size={19} /><input type="search" enterKeyHint="search" placeholder="Search places and notes" autoComplete="off" value={text} onChange={(e) => searched.set(e.target.value)} />
    {text && <button aria-label="Clear" onClick={() => searched.set("")}><X size={18} /></button>}</label>;
};

/** From below on the phone, in the middle on the tablet. */
export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className="sheet" aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { if (e.target === ref.current) close(); }}>
    <div className="sheet-in"><header><h3>{title}</h3><button className="round" aria-label="Close" onClick={close}><X size={21} /></button></header>{children}</div></dialog>;
}
