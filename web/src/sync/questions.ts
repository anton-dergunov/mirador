// Answering a question that sync left: an ordinary change, made offline like any other.
import type { Conflict } from "../model.gen";
import { removeOps } from "./edits";
import type { Replica } from "./replica";
import { same, type Name, type Op, type Rec } from "./types";

export const atPath = (r: Rec | undefined, path: string): unknown => {
  if (path === "deleted") return !!r?.deleted;
  const [field, key] = path.split(/\.(.*)/s), value = r?.[field] ?? null;
  return key ? ((value as Record<string, unknown> | null)?.[key] ?? null) : value;
};
/** Texts can be combined; anything else is one or the other. */
export const isText = (q: Conflict) => q.kind !== "delete" && ["note", "summary", "body", "text", "stateReason", "caption"].includes(q.field);

/** The place that has to leave `id` before `id` can move into `target`: the one on the way from there up to `id`. */
export function inTheWay(replica: Replica, collection: Name, id: string, target: unknown): Rec | undefined {
  const seen = new Set<string>();
  let r = typeof target === "string" ? (replica.get(collection, target) as Rec | undefined) : undefined;
  while (r && !seen.has(r.id)) {
    if (r.parentId === id) return r;
    seen.add(r.id);
    r = r.parentId ? (replica.get(collection, r.parentId as string) as Rec | undefined) : undefined;
  }
  return undefined;
}

/** `q` and `now` are the question and its record as they were on the screen when the answer was given or begun. */
export function answerOps(replica: Replica, q: Conflict, value: unknown, now = replica.get(q.collection as Name, q.recordId) as Rec | undefined): Op[] {
  const collection = q.collection as Name;
  // The question first. If somebody changed it since, the server leaves it open.
  const ops: Op[] = [{ op: "delete", collection: "conflicts", id: q.id, seen: q.revision ?? 0 }];
  if (!now) return ops;
  if (q.kind === "delete") return value === true ? [...ops, ...removeOps(replica, collection, now.id)] : ops;
  const present = atPath(now, q.field);
  if (same(present, value)) return ops;
  if (q.field === "parentId") {
    // Two moves into each other: what is in the way moves to where this one is now.
    const other = inTheWay(replica, collection, now.id, value);
    if (other) ops.push({ op: "update", collection, id: other.id, fields: { parentId: { old: now.id, new: now.parentId ?? null } } });
  }
  const [field, key] = q.field.split(/\.(.*)/s);
  if (!key) return [...ops, { op: "update", collection, id: now.id, fields: { [field]: { old: present ?? null, new: value ?? null } } }];
  const all = (now[field] ?? {}) as Record<string, unknown>, next = { ...all, [key]: value };
  if (value === null || value === undefined) delete next[key];
  return [...ops, { op: "update", collection, id: now.id, fields: { [field]: { old: all, new: next } } }];
}
export const answer = (replica: Replica, q: Conflict, value: unknown, name: string, now?: Rec) => replica.commit(`${name}: question answered`, answerOps(replica, q, value, now));
