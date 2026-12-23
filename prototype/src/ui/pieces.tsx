// Small shared pieces. How they look is decided by each direction's colours and type.
import { Ban, Check, ChevronDown, CircleCheck, Search, SlidersHorizontal, Star, Undo2, X } from "lucide-react";
import { Marked } from "marked";
import { useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { flag } from "../core/continents";
import { levels, type Folds, type Level } from "../core/fold";
import { ratingHints, ratingNames } from "../core/format";
import { isFiltering, type Filter, type Library } from "../core/library";
import type { Picture, Place, Rating } from "../core/model";
import { go } from "../core/nav";
import { dismiss, mediaBase, rate, undo, useLastChange } from "../core/store";
import { useSwitches } from "../core/switches";
import { CategoryIcon, groupColour } from "./icons";

export const wideScreen = () => innerWidth >= 900;
export const useWide = () => useSyncExternalStore((f) => { addEventListener("resize", f); return () => removeEventListener("resize", f); }, wideScreen);

/** A place's picture, or its category's icon on a quiet ground where there is none. */
export function Pic({ lib, place, pic = lib.cover(place), big, eager }: { lib: Library; place: Place; pic?: Picture; big?: boolean; eager?: boolean }) {
  const c = lib.category(place);
  if (pic) return <span className="pic"><img src={`${mediaBase}${pic.file}${big ? "" : "-s"}.webp`} alt="" loading={eager ? "eager" : "lazy"} decoding="async" /></span>;
  const code = place.countryCode;
  return <span className="pic none" style={{ "--c": `light-dark(${groupColour(c?.group)}, ${groupColour(c?.group, true)})` } as React.CSSProperties}>{code ? <span className="flag">{flag(code)}</span> : <CategoryIcon category={c} size={big ? 44 : 20} />}</span>;
}

export const Peak = ({ size = 13 }: { size?: number }) => <svg className="peak" width={size} height={size * 0.86} viewBox="0 0 14 12" aria-hidden><path d="M7 .8 13.4 11.4H.6Z" fill="currentColor" stroke="currentColor" strokeLinejoin="round" strokeWidth="1" /></svg>;
/** One, two or three peaks; or stars. A place that isn't rated shows nothing, because that says nothing about it. */
export function RatingMark({ rating, size = 12 }: { rating?: Rating; size?: number }) {
  const { scale } = useSwitches();
  if (!rating) return null;
  const stars = Math.max(1, rating), text = scale === "stars" ? `${stars} of 5 stars` : (ratingNames[rating] ?? "Good");
  return <span className={`rating r${rating}`} role="img" aria-label={text} title={text}>
    {scale === "stars" ? Array.from({ length: stars }, (_, i) => <Star key={i} size={size} fill="currentColor" strokeWidth={0} />)
      : rating === -1 ? <Ban size={size + 1} strokeWidth={2.2} /> : Array.from({ length: Math.max(1, rating - 2) }, (_, i) => <Peak key={i} size={size} />)}
  </span>;
}
export function RatingControl({ lib, place }: { lib: Library; place: Place }) {
  const { scale } = useSwitches(); const now = lib.rating(place);
  const set = (r: Rating) => rate(place, r === place.rating ? undefined : r);
  if (scale === "stars") return <div className="rate stars" role="group" aria-label="Rating">
    {([1, 2, 3, 4, 5] as Rating[]).map((r) => <button key={r} aria-pressed={now === r} aria-label={`${r} of 5`} className={now && now >= r ? "on" : ""} onClick={() => set(r)}><Star size={24} strokeWidth={1.6} fill={now && now >= r ? "currentColor" : "none"} /></button>)}
    <span className="hint">{now ? "" : "Not rated yet"}</span>
  </div>;
  return <div className="rate" role="group" aria-label="Rating">
    <div className="seg">{([-1, 3, 4, 5] as Rating[]).map((r) => <button key={r} aria-pressed={now === r} aria-label={ratingNames[r]} onClick={() => set(r)}>
      {r === -1 ? <Ban size={17} /> : <span className="peaks">{Array.from({ length: r - 2 }, (_, i) => <Peak key={i} size={14} />)}</span>}</button>)}</div>
    <span className="hint">{now ? <><b>{ratingNames[now]}</b>{ratingHints[now] && `, ${ratingHints[now]}`}</> : "Not rated yet"}</span>
  </div>;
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

// ---- lists: the level of detail, and what is folded. Kept per list while the app is open.
const kept = new Map<string, { level: Level; folds: Folds }>(); const watchers = new Set<() => void>();
export function useFolding(key: string, start: Level) {
  const read = () => kept.get(key) ?? kept.set(key, { level: start, folds: new Map() }).get(key)!;
  const now = useSyncExternalStore((f) => (watchers.add(f), () => void watchers.delete(f)), read);
  const put = (x: Partial<typeof now>) => { kept.set(key, { ...read(), ...x }); watchers.forEach((f) => f()); };
  return { ...now, setLevel: (level: Level) => put({ level, folds: new Map() }), setFolds: (folds: Folds) => put({ folds }) };
}
const levelNames: Record<Level, string> = { areas: "Areas", names: "Names", short: "Short", all: "All" };
export const LevelControl = ({ level, set, areas }: { level: Level; set: (l: Level) => void; areas: boolean }) => <div className="seg levels" role="group" aria-label="Level of detail">
  {levels.filter((l) => areas || l !== "areas").map((l) => <button key={l} aria-pressed={level === l || (!areas && level === "areas" && l === "names")} onClick={() => set(l)}>{levelNames[l]}</button>)}
</div>;

let filter: Filter = {}; const filterWatchers = new Set<() => void>();
export const setFilter = (f: Filter) => { filter = f; filterWatchers.forEach((x) => x()); };
export const useFilter = () => useSyncExternalStore((f) => (filterWatchers.add(f), () => void filterWatchers.delete(f)), () => filter);
export function FilterButton() {
  const f = useFilter(); const [open, setOpen] = useState(false); const n = +!!f.visited + +!!f.rating + (f.groups?.length ?? 0) + +!!f.inSeason;
  return <><button className={`round ${n ? "on" : ""}`} aria-label="Filter" onClick={() => setOpen(true)}><SlidersHorizontal size={20} />{n > 0 && <i>{n}</i>}</button>
    {open && <Sheet title="Show only" close={() => setOpen(false)}><Filters /></Sheet>}</>;
}
export function Filters() {
  const f = useFilter(); const { scale } = useSwitches(); const { visited, rating, groups = [], inSeason } = f;
  const Chip = ({ on, set, children }: { on: boolean; set: () => void; children: ReactNode }) => <button className="chip" aria-pressed={on} onClick={set}>{on && <Check size={15} />}{children}</button>;
  return <div className="filters">
    <h4>Been there</h4><div className="chips"><Chip on={visited === "no"} set={() => setFilter({ ...f, visited: visited === "no" ? undefined : "no" })}>Not visited</Chip><Chip on={visited === "yes"} set={() => setFilter({ ...f, visited: visited === "yes" ? undefined : "yes" })}>Visited</Chip></div>
    <h4>Rating</h4><div className="chips">{([3, 4, 5] as Rating[]).map((r) => <Chip key={r} on={rating === r} set={() => setFilter({ ...f, rating: rating === r ? undefined : r })}><RatingMark rating={r} />{scale === "stars" ? "" : ratingNames[r]}{r < 5 && " or better"}</Chip>)}</div>
    <h4>When</h4><div className="chips"><Chip on={!!inSeason} set={() => setFilter({ ...f, inSeason: !inSeason })}>In season now</Chip></div>
    <h4>What</h4><div className="chips">{["Sights", "Nature", "On the move", "Food & drink", "Shopping", "Going out", "Doing", "Good for", "Staying"].map((g) => <Chip key={g} on={groups.includes(g)} set={() => setFilter({ ...f, groups: groups.includes(g) ? groups.filter((x) => x !== g) : [...groups, g] })}>{g}</Chip>)}</div>
    {isFiltering(f) && <button className="plain" onClick={() => setFilter({})}>Show everything</button>}
  </div>;
}
/** What is being filtered, said above the list, with a way out. */
export function FilterNote({ shown }: { shown: number }) {
  const f = useFilter(); if (!isFiltering(f)) return null;
  const what = [f.visited && (f.visited === "yes" ? "visited" : "not visited"), f.rating && `${(ratingNames[f.rating] ?? "").toLowerCase()}${f.rating < 5 ? " or better" : ""}`, f.inSeason && "in season", ...(f.groups ?? []).map((g) => g.toLowerCase())].filter(Boolean).join(", ");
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
