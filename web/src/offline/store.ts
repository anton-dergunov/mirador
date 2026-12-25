// What the map keeps besides its large files: tiles that were seen online, the styles and icons, and what is kept here.
// A database of its own, so that nothing about the map can ever harm the records. It is only a help: when it doesn't
// answer, as IndexedDB on an iPhone after a long sleep, the map goes on without it.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

interface Tile { key: string; data: ArrayBuffer; at: number; used: number }
interface Schema extends DBSchema {
  tiles: { key: string; value: Tile; indexes: { used: number } };
  /** Styles, icons and the like, by address: never thrown away for lack of room. */
  fixed: { key: string; value: { data: ArrayBuffer; at: number } };
  facts: { key: string; value: unknown };
}
export interface Seen { bytes: number; tiles: number }
const LIMIT = 2000, DAY = 86_400_000, SOON = 400;

export class MapStore {
  private handle?: Promise<IDBPDatabase<Schema>>;
  /** What was just fetched is written together, a moment later. */
  private fresh = new Map<string, Tile>(); private timer?: ReturnType<typeof setTimeout>; private writing = Promise.resolve();
  private listeners = new Set<() => void>();
  /** The most that seen tiles may take, in bytes. 0 keeps none. */
  limit = 200e6;
  constructor(private name = "mirador-map", private now = Date.now) {}

  private open() {
    if (!this.handle) {
      const opening = openDB<Schema>(this.name, 1, {
        upgrade(db) { db.createObjectStore("tiles", { keyPath: "key" }).createIndex("used", "used"); db.createObjectStore("fixed"); db.createObjectStore("facts"); },
        blocking: () => this.close(), terminated: () => { this.handle = undefined; },
      });
      opening.catch(() => { if (this.handle === opening) this.handle = undefined; }); this.handle = opening;
    }
    return this.handle;
  }
  close() { const old = this.handle; this.handle = undefined; old?.then((db) => db.close()).catch(() => {}); }
  private async guarded<T>(work: (db: IDBPDatabase<Schema>) => Promise<T>, limit = LIMIT): Promise<T | undefined> {
    if (typeof indexedDB === "undefined") return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined; const job = this.open().then(work); job.catch(() => {});
    try { return await Promise.race([job, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("the map's storage doesn't answer")), limit); })]); } catch (e) { console.info("map storage:", e); this.close(); return undefined; } finally { clearTimeout(timer); }
  }
  onSeen = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };

  async tile(key: string): Promise<{ data: ArrayBuffer; at: number } | undefined> {
    const fresh = this.fresh.get(key); if (fresh) return fresh;
    const t = await this.guarded((db) => db.get("tiles", key));
    // Once a day is enough to know what was used last.
    if (t && this.now() - t.used > DAY) void this.guarded(async (db) => { await db.put("tiles", { ...t, used: this.now() }); });
    return t;
  }
  keep(key: string, data: ArrayBuffer) {
    if (!this.limit) return;
    this.fresh.set(key, { key, data, at: this.now(), used: this.now() }); this.timer ??= setTimeout(() => void this.flush(), SOON);
  }
  /** Writes what is new, and lets go of what was used longest ago once there is too much. */
  flush(): Promise<void> {
    clearTimeout(this.timer); this.timer = undefined;
    return (this.writing = this.writing.then(async () => {
      const list = [...this.fresh.values()]; if (!list.length) return;
      await this.guarded(async (db) => {
        const t = db.transaction(["tiles", "facts"], "readwrite"), tiles = t.objectStore("tiles"), facts = t.objectStore("facts"), seen = { bytes: 0, tiles: 0, ...((await facts.get("seen")) as Seen | undefined) };
        for (const x of list) { const old = await tiles.get(x.key); seen.bytes += x.data.byteLength - (old?.data.byteLength ?? 0); if (!old) seen.tiles++; await tiles.put(x); }
        await this.shrink(tiles.index("used"), seen); await facts.put(seen, "seen"); await t.done;
      }, 15_000);
      for (const x of list) if (this.fresh.get(x.key) === x) this.fresh.delete(x.key);
      this.listeners.forEach((f) => f());
    }));
  }
  private async shrink(byUse: { openCursor(): Promise<{ value: Tile; delete(): Promise<void>; continue(): Promise<unknown> } | null> }, seen: Seen) {
    if (seen.bytes <= this.limit) return;
    // A little more than needed, or every new tile would throw one out.
    for (let c = await byUse.openCursor(); c && seen.bytes > this.limit * 0.9; c = (await c.continue()) as typeof c) { seen.bytes -= c.value.data.byteLength; seen.tiles--; await c.delete(); }
  }
  async setLimit(bytes: number) {
    if (bytes === this.limit) return; this.limit = bytes; if (!bytes) return this.clear();
    await this.flush(); await this.guarded(async (db) => { const t = db.transaction(["tiles", "facts"], "readwrite"), facts = t.objectStore("facts"), seen = (await facts.get("seen")) as Seen | undefined; if (seen) { await this.shrink(t.objectStore("tiles").index("used"), seen); await facts.put(seen, "seen"); } await t.done; }, 15_000);
    this.listeners.forEach((f) => f());
  }
  async clear() {
    this.fresh.clear(); await this.writing;
    await this.guarded(async (db) => { const t = db.transaction(["tiles", "facts"], "readwrite"); await t.objectStore("tiles").clear(); await t.objectStore("facts").delete("seen"); await t.done; }, 15_000); this.listeners.forEach((f) => f());
  }
  seen = async (): Promise<Seen> => ((await this.fact("seen")) as Seen | undefined) ?? { bytes: 0, tiles: 0 };

  fixed = (url: string) => this.guarded((db) => db.get("fixed", url));
  keepFixed = (url: string, data: ArrayBuffer) => this.guarded(async (db) => { await db.put("fixed", { data, at: this.now() }, url); return true; });
  fixedBytes = async () => (await this.guarded(async (db) => (await db.getAll("fixed")).reduce((n, x) => n + x.data.byteLength, 0))) ?? 0;
  dropFixed = (start: string) => this.guarded((db) => db.delete("fixed", IDBKeyRange.bound(start, `${start}\uffff`)));

  fact = <T = unknown>(key: string) => this.guarded((db) => db.get("facts", key)) as Promise<T | undefined>;
  setFact = (key: string, value: unknown) => this.guarded(async (db) => { await db.put("facts", value, key); return true; });
}
export const store = new MapStore();
