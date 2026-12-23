// The list of an area, as rows or tiles. Rows are an outline: areas and category groups fold in place.
// Tiles show one level: an area is a tile that opens. A tap on a name opens it; the arrow before it only folds.
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { flag } from "../core/continents";
import { isOpen, type Folds } from "../core/fold";
import { duration, km, monthSpan } from "../core/format";
import { isFiltering, type Filter, type Library } from "../core/library";
import type { Category, Place } from "../core/model";
import { CategoryIcon } from "./icons";
import { Pic, RatingMark, VisitedMark } from "./pieces";

export type Node = { kind: "area"; place: Place; kids: Node[]; count: number } | { kind: "group"; category?: Category; kids: Node[]; count: number } | { kind: "leaf"; place: Place };

/** What to show under an area: its areas first, then its places, grouped when there are many. With a filter only what fits is left. */
export function nodes(lib: Library, places: Place[], filter: Filter, seen: string[] = []): Node[] {
  const on = isFiltering(filter);
  const make = (p: Place): Node[] => {
    const fits = !on || lib.matches(p, filter);
    if (!lib.holds(p) || seen.includes(p.id)) return fits && !(on && lib.isArea(p)) ? [{ kind: "leaf", place: p }] : [];
    const kids = nodes(lib, lib.children(p.id), filter, [...seen, p.id]);
    if (on && !kids.length) return fits && !lib.isArea(p) ? [{ kind: "leaf", place: p }] : [];
    return [{ kind: "area", place: p, kids, count: on ? size(kids) : lib.below(p.id).length }];
  };
  const areas = places.filter(lib.isArea), rest = places.filter((p) => !lib.isArea(p)), groups = lib.groups(rest);
  return [...areas.flatMap(make), ...(groups ? groups.flatMap(({ category, places }): Node[] => { const kids = places.flatMap(make); return kids.length ? [{ kind: "group", category, kids, count: size(kids) }] : []; }) : rest.flatMap(make))];
}
export const size = (list: Node[]): number => list.reduce((n, x) => n + (x.kind === "leaf" ? 1 : x.count), 0);
/** The places of a list in the order they stand in it, each once: for the previous and the next one. */
export const inTurn = (list: Node[]): Place[] => [...new Set(list.flatMap((n) => (n.kind === "leaf" ? [n.place] : inTurn(n.kids))))];

export const factsLine = (lib: Library, p: Place) => {
  const s = lib.season(p);
  return [duration(p.duration), p.distanceKm && km(p.distanceKm), p.ascentM && `${p.ascentM} m up`, s?.months?.length && monthSpan(s.months), p.locations?.[0]?.label].filter(Boolean).join(" · ");
};
const inWords = (s: string) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[#*_`]/g, "");
/** What it is in a few words, or at least its kind, unless the heading above says that already. */
const secondLine = (lib: Library, p: Place, under?: Category) => { const kind = lib.category(p); return inWords(p.summary ?? p.note ?? "") || factsLine(lib, p) || (kind === under ? "" : (kind?.name ?? "")); };

interface Props { lib: Library; list: Node[]; folds: Folds; toggle: (id: string) => void; layout: "rows" | "tiles"; open: (p: Place) => void; last?: string; within?: string; depth?: number; under?: Category }
export function Tree(props: Props) {
  const { lib, list, folds, toggle, layout, open, within = "top", depth = 0 } = props; const out: ReactNode[] = [];
  let run: Node[] = [];
  const flush = () => {
    if (run.length) out.push(<div className={layout} key={`r${out.length}`}>{run.map((n) => n.kind !== "group" && (layout === "tiles" ? <Tile key={n.place.id} {...props} place={n.place} count={n.kind === "area" ? n.count : undefined} /> : <Row key={n.place.id} {...props} place={n.place} />))}</div>);
    run = [];
  };
  for (const n of list) {
    if (n.kind === "leaf" || (n.kind === "area" && layout === "tiles")) { run.push(n); continue; }
    flush();
    const area = n.kind === "area" ? n.place : undefined, id = area ? `${within}/${area.id}` : `${within}:${n.kind === "group" ? (n.category?.id ?? "none") : ""}`, shown = isOpen(folds, id), name = area?.name ?? (n.kind === "group" ? n.category?.name : undefined) ?? "Other";
    const label = <>{area?.countryCode ? <span className="flag">{flag(area.countryCode)}</span> : (!area || !lib.isArea(area)) && <CategoryIcon category={area ? lib.category(area) : n.kind === "group" ? n.category : undefined} size={19} />}<span className="name">{name}</span><span className="n">{n.count}</span></>;
    out.push(<section className={`node ${n.kind} ${area?.countryCode ? "country" : ""} d${Math.min(depth, 3)} ${shown ? "open" : "shut"}`} key={id}>
      <div className={`head ${area && props.last === area.id ? "last" : ""}`}><button className="fold-it" aria-expanded={shown} aria-label={`${shown ? "Fold" : "Unfold"} ${name}`} onClick={() => toggle(id)}><ChevronDown className="chev" size={18} /></button>
        {area ? <button className="open-it" data-id={area.id} onClick={() => open(area)}>{label}</button> : <button className="open-it" tabIndex={-1} onClick={() => toggle(id)}>{label}</button>}</div>
      {shown && <div className="kids"><Tree {...props} list={n.kids} within={id} depth={depth + 1} under={n.kind === "group" ? n.category : undefined} /></div>}
    </section>);
  }
  flush();
  return <>{out}</>;
}

export const Marks = ({ lib, place }: { lib: Library; place: Place }) => <span className="marks"><RatingMark rating={lib.rating(place)} /><VisitedMark on={lib.visited(place)} /></span>;
interface One { lib: Library; place: Place; open: (p: Place) => void; last?: string; under?: Category }
export const Row = ({ lib, place: p, open, last, under, line = secondLine(lib, p, under) }: One & { line?: string }) => <button className={`row ${last === p.id ? "last" : ""}`} data-id={p.id} onClick={() => open(p)}>
  <Pic lib={lib} place={p} /><span className="what"><span className="name">{p.name}</span>{line && <span className="line">{line}</span>}</span><Marks lib={lib} place={p} /></button>;
export const Tile = ({ lib, place: p, open, last, under, count }: One & { count?: number }) => <button className={`tile ${last === p.id ? "last" : ""}`} data-id={p.id} onClick={() => open(p)}>
  <Pic lib={lib} place={p} big /><span className="name">{p.name}</span><span className="line">{count !== undefined ? `${count} ${count === 1 ? "place" : "places"}` : secondLine(lib, p, under)}</span><Marks lib={lib} place={p} /></button>;
