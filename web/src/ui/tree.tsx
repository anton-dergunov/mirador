// The list of an area, as rows or tiles. Rows are an outline: areas and category groups fold in place.
// Tiles show one level: an area is a tile that opens. A tap on a name opens it; the arrow before it only folds.
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { flag } from "../core/continents";
import { isOpen, type Folds } from "../core/fold";
import { count as counted, duration, km, monthSpan } from "../core/format";
import { isFiltering, type Filter, type Library } from "../core/library";
import type { Category, Link, Place } from "../model.gen";
import { Asking } from "./asks";
import { CategoryIcon } from "./icons";
import { Links } from "./links";
import { Ordered, type Move } from "./order";
import { Pic, ProposedMark, RatingMark, unformatted, VisitedMark } from "./pieces";

type Placed = Exclude<Node, { kind: "group" }>;
/** `count` is of the collection; what is proposed is counted apart. `itself`: a park that holds places is a place too, and is
 *  counted with them in the list that it stands in. */
export type Node = { kind: "area"; place: Place; kids: Node[]; count: number; proposed: number; itself: boolean } | { kind: "group"; category?: Category; area?: Place; links: Link[]; kids: Node[]; count: number; proposed: number } | { kind: "leaf"; place: Place };

/** What to show in an area (or at the top, without one): its areas first, then its places, grouped when there are many. With a filter only what fits is left. */
export function nodes(lib: Library, area: string | undefined, filter: Filter, seen: string[] = []): Node[] {
  const on = isFiltering(filter), only = filter.proposals === "only", places = lib.children(area);
  const make = (p: Place): Node[] => {
    const fits = !on || lib.matches(p, filter);
    if (!lib.holds(p) || seen.includes(p.id)) return fits && !(on && lib.isArea(p)) ? [{ kind: "leaf", place: p }] : [];
    const kids = nodes(lib, p.id, filter, [...seen, p.id]);
    if (on && !kids.length && !(only && fits && lib.isArea(p))) return fits && !lib.isArea(p) ? [{ kind: "leaf", place: p }] : [];
    return [{ kind: "area", place: p, kids, itself: fits && (only || !lib.isArea(p)), ...(on ? sizes(kids) : lib.counts(p.id)) }];
  };
  const areas = places.filter(lib.isArea), rest = places.filter((p) => !lib.isArea(p)), groups = lib.groups(rest, area), own = area ? lib.places.get(area) : undefined;
  return [...areas.flatMap(make), ...(groups ? groups.flatMap(({ category, places }): Node[] => {
    const kids = places.flatMap(make);
    return kids.length ? [{ kind: "group", category, area: own, links: area ? lib.linksAbout(area, category?.id) : [], kids, ...sizes(kids) }] : [];
  }) : rest.flatMap(make))];
}
const sizes = (list: Node[]) => list.reduce((n, x) => { const inside = x.kind === "leaf" ? { count: 0, proposed: 0 } : x, one = x.kind === "leaf" || (x.kind === "area" && x.itself) ? 1 : 0, state = x.kind !== "group" && x.place.state; return { count: n.count + inside.count + (state ? 0 : one), proposed: n.proposed + inside.proposed + (state ? one : 0) }; }, { count: 0, proposed: 0 });
/** How many places a list has, each once, in however many of its areas it stands. */
export const size = (list: Node[]): number => { const all = new Set<Place>(), walk = (x: Node) => { if (x.kind === "leaf" || (x.kind === "area" && x.itself)) all.add(x.place); if (x.kind !== "leaf") x.kids.forEach(walk); }; list.forEach(walk); return all.size; };
/** "119 · 5 proposed". Where only proposals are, or are shown, the zero is left out. */
export const inNumbers = ({ count, proposed }: { count: number; proposed: number }, say: (n: number) => string = String) => [(count > 0 || !proposed) && say(count), proposed > 0 && `${proposed} proposed`].filter(Boolean).join(" · ");
/** The places of a list in the order they stand in it, each once: for the map, and for the previous and the next one. */
export const inTurn = (list: Node[]): Place[] => [...new Set(list.flatMap((n) => (n.kind === "leaf" ? [n.place] : inTurn(n.kids))))];

const factsLine = (lib: Library, p: Place) => {
  const s = lib.season(p);
  return [duration(p.duration), p.distanceKm && km(p.distanceKm), p.ascentM && `${p.ascentM} m up`, s?.months?.length && monthSpan(s.months), p.locations?.[0]?.label].filter(Boolean).join(" · ");
};
/** What it is in a few words, or at least its kind, unless the heading above says that already. */
const secondLine = (lib: Library, p: Place, under?: Category) => { const kind = lib.category(p); return unformatted(p.summary ?? p.note ?? (p.state === "proposed" ? p.stateReason : "") ?? "") || factsLine(lib, p) || (kind === under ? "" : (kind?.name ?? "")); };

interface Props { lib: Library; list: Node[]; folds: Folds; toggle: (id: string) => void; layout: "rows" | "tiles"; open: (p: Place) => void; last?: string; within?: string; depth?: number; under?: Category; /** Puts the entries of this list in order, while its area is edited. */ order?: Move }
export function Tree(props: Props) {
  const { lib, list, folds, toggle, layout, open, within = "top", depth = 0, order } = props, out: ReactNode[] = [];
  let run: Placed[] = [];
  const single = (n: Placed) => (layout === "tiles" ? <Tile key={n.place.id} {...props} place={n.place} count={n.kind === "area" ? inNumbers(n, counted) : undefined} /> : <Row key={n.place.id} {...props} place={n.place} />);
  const flush = () => {
    if (run.length) out.push(<div className={layout} key={`r${out.length}`}>{run.map(single)}</div>);
    run = [];
  };
  const asOne = (n: Node): n is Placed => n.kind === "leaf" || (n.kind === "area" && layout === "tiles");
  const heading = (n: Exclude<Node, { kind: "leaf" }>) => {
    const area = n.kind === "area" ? n.place : undefined, category = n.kind === "group" ? n.category : area && lib.category(area), id = area ? `${within}/${area.id}` : `${within}:${category?.id ?? "none"}`, shown = isOpen(folds, id), name = area?.name ?? category?.name ?? "Other";
    const label = <>{area?.countryCode ? <span className="flag">{flag(area.countryCode)}</span> : (!area || !lib.isArea(area)) && <CategoryIcon category={category} size={19} />}<span className="name">{name}</span><span className="n">{inNumbers(n)}</span>{area && <Marks lib={lib} place={area} />}</>;
    return <section className={`node ${n.kind} ${area?.countryCode ? "country" : ""} d${Math.min(depth, 3)} ${shown ? "open" : "shut"}`} key={id}>
      <div className={`head ${area && props.last === area.id ? "last" : ""}`}>{n.kids.length ? <button className="fold-it" aria-expanded={shown} aria-label={`${shown ? "Fold" : "Unfold"} ${name}`} onClick={() => toggle(id)}><ChevronDown className="chev" size={18} /></button> : <span className="fold-it" />}
        {area ? <button className="open-it" data-id={area.id} onClick={() => open(area)}>{label}</button> : <button className="open-it" tabIndex={-1} onClick={() => toggle(id)}>{label}</button>}</div>
      {shown && n.kids.length > 0 && <div className="kids">{n.kind === "group" && n.links.length > 0 && <Links links={n.links} few={3} of={n.area && { lib, place: n.area }} />}<Tree {...props} list={n.kids} within={id} depth={depth + 1} under={n.kind === "group" ? n.category : undefined} order={n.kind === "group" ? order : undefined} /></div>}
    </section>;
  };
  if (order) {
    // Areas move among areas, and places among places.
    const peers = (areas: boolean) => list.filter((n): n is Placed => n.kind !== "group" && lib.isArea(n.place) === areas);
    for (const some of [peers(true), peers(false)]) if (some.length) out.push(<Ordered key={`o${out.length}`} className={layout} move={order} items={some.map((n) => ({ id: n.place.id, name: n.place.name, wide: !asOne(n), node: asOne(n) ? single(n) : heading(n as Exclude<Node, { kind: "leaf" }>) }))} />);
    for (const n of list) if (n.kind === "group") out.push(heading(n));
    return <>{out}</>;
  }
  for (const n of list) { if (asOne(n)) run.push(n); else { flush(); out.push(heading(n)); } }
  flush();
  return <>{out}</>;
}

const Marks = ({ lib, place }: { lib: Library; place: Place }) => <span className="marks"><ProposedMark on={place.state === "proposed"} /><Asking lib={lib} place={place} /><RatingMark rating={lib.rating(place)} /><VisitedMark on={lib.visited(place)} /></span>;
interface One { lib: Library; place: Place; open: (p: Place) => void; last?: string; under?: Category }
/** `found` is the text that matched a search, when it wasn't the name. */
export const Row = ({ lib, place: p, open, last, under, line = secondLine(lib, p, under), found }: One & { line?: string; found?: string }) => <button className={`row ${last === p.id ? "last" : ""}`} data-id={p.id} onClick={() => open(p)}>
  <Pic lib={lib} place={p} /><span className="what"><span className="name">{p.name}</span>{line && <span className="line">{line}</span>}{found && <span className="line found-in">{unformatted(found)}</span>}</span><Marks lib={lib} place={p} /></button>;
const Tile = ({ lib, place: p, open, last, under, count }: One & { count?: string }) => <button className={`tile ${last === p.id ? "last" : ""}`} data-id={p.id} onClick={() => open(p)}>
  <Pic lib={lib} place={p} big /><span className="name">{p.name}</span><span className="line">{count ?? secondLine(lib, p, under)}</span><Marks lib={lib} place={p} /></button>;
