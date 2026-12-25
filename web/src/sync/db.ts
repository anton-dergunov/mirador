// This device's storage: the records, the changes that wait, the pictures that wait with them, and a few facts.
//
// - What belongs together is written in one transaction, so that a crash leaves all of it or nothing.
// - After a long sleep, IndexedDB on an iPhone can leave a request unanswered for ever. So every call has a time
//   limit; then the database is opened again and the call repeated once. All writes may safely happen twice.
import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { Change, Meta, Rec, Waiting } from "./types";

interface Row { collection: string; record: Rec }
interface Schema extends DBSchema {
  records: { key: string; value: Row };
  queue: { key: string; value: Change };
  meta: { key: string; value: unknown };
  /** Pictures added on this device that the server doesn't have yet, by checksum. */
  files: { key: string; value: Waiting };
}
export interface Contents { records: Row[]; queue: Change[]; meta: Meta }
export interface Write {
  /** Forget all records first. */
  clear?: boolean;
  records?: Row[]; queue?: Change[]; drop?: string[]; meta?: Partial<Meta>; files?: Waiting[];
}

export class StorageError extends Error {}

export class Db {
  private handle?: Promise<IDBPDatabase<Schema>>;
  constructor(readonly name = "mirador", private limits = { read: 8000, write: 4000, large: 30_000 }) {}

  private open() {
    if (!this.handle) {
      const opening = openDB<Schema>(this.name, 2, {
        upgrade(db, from) {
          if (from < 1) { db.createObjectStore("records"); db.createObjectStore("queue", { keyPath: "id" }); db.createObjectStore("meta"); }
          if (from < 2) db.createObjectStore("files", { keyPath: "checksum" });
        },
        blocking: () => this.forget(),
        terminated: () => { this.handle = undefined; },
      });
      opening.catch(() => { if (this.handle === opening) this.handle = undefined; });
      this.handle = opening;
    }
    return this.handle;
  }
  private forget() { const old = this.handle; this.handle = undefined; old?.then((db) => db.close()).catch(() => {}); }
  close() { this.forget(); }
  async destroy() { this.forget(); await deleteDB(this.name); }

  private async guarded<T>(limit: number, work: (db: IDBPDatabase<Schema>) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new StorageError("The device's storage did not answer.")), limit); });
      const job = this.open().then(work);
      job.catch(() => {}); // it may still fail after its time was up
      try { return await Promise.race([job, late]); } catch (e) {
        this.forget();
        if (attempt === 2) throw e instanceof StorageError ? e : new StorageError(`The device couldn't save or read its data: ${e instanceof Error ? e.message : e}`);
      } finally { clearTimeout(timer); }
    }
  }

  read(): Promise<Contents> {
    return this.guarded(this.limits.read, async (db) => {
      const t = db.transaction(["records", "queue", "meta"]);
      const [records, queue, keys, values] = await Promise.all([t.objectStore("records").getAll(), t.objectStore("queue").getAll(), t.objectStore("meta").getAllKeys(), t.objectStore("meta").getAll()]);
      queue.sort((a, b) => a.seq - b.seq || (a.id < b.id ? -1 : 1));
      return { records, queue, meta: { cursor: 0, ...Object.fromEntries(keys.map((k, i) => [k, values[i]])) } };
    });
  }

  /** All of it or nothing. With `only`, nothing is written unless the stored facts are still as expected. */
  write(w: Write, only?: (meta: Pick<Meta, "datasetId" | "cursor">) => boolean): Promise<boolean> {
    return this.guarded((w.records?.length ?? 0) > 200 || w.files?.length ? this.limits.large : this.limits.write, async (db) => {
      const t = db.transaction(["records", "queue", "meta", "files"], "readwrite"), records = t.objectStore("records"), queue = t.objectStore("queue"), meta = t.objectStore("meta");
      if (only) {
        const [datasetId, cursor] = await Promise.all([meta.get("datasetId"), meta.get("cursor")]);
        if (!only({ datasetId: datasetId as string | undefined, cursor: (cursor as number | undefined) ?? 0 })) { await t.done; return false; }
      }
      const jobs: Promise<unknown>[] = [];
      try {
        if (w.clear) jobs.push(records.clear());
        for (const r of w.records ?? []) jobs.push(records.put(r, `${r.collection}/${r.record.id}`));
        for (const c of w.queue ?? []) jobs.push(queue.put(c));
        for (const f of w.files ?? []) jobs.push(t.objectStore("files").put(f));
        for (const id of w.drop ?? []) jobs.push(queue.delete(id));
        for (const [k, v] of Object.entries(w.meta ?? {})) jobs.push(v === undefined ? meta.delete(k) : meta.put(v, k));
        await Promise.all([...jobs, t.done]);
        return true;
      } catch (e) {
        // A value that can't be stored fails at once, and what was put before it would still be written. So take all of it back.
        for (const j of [...jobs, t.done]) j.catch(() => {});
        try { t.abort(); } catch { /* it has already ended */ }
        throw e;
      }
    });
  }

  /** The pictures that wait, one at a time, because each may be large. */
  waitingFiles = () => this.guarded(this.limits.read, (db) => db.getAllKeys("files"));
  waitingFile = (checksum: string) => this.guarded(this.limits.large, (db) => db.get("files", checksum));
  dropFile = (checksum: string) => this.guarded(this.limits.write, (db) => db.delete("files", checksum));
}
