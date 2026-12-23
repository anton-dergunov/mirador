// Small shared pieces.
import { Check, ChevronDown, ChevronsDownUp, ChevronsUpDown, CircleCheck, Funnel, LayoutGrid, Rows3, Search, Star, Undo2, X } from "lucide-react";
import { Marked } from "marked";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { flag } from "../core/continents";
import { allOpen, allShut, toggled, type Folds } from "../core/fold";
import { isFiltering, type Filter, type Library } from "../core/library";
import type { Picture, Place, Rating } from "../core/model";
import { go } from "../core/nav";
import { dismiss, mediaBase, rate, undo, useLastChange } from "../core/store";
import { setPref, usePrefs } from "../core/prefs";
import { CategoryIcon, groupColour } from "./icons";

/** Room for text and map side by side; otherwise the map is above the text. */
export const wideScreen = () => innerWidth >= 900 || (innerWidth >= 640 && innerWidth > innerHeight);
export const useWide = () => useSyncExternalStore((f) => { addEventListener("resize", f); return () => removeEventListener("resize", f); }, wideScreen);

/** A place's picture, or its category's icon on a quiet ground where there is none. */
export function Pic({ lib, place, pic = lib.cover(place), big, eager }: { lib: Library; place: Place; pic?: Picture; big?: boolean; eager?: boolean }) {
  const c = lib.category(place);
  if (pic) return <span className="pic"><img src={`${mediaBase}${pic.file}${big ? "" : "-s"}.webp`} alt="" loading={eager ? "eager" : "lazy"} decoding="async" /></span>;
  const code = place.countryCode;
  return <span className="pic none" style={{ "--c": `light-dark(${groupColour(c?.group)}, ${groupColour(c?.group, true)})` } as React.CSSProperties}>{code ? <span className="flag">{flag(code)}</span> : <CategoryIcon category={c} size={big ? 44 : 20} />}</span>;
}

/** Filled stars only. A place that isn't rated shows nothing, because that says nothing about it. */
export const RatingMark = ({ rating, size = 13 }: { rating?: Rating; size?: number }) => rating ? <span className="rating" role="img" aria-label={`${rating} of 5 stars`} title={`${rating} of 5 stars`}>
  {Array.from({ length: rating }, (_, i) => <Star key={i} size={size} fill="currentColor" strokeWidth={0} />)}</span> : null;
/** Five small stars. Tapping the present one again removes the rating. */
export function RatingControl({ lib, place }: { lib: Library; place: Place }) {
  const now = lib.rating(place) ?? 0;
  return <div className="rate" role="group" aria-label="Rating">{([1, 2, 3, 4, 5] as Rating[]).map((r) => <button key={r} aria-pressed={now === r} aria-label={`${r} of 5`} className={now >= r ? "on" : ""} onClick={() => rate(place, r === place.rating ? undefined : r)}>
    <Star size={19} strokeWidth={1.6} fill={now >= r ? "currentColor" : "none"} /></button>)}</div>;
}
export const VisitedMark = ({ on }: { on: boolean }) => (on ? <span className="visited" role="img" aria-label="Visited" title="Visited"><CircleCheck size={16} strokeWidth={2.2} /></span> : null);

const escape = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const md = new Marked({ gfm: true, breaks: true, renderer: { html: ({ text }) => escape(text), image: ({ text }) => escape(text) } });
/** Formatted text. A link to place:ID opens that place; anything that isn't a web address is shown as text. */
export function Text({ children, inline }: { children: string; inline?: boolean }) {
  const click = (e: MouseEvent) => {
    const href = (e.target as Element).closest("a")?.getAttribute("href"); if (!href?.startsWith("place:")) return;
    e.preventDefault(); e.stopPropagation(); go({ place: href.slice(6) });
  };
  const html = (inline ? md.parseInline(children) : md.parse(children)) as string;
  const safe = html.replace(/<a href="(?!https?:|place:)[^"]*"/g, "<a").replaceAll('<a href="http', '<a target="_blank" rel="noreferrer" href="http');
  return inline ? <span className="text" onClick={click} dangerouslySetInnerHTML={{ __html: safe }} /> : <div className="text" onClick={click} dangerouslySetInnerHTML={{ __html: safe }} />;
}

// ---- lists: what is folded, and how far they were scrolled. Kept per list while the app is open.
const kept = new Map<string, Folds>(); const watchers = new Set<() => void>();
export function useFolding(key: string, start: Folds) {
  const now = useSyncExternalStore((f) => (watchers.add(f), () => void watchers.delete(f)), () => kept.get(key) ?? start);
  const put = (f: Folds) => { kept.set(key, f); watchers.forEach((x) => x()); };
  return { folds: now, toggle: (id: string) => put(toggled(now, id)), setAll: (open: boolean) => put(open ? allOpen : allShut) };
}
const scrolled = new Map<string, number>();
/** A page that scrolls. With `keep` it comes back where it was left; `reveal` also makes sure that the last opened place is in sight. */
export function Scroll({ keep, reveal, children }: { keep?: string; reveal?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ref.current!.scrollTop = (keep && scrolled.get(keep)) || 0; if (reveal) ref.current!.querySelector(".last")?.scrollIntoView({ block: "nearest" }); }, [keep]);
  return <div className="scroll" ref={ref} onScroll={(e) => { if (keep) scrolled.set(keep, e.currentTarget.scrollTop); }}>{children}</div>;
}
/** The row above a list: how it is shown, and fold or unfold everything. */
export function ListTools({ folds, setAll }: { folds?: Folds; setAll?: (open: boolean) => void }) {
  const { layout } = usePrefs(), open = !!folds && (folds.open || folds.except.size > 0);
  return <div className="list-tools"><div className="seg" role="group" aria-label="Show as">
    <button aria-pressed={layout === "rows"} onClick={() => setPref("layout", "rows")}><Rows3 size={17} />Rows</button><button aria-pressed={layout === "tiles"} onClick={() => setPref("layout", "tiles")}><LayoutGrid size={17} />Tiles</button></div>
    {folds && setAll && <button className="quiet-btn" onClick={() => setAll(!open)}>{open ? <ChevronsDownUp size={17} /> : <ChevronsUpDown size={17} />}{open ? "Fold all" : "Unfold all"}</button>}</div>;
}

let filter: Filter = {}; const filterWatchers = new Set<() => void>();
export const setFilter = (f: Filter) => { filter = f; filterWatchers.forEach((x) => x()); };
export const useFilter = () => useSyncExternalStore((f) => (filterWatchers.add(f), () => void filterWatchers.delete(f)), () => filter);
export function FilterButton({ lib }: { lib: Library }) {
  const f = useFilter(); const [open, setOpen] = useState(false); const n = +!!f.visited + +!!f.rating + (f.groups?.length ?? 0);
  return <><button className="bar-btn" aria-pressed={n > 0} onClick={() => setOpen(true)}><Funnel size={18} /><span>Filter</span>{n > 0 && <i>{n}</i>}</button>
    {open && <Sheet title="Show only" close={() => setOpen(false)}><Filters lib={lib} /></Sheet>}</>;
}
const Chip = ({ on, set, children }: { on: boolean; set: () => void; children: ReactNode }) => <button className="chip" aria-pressed={on} onClick={set}>{on && <Check size={15} />}{children}</button>;
export function Filters({ lib }: { lib: Library }) {
  const f = useFilter(); const { visited, rating, groups = [], categories = [] } = f; const all = [...lib.categories.values()].filter((c) => !c.builtIn);
  const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  return <div className="filters">
    <h4>Type of place</h4><div className="chips">{[...new Set(all.map((c) => c.group))].map((g) => <Chip key={g} on={groups.includes(g)} set={() => setFilter({ ...f, groups: flip(groups, g), categories: categories.filter((c) => lib.categories.get(c)?.group !== g) })}>{g}</Chip>)}</div>
    {groups.map((g) => { const inside = all.filter((c) => c.group === g); return inside.length > 1 && <div className="narrow-types" key={g}><small>{g}: everything, or only</small><div className="chips">{inside.map((c) => <Chip key={c.id} on={categories.includes(c.id)} set={() => setFilter({ ...f, categories: flip(categories, c.id) })}><CategoryIcon category={c} size={16} />{c.name}</Chip>)}</div></div>; })}
    <h4>Been there</h4><div className="chips"><Chip on={visited === "no"} set={() => setFilter({ ...f, visited: visited === "no" ? undefined : "no" })}>Not visited</Chip><Chip on={visited === "yes"} set={() => setFilter({ ...f, visited: visited === "yes" ? undefined : "yes" })}>Visited</Chip></div>
    <h4>Rating</h4><div className="chips">{([3, 4, 5] as Rating[]).map((r) => <Chip key={r} on={rating === r} set={() => setFilter({ ...f, rating: rating === r ? undefined : r })}><RatingMark rating={r} />{r < 5 && "or more"}</Chip>)}</div>
    {isFiltering(f) && <button className="plain" onClick={() => setFilter({})}>Show everything</button>}
  </div>;
}
/** What is being filtered, said above the list, with a way out. */
export function FilterNote({ lib, shown }: { lib: Library; shown: number }) {
  const f = useFilter(); if (!isFiltering(f)) return null;
  const types = (f.groups ?? []).flatMap((g) => { const only = (f.categories ?? []).map((c) => lib.categories.get(c)!).filter((c) => c.group === g); return only.length ? only.map((c) => c.name) : [g]; });
  const what = [...types.map((t) => t.toLowerCase()), f.visited && (f.visited === "yes" ? "visited" : "not visited"), f.rating && `${f.rating} stars${f.rating < 5 ? " or more" : ""}`].filter(Boolean).join(", ");
  return <p className="filter-note"><span>{shown} shown: {what}</span><button className="plain" onClick={() => setFilter({})}>Show everything</button></p>;
}
export const SearchField = ({ value, set, focus }: { value: string; set: (s: string) => void; focus?: boolean }) => <label className="search"><Search size={19} /><input type="search" enterKeyHint="search" placeholder="Search places and notes" value={value} autoFocus={focus} onChange={(e) => set(e.target.value)} />
  {value && <button aria-label="Clear" onClick={() => set("")}><X size={18} /></button>}</label>;

/** From below on the phone, in the middle on the tablet. */
export function Sheet({ title, close, children, className = "" }: { title: string; close: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return <dialog ref={ref} className={`sheet ${className}`} onCancel={(e) => { e.preventDefault(); close(); }} onClick={(e) => { e.stopPropagation(); if (e.target === ref.current) close(); }}>
    <div className="sheet-in"><header><h3>{title}</h3><button className="round" aria-label="Close" onClick={close}><X size={21} /></button></header>{children}</div>
  </dialog>;
}
export function Fold({ title, count, open: start = false, children }: { title: ReactNode; count?: ReactNode; open?: boolean; children: ReactNode }) {
  const [open, set] = useState(start);
  return <section className={`fold ${open ? "open" : ""}`}><button className="fold-head" aria-expanded={open} onClick={() => set(!open)}><ChevronDown size={18} /><span>{title}</span>{count !== undefined && <em>{count}</em>}</button>{open && <div className="fold-body">{children}</div>}</section>;
}
export function Toast() {
  const what = useLastChange();
  useEffect(() => { if (!what) return; const t = setTimeout(dismiss, 6000); return () => clearTimeout(t); }, [what]);
  return what ? <div className="toast" role="status">{what}<button onClick={undo}><Undo2 size={17} />Undo</button></div> : null;
}
