// Putting a list in order by hand: a grip on each entry, dragged by mouse or finger, or moved with the arrow keys.
// Dragging is done by dnd-kit (MIT). Only the grip starts it, so that a list still scrolls and opens as always.
import { AutoScroller, Cursor, Feedback, PointerActivationConstraints, PointerSensor, PreventSelection } from "@dnd-kit/dom";
import { CollisionPriority } from "@dnd-kit/abstract";
import { move as moveIn } from "@dnd-kit/helpers";
import { DragDropProvider, useDroppable } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { OptimisticSortingPlugin } from "@dnd-kit/dom/sortable";
import { GripVertical } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useLook } from "../core/prefs";
import { useAction } from "./pieces";

/** Puts an entry behind `after`, or as the first one of what is shown before `before`. */
export type Move = (id: string, after?: string, before?: string) => Promise<unknown>;
export interface Item { id: string; name: string; node: ReactNode; /** Takes a whole line of a grid. */ wide?: boolean }

const sensors = [PointerSensor.configure({ activationConstraints: [new PointerActivationConstraints.Distance({ value: 4 })] })], plugins = [AutoScroller, Cursor, Feedback, PreventSelection];
function Movable({ item, index, still, step }: { item: Item; index: number; still: boolean; step: (by: number) => Promise<unknown> }) {
  const { ref, handleRef, isDragSource } = useSortable({ id: item.id, index, ...(still && { transition: null }), plugins: [OptimisticSortingPlugin, Feedback.configure(still ? { dropAnimation: null } : {})] });
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key], grip = e.currentTarget; if (!by) return;
    e.preventDefault(); void step(by).then(() => { grip.focus({ preventScroll: true }); grip.scrollIntoView({ block: "nearest" }); });
  };
  return <div ref={ref} className={`movable ${item.wide ? "wide" : ""} ${isDragSource ? "moving" : ""}`}>{item.node}<button type="button" ref={handleRef} className="grip" aria-label={`Move ${item.name}`} title="Drag it, or use the arrow keys" onKeyDown={key}><GripVertical size={20} /></button></div>;
}
export function Ordered({ items, move, className = "" }: { items: Item[]; move: Move; className?: string }) {
  // What was dropped stays where it is while it is being stored.
  const [held, hold] = useState<string[]>(), { run, problem } = useAction(), still = useLook() === "contrast", known = new Map(items.map((x) => [x.id, x]));
  const now = held?.length === items.length && held.every((id) => known.has(id)) ? held.map((id) => known.get(id)!) : items;
  const put = async (id: string, to: number) => {
    const rest = now.map((x) => x.id).filter((x) => x !== id); if (to < 0 || to > rest.length || now[to]?.id === id) return;
    hold([...rest.slice(0, to), id, ...rest.slice(to)]); await run(() => move(id, rest[to - 1], rest[to])); hold(undefined);
  };
  if (items.length < 2) return <div className={className}>{items.map((x) => <div className={`movable alone ${x.wide ? "wide" : ""}`} key={x.id}>{x.node}</div>)}</div>;
  return <><DragDropProvider sensors={sensors} plugins={plugins} onDragEnd={({ canceled, operation: { source } }) => { if (!canceled && isSortable(source)) void put(String(source.id), source.index); }}>
    <div className={`${className} ordering`}>{now.map((x, i) => <Movable key={x.id} item={x} index={i} still={still} step={(by) => put(x.id, i + by)} />)}</div></DragDropProvider>{problem}</>;
}

// ---- several lists, one below the other, with entries that can go from one to another
export interface Group { id: string; head?: ReactNode; items: Item[]; /** Its entries stay where they are, and nothing comes in. */ fixed?: boolean }
type Moved = (id: string, group: string, after?: string) => Promise<unknown>;
function Entry({ item, index, group, still, step }: { item: Item; index: number; group: string; still: boolean; step: (by: number) => Promise<unknown> }) {
  const { ref, handleRef, isDragSource } = useSortable({ id: item.id, index, group, type: "entry", accept: "entry", ...(still && { transition: null }), plugins: [Feedback.configure(still ? { dropAnimation: null } : {})] });
  const key = (e: KeyboardEvent<HTMLButtonElement>) => { const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (!by) return; e.preventDefault(); void step(by).then(() => { const grip = document.querySelector<HTMLElement>(`[data-grip="${item.id}"]`); grip?.focus({ preventScroll: true }); grip?.scrollIntoView({ block: "nearest" }); }); };
  return <div ref={ref} className={`movable ${isDragSource ? "moving" : ""}`}>{item.node}<button type="button" ref={handleRef} data-grip={item.id} className="grip" aria-label={`Move ${item.name}`} title="Drag it, or use the arrow keys" onKeyDown={key}><GripVertical size={20} /></button></div>;
}
function Into({ id, empty, children }: { id: string; empty: boolean; children: ReactNode }) {
  const { ref, isDropTarget } = useDroppable({ id, type: "group", accept: "entry", collisionPriority: CollisionPriority.Low });
  return <div ref={ref} className={`into ordering ${isDropTarget ? "here" : ""}`}>{children}{empty && <p className="quiet small">Nothing yet</p>}</div>;
}
export function OrderedGroups({ groups, move, className = "" }: { groups: Group[]; move: Moved; className?: string }) {
  // While something is dragged, and until it is stored, the lists are as they look and not as they are.
  const [held, hold] = useState<Record<string, string[]>>(), { run, problem } = useAction(), still = useLook() === "contrast", live = useRef(held), open = groups.filter((g) => !g.fixed), last = useRef<Promise<unknown>>(Promise.resolve());
  const real = Object.fromEntries(open.map((g) => [g.id, g.items.map((x) => x.id)])), known = new Map(open.flatMap((g) => g.items.map((x) => [x.id, x]))), set = (x?: Record<string, string[]>) => { live.current = x; hold(x); };
  const now = held && open.every((g) => held[g.id]?.every((id) => known.has(id))) ? held : real, whose = (lists: Record<string, string[]>, id: string) => Object.keys(lists).find((k) => lists[k].includes(id));
  // Keys can come faster than a move is stored: each step then waits for the one before, and starts from what that has made.
  const fresh = useRef({ real, names: open.map((g) => g.id), move }); fresh.current = { real, names: open.map((g) => g.id), move };
  const put = async (lists: Record<string, string[]>, id: string) => {
    const { real, move } = fresh.current, group = whose(lists, id), from = whose(real, id); if (!group || (group === from && lists[group].join() === real[group].join())) return set(undefined);
    set(lists); await run(() => move(id, group, lists[group][lists[group].indexOf(id) - 1])); set(undefined);
  };
  /** One step up or down; at the end of a list into the next one. */
  const step = (id: string, by: number) => (last.current = last.current.then(() => oneStep(id, by)));
  const oneStep = (id: string, by: number) => {
    const { real, names } = fresh.current, group = whose(real, id)!, list = real[group], to = list.indexOf(id) + by, next = names[names.indexOf(group) + by];
    if (to >= 0 && to < list.length) { const rest = list.filter((x) => x !== id); return put({ ...real, [group]: [...rest.slice(0, to), id, ...rest.slice(to)] }, id); }
    return next ? put({ ...real, [group]: list.filter((x) => x !== id), [next]: by < 0 ? [...real[next], id] : [id, ...real[next]] }, id) : Promise.resolve();
  };
  return <><DragDropProvider sensors={sensors} plugins={plugins} onDragStart={() => set(real)} onDragOver={(e) => { if (live.current) set(moveIn(live.current, e)); }} onDragEnd={({ canceled, operation: { source } }) => { if (canceled || !source || !live.current) set(undefined); else void put(live.current, String(source.id)); }}>
    <div className={className}>{groups.map((g) => <section key={g.id}>{g.head}{g.fixed ? g.items.map((x) => <div className="movable alone" key={x.id}>{x.node}</div>) : <Into id={g.id} empty={!now[g.id].length}>{now[g.id].map((id, i) => <Entry key={id} item={known.get(id)!} index={i} group={g.id} still={still} step={(by) => step(id, by)} />)}</Into>}</section>)}</div></DragDropProvider>{problem}</>;
}
