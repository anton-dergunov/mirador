// A foldable list of an area: headings for areas, groups by category when it is long, and places as rows or tiles.
import { ArrowRight, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { headingOpen, rowDetail, toggled, type Folds, type Level } from "../core/fold";
import { duration, km, monthSpan } from "../core/format";
import { isFiltering, type Filter, type Library } from "../core/library";
import type { Category, Place } from "../core/model";
import { CategoryIcon } from "./icons";
import { Links } from "./place";
import { Pic, RatingMark, Text, VisitedMark } from "./pieces";

export type Node = { kind: "area"; place: Place; kids: Node[]; count: number } | { kind: "group"; category?: Category; kids: Node[]; count: number } | { kind: "leaf"; place: Place };

/** What to show under an area. With a filter only what fits is left, and the headings above it. */
export function nodes(lib: Library, places: Place[], filter: Filter, seen: string[] = []): Node[] {
  const on = isFiltering(filter);
  const make = (p: Place): Node | undefined => {
    const fits = !on || lib.matches(p, filter);
    if (!lib.holds(p) || seen.includes(p.id)) return fits && !(on && lib.isArea(p)) ? { kind: "leaf", place: p } : undefined;
    const kids = nodes(lib, lib.children(p.id), filter, [...seen, p.id]);
    if (on && !kids.length) return fits && !lib.isArea(p) ? { kind: "leaf", place: p } : undefined;
    return { kind: "area", place: p, kids, count: on ? size(kids) : lib.below(p.id).length };
  };
  const groups = lib.groups(places);
  if (!groups) return places.flatMap((p) => make(p) ?? []);
  return groups.flatMap(({ category, places }) => { const kids = places.flatMap((p) => make(p) ?? []); return kids.length ? [{ kind: "group" as const, category, kids, count: size(kids) }] : []; });
}
export const size = (list: Node[]): number => list.reduce((n, x) => n + (x.kind === "leaf" ? 1 : x.count), 0);

export const factsLine = (lib: Library, p: Place) => {
  const s = lib.season(p);
  return [duration(p.duration), p.distanceKm && km(p.distanceKm), p.ascentM && `${p.ascentM} m up`, s?.months?.length && monthSpan(s.months), p.locations?.[0]?.label].filter(Boolean).join(" · ");
};

interface Props {
  lib: Library; list: Node[]; level: Level; folds: Folds; setFolds: (f: Folds) => void; layout: "rows" | "tiles";
  open: (p: Place) => void; enter: (p: Place) => void; selected?: string; within?: string; depth?: number; numbers?: Map<string, string>;
}
export function Tree(props: Props) {
  const { lib, list, level, folds, setFolds, layout, enter, within, depth = 0 } = props; const out: ReactNode[] = [];
  let run: Place[] = [];
  const flush = () => {
    if (!run.length) return;
    const pictured = layout === "tiles" ? run.filter((p) => lib.cover(p)) : [], bare = layout === "tiles" ? run.filter((p) => !lib.cover(p)) : run;
    if (pictured.length) out.push(<div className={`tiles l-${level}`} key={`t${out.length}`}>{pictured.map((p) => <Tile key={p.id} {...props} place={p} />)}</div>);
    if (bare.length) out.push(<div className={`rows ${layout === "tiles" ? "beside" : ""} l-${level}`} key={`r${out.length}`}>{bare.map((p) => <Row key={p.id} {...props} place={p} />)}</div>);
    run = [];
  };
  for (const n of list) {
    if (n.kind === "leaf") { run.push(n.place); continue; }
    flush();
    const id = n.kind === "area" ? n.place.id : `${within ?? "top"}:${n.category?.id ?? "none"}`, isOpen = headingOpen(level, folds, id);
    const about = n.kind === "group" && within ? lib.linksOf(within, n.category?.id ?? "-") : [];
    out.push(<section className={`node ${n.kind} d${Math.min(depth, 4)} ${isOpen ? "open" : "shut"}`} key={id}>
      <div className="head">
        <button className="fold-it" aria-expanded={isOpen} onClick={() => setFolds(toggled(folds, id, isOpen))}>
          <ChevronDown className="chev" size={18} />
          {n.kind === "area" ? <Pic lib={lib} place={n.place} /> : <span className="gic"><CategoryIcon category={n.category} size={19} /></span>}
          <span className="name">{n.kind === "area" ? n.place.name : (n.category?.name ?? "And also")}</span>
          <span className="n">{n.count}</span>
        </button>
        {n.kind === "area" && <button className="enter" aria-label={`Open ${n.place.name}`} onClick={() => enter(n.place)}><ArrowRight size={19} /></button>}
      </div>
      {isOpen && <div className="kids">
        {n.kind === "area" && level !== "names" && level !== "areas" && (n.place.summary || n.place.note) && <div className="intro"><Text>{n.place.summary ?? n.place.note!}</Text></div>}
        {about.length > 0 && <Links links={about} few={level === "all" ? 99 : 2} />}
        <Tree {...props} list={n.kids} within={n.kind === "area" ? n.place.id : within} depth={depth + 1} />
      </div>}
    </section>);
  }
  flush();
  return <>{out}</>;
}

export function Marks({ lib, place }: { lib: Library; place: Place }) { return <span className="marks"><RatingMark rating={lib.rating(place)} /><VisitedMark on={lib.visited(place)} /></span>; }

export function Row({ lib, place: p, level, folds, setFolds, open, selected, numbers }: Props & { place: Place }) {
  const detail = rowDetail(level, folds, p.id), facts = factsLine(lib, p), links = lib.linksOf(p.id), text = p.summary ?? p.note;
  const more = !!(p.summary || p.note || facts || links.length || Object.keys(p.facts ?? {}).length);
  return <div className={`row ${detail} ${text || facts ? "" : "bare"} ${selected === p.id ? "sel" : ""}`} data-id={p.id}>
    <button className="main" onClick={() => open(p)}>
      <Pic lib={lib} place={p} />
      <span className="what"><span className="name">{p.name}<Marks lib={lib} place={p} /></span>
        {detail === "short" && text && <span className="sum">{text.replace(/[#*_`]|\[([^\]]+)\]\([^)]+\)/g, "$1")}</span>}
        {detail !== "names" && facts && <span className="line">{facts}</span>}
        {numbers?.get(p.id) && <span className="line">{numbers.get(p.id)}</span>}</span>
    </button>
    {more && <button className="chev" aria-label={detail === "all" ? "Fold" : "Unfold"} aria-expanded={detail === "all"} onClick={() => setFolds(new Map(folds).set(p.id, detail === "all" ? "shut" : "open"))}><ChevronDown size={18} /></button>}
    {detail === "all" && more && <div className="full">
      {p.summary && <Text>{p.summary}</Text>}
      {p.note && <div className="mine"><Text>{p.note}</Text></div>}
      {Object.entries(p.facts ?? {}).map(([k, f]) => <p className="fact" key={k}><b>{k}</b> <Text inline>{f.text}</Text></p>)}
      {links.length > 0 && <Links links={links} few={3} />}
    </div>}
  </div>;
}
export function Tile({ lib, place: p, level, open, selected }: Props & { place: Place }) {
  const facts = factsLine(lib, p);
  return <button className={`tile ${selected === p.id ? "sel" : ""}`} data-id={p.id} onClick={() => open(p)}>
    <Pic lib={lib} place={p} big={level === "all"} />
    <span className="name">{p.name}<Marks lib={lib} place={p} /></span>
    {(level === "short" || level === "all") && p.summary && <span className="sum">{p.summary}</span>}
    {level === "all" && p.note && <span className="mine sum">{p.note}</span>}
    {level !== "names" && level !== "areas" && facts && <span className="line">{facts}</span>}
  </button>;
}
