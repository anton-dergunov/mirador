// Taking back one change made on this device: an ordinary change that puts back the values from before.
import { removeOps } from "./edits";
import type { Replica } from "./replica";
import { same, type Change, type Edit, type Name, type Op, type Rec } from "./types";

type Entries = Record<string, unknown>;
/** Fields whose entries are each a thing of their own, as in sync: only those that the change touched go back. */
const byKey = ["facts", "alsoPositions"];
function entriesBefore(now: unknown, { old, new: made }: Edit): Edit | undefined {
  const present = (now ?? {}) as Entries, before = (old ?? {}) as Entries, after = (made ?? {}) as Entries, value = { ...present };
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) if (!same(before[k], after[k]) && same(present[k], after[k])) { if (k in before) value[k] = before[k]; else delete value[k]; }
  return same(value, present) ? undefined : { old: now ?? null, new: value };
}

/** What takes a change back. A field that has changed again since is left alone. */
export function undoOps(replica: Replica, c: Change): Op[] {
  const made = new Set(c.ops.flatMap((op) => (op.op === "create" ? [`${op.collection}/${op.id}`] : [])));
  const back = c.ops.toReversed().flatMap((op): Op[] => {
    const now = replica.get(op.collection as Name, op.id) as Rec | undefined; if (!now) return [];
    if (op.op === "create" || op.op === "undelete") return removeOps(replica, op.collection as Name, op.id);
    if (op.op === "delete") return now.deleted ? [{ op: "undelete", collection: op.collection, id: op.id }] : [];
    if (made.has(`${op.collection}/${op.id}`)) return [];
    const fields = Object.fromEntries(Object.entries(op.fields).flatMap(([k, e]): [string, Edit][] => {
      if (byKey.includes(k)) { const f = entriesBefore(now[k], e); return f ? [[k, f]] : []; }
      return same(now[k], e.new) ? [[k, { old: now[k] ?? null, new: e.old ?? null }]] : [];
    }));
    return Object.keys(fields).length ? [{ op: "update", collection: op.collection, id: op.id, fields }] : [];
  });
  // What was made together goes together: a place isn't moved out of a country that is taken back with it.
  return back.filter((op) => op.op !== "update" || !made.has(`${op.collection}/${op.id}`));
}
export function undo(replica: Replica, c: Change) {
  const ops = undoOps(replica, c);
  const words = c.message.startsWith("Undone: ") ? c.message.replace("Undone: ", "Redone: ") : `Undone: ${c.message.replace("Redone: ", "")}`;
  return ops.length ? replica.commit(words, ops) : Promise.reject(new Error("This has been changed again since, so it stays."));
}
