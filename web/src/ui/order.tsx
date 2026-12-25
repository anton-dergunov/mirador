// Putting a list in order by hand: a grip on each entry, dragged by mouse or finger, or moved with the arrow keys.
// Dragging is done by dnd-kit (MIT). Only the grip starts it, so that a list still scrolls and opens as always.
import { AutoScroller, Cursor, Feedback, PointerActivationConstraints, PointerSensor, PreventSelection } from "@dnd-kit/dom";
import { DragDropProvider } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { OptimisticSortingPlugin } from "@dnd-kit/dom/sortable";
import { GripVertical } from "lucide-react";
import { useState, type KeyboardEvent, type ReactNode } from "react";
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
