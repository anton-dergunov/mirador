// The server's data was replaced by an older copy. What does this device have that the server is now missing?
//
// Revisions tell which side is newer, as long as the server was restored from the dataset this device knows: up to
// the restored revision both sides are the same. What can't be told apart is sent without the old value, and the
// server then asks about every difference instead of overwriting anything.
import type { Everything } from "./server";
import { same, type Edit, type Grouped, type Op, type Rec } from "./types";

const kept = new Set(["id", "createdAt", "editedAt", "editedBy", "deleted", "revision"]);
const fieldsOf = (r: Rec) => Object.fromEntries(Object.entries(r).filter(([k, v]) => !kept.has(k) && v !== undefined && v !== null));

export interface Missing { ops: Op[]; /** Records the server doesn't have, and records that are newer here. */ gone: [string, Rec][]; newer: [string, Rec][] }

export function missing(mine: Grouped, server: Everything, dataset?: string): Missing {
  const out: Missing = { ops: [], gone: [], newer: [] };
  const upTo = server.restored && server.restored.datasetId === dataset ? server.restored.revision : undefined;
  // Questions last: they are about records that may have to come back first.
  for (const collection of Object.keys(mine).sort((a, b) => +(a === "conflicts") - +(b === "conflicts"))) {
    const theirs = new Map((server.records[collection] ?? []).map((r) => [r.id, r]));
    for (const r of mine[collection]) {
      const now = theirs.get(r.id), { id } = r;
      if (!now) {
        if (r.deleted) continue;
        out.ops.push({ op: "create", collection, id, fields: fieldsOf(r) }); out.gone.push([collection, r]);
        continue;
      }
      if (collection === "conflicts" || (upTo !== undefined && (r.revision ?? 0) <= upTo)) continue;
      const certain = upTo !== undefined && (now.revision ?? 0) <= upTo, before = out.ops.length;
      if (r.deleted) { if (!now.deleted) out.ops.push({ op: "delete", collection, id, seen: certain ? now.revision ?? 0 : 0 }); }
      else {
        if (now.deleted && certain) out.ops.push({ op: "undelete", collection, id });
        const a = fieldsOf(r), b = fieldsOf(now), fields: Record<string, Edit> = {};
        for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
          if (same(a[k], b[k])) continue;
          if (certain) fields[k] = { old: b[k] ?? null, new: a[k] ?? null };
          else if (k in a) fields[k] = { new: a[k] };
        }
        if (Object.keys(fields).length) out.ops.push({ op: "update", collection, id, fields });
      }
      if (out.ops.length > before) out.newer.push([collection, r]);
    }
  }
  return out;
}
