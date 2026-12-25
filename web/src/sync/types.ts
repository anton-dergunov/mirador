// What moves between the screens, the device's storage and the server.
import type { MiradorRecords } from "../model.gen";

export type Collections = { [K in keyof MiradorRecords]: MiradorRecords[K][number] };
export type Name = keyof Collections;
export type Data = MiradorRecords;
export const names: Name[] = ["categories", "places", "links", "pages", "pictures", "routes", "visits", "trips", "tripItems", "conflicts", "settings"];

/** A record as the storage and sync see it: any collection, also one that this version doesn't know. */
export interface Rec { id: string; revision?: number; deleted?: boolean; [field: string]: unknown }

/** `old` is what this device saw before, null for nothing. Left out, it is unknown, and any difference is asked about. */
export interface Edit { old?: unknown; new: unknown }
export type Op =
  | { op: "create"; collection: string; id: string; fields: Record<string, unknown> }
  | { op: "update"; collection: string; id: string; fields: Record<string, Edit> }
  | { op: "delete"; collection: string; id: string; seen: number }
  | { op: "undelete"; collection: string; id: string };

export interface Refusal { code: string; reason: string; record?: string }
/** One edit, waiting to be sent. The id makes it safe to send twice. */
export interface Change { id: string; seq: number; at: string; message: string; ops: Op[]; refused?: Refusal }

/** A picture that was added here, until the server has it. Its bytes are as they came. */
export interface Waiting { checksum: string; data: ArrayBuffer; type: string; width: number; height: number; at: number }

export interface Restored { datasetId: string; revision: number; at?: string }
export interface Meta {
  token?: string; device?: string;
  /** The server's dataset, and up to which of its revisions this device has everything. */
  datasetId?: string; cursor: number; schemaVersion?: number; lastSync?: string;
  /** The server's data was replaced: nothing is exchanged until the owner has decided. */
  replaced?: { datasetId: string; restored?: Restored | null };
}
export type Grouped = Record<string, Rec[]>;
export interface Reply {
  datasetId: string; cursor: number; device: string; records: Grouped;
  results: { id: string; status: "applied" | "partly" | "refused"; conflicts?: string[]; code?: string; reason?: string; record?: string }[];
}

const letters = "0123456789abcdefghijklmnopqrstuvwxyz";
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), (n) => letters[n % 36]).join("");
/** As in models.py: two devices that make the same setting offline make one record. */
export const settingId = (key: string) => key.toLowerCase().padEnd(15, "0");

const empty = (v: unknown) => v === undefined || v === null || (Array.isArray(v) ? v.length === 0 : typeof v === "object" && Object.keys(v).length === 0);
/** Equal as the server sees it: nothing, null and an empty list are the same. */
export function same(a: unknown, b: unknown): boolean {
  if (empty(a) || empty(b)) return empty(a) && empty(b);
  if (typeof a !== "object" || typeof b !== "object") return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k]));
}
