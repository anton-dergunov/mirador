// This device's copy of all records. Every screen reads only from here.
//
// `base` is what the server has confirmed. Changes that still wait lie on top of it, so that a pulled record never
// hides an edit. An edit counts, and shows, only once it is stored on the device.
import { SCHEMA_VERSION } from "../model.gen";
import { Db, type Write } from "./db";
import { names, newId, type Change, type Collections, type Data, type Grouped, type Meta, type Name, type Op, type Rec, type Reply, type Waiting } from "./types";

type Base = Map<string, Map<string, Rec>>;
export interface Sent { datasetId?: string; cursor: number; changes: Change[] }

/** One waiting change on top of the records, as the server will most likely apply it. */
function put(view: Base, touched: Set<string>, c: Change, device?: string) {
  for (const op of c.ops) {
    if (!touched.has(op.collection)) { view.set(op.collection, new Map(view.get(op.collection))); touched.add(op.collection); }
    const list = view.get(op.collection)!, now = list.get(op.id), edited = { editedAt: c.at, editedBy: `device:${device ?? "this device"}` };
    if (op.op === "create") list.set(op.id, { ...now, ...tidy(op.fields), id: op.id, ...edited, deleted: undefined });
    else if (!now) continue;
    else if (op.op === "delete") list.set(op.id, { ...now, ...edited, deleted: true });
    else if (op.op === "undelete") list.set(op.id, { ...now, ...edited, deleted: undefined });
    else {
      const fields = tidy(Object.fromEntries(Object.entries(op.fields).map(([k, v]) => [k, v.new])));
      if (now.deleted && Object.keys(fields).every((k) => k === "position" || k === "alsoPositions")) continue;
      list.set(op.id, { ...now, ...fields, ...edited, deleted: undefined });
    }
  }
}
const tidy = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v ?? undefined]));

export class Replica {
  private base: Base = new Map();
  private queue: Change[] = [];
  private view: Base = new Map();
  private shown!: Data;
  private listeners = new Set<() => void>();
  private last: Promise<unknown> = Promise.resolve();
  meta: Meta = { cursor: 0 };
  /** Called after every write, to tell other windows of the same browser. */
  onWrite?: () => void;

  /** Called with every change made on this device, to offer Undo. */
  onCommit?: (c: Change) => void;

  constructor(readonly db = new Db()) { this.draw(); }

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  /** The present records, a new object after every change. */
  data = () => this.shown;

  private draw() {
    this.view = new Map(this.base);
    const touched = new Set<string>();
    for (const c of this.queue) put(this.view, touched, c, this.meta.device);
    this.shown = Object.fromEntries(names.map((n) => [n, [...(this.view.get(n)?.values() ?? [])]])) as unknown as Data;
    this.listeners.forEach((f) => f());
  }
  /** One thing after the other: an edit made while an answer is being stored must not get lost between the two. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const job = this.last.then(work, work);
    this.last = job.catch(() => {});
    return job;
  }
  private async store(w: Write, only?: Parameters<Db["write"]>[1]) { const ok = await this.db.write(w, only); if (ok) this.onWrite?.(); return ok; }

  load = () => this.inTurn(() => this.read());
  private async read() {
    const { records, queue, meta } = await this.db.read();
    this.base = new Map();
    for (const { collection, record } of records) (this.base.get(collection) ?? this.base.set(collection, new Map()).get(collection)!).set(record.id, record);
    this.queue = queue; this.meta = meta;
    // The shape of the records changed with an update of the app: fetch all of them again. What waits is kept.
    if (meta.datasetId && meta.schemaVersion !== SCHEMA_VERSION) await this.setMeta({ datasetId: undefined, cursor: 0 });
    this.draw();
  }

  get<K extends Name>(collection: K, id: string): Collections[K] | undefined { return this.view.get(collection)?.get(id) as Collections[K] | undefined; }
  /** The revision of a record as the server last gave it: what this device had seen when it deletes. */
  seen = (collection: string, id: string) => this.base.get(collection)?.get(id)?.revision ?? 0;
  confirmed = (): Grouped => Object.fromEntries([...this.base].map(([k, v]) => [k, [...v.values()]]));
  waiting = () => this.queue.filter((c) => !c.refused);
  refused = () => this.queue.filter((c) => c.refused);

  /** An edit: stored together with its place in the queue. Rejects, with nothing changed, if the device can't store it.
   *  A picture that comes with it is stored in the same step, and is sent later. */
  commit(message: string, ops: Op[], file?: Waiting): Promise<Change | undefined> {
    if (!ops.length) return Promise.resolve(undefined);
    return this.inTurn(async () => {
      const c: Change = { id: newId(), seq: Math.max(Date.now(), (this.queue.at(-1)?.seq ?? 0) + 1), at: new Date().toISOString(), message, ops };
      await this.store({ queue: [c], ...(file && { files: [file] }) });
      this.queue = [...this.queue, c]; this.draw(); this.onCommit?.(c);
      return c;
    });
  }

  toSend = (): Sent => ({ datasetId: this.meta.datasetId, cursor: this.meta.datasetId ? this.meta.cursor : 0, changes: this.waiting() });

  /** Stores the server's answer to `sent`. Edits made in the meantime stay in the queue, on top of it. */
  receive(sent: Sent, reply: Reply): Promise<void> {
    return this.inTurn(async () => {
      const sentIds = new Set(sent.changes.map((c) => c.id)), results = reply.results.filter((r) => sentIds.has(r.id));
      const refused = results.filter((r) => r.status === "refused"), drop = results.filter((r) => r.status !== "refused").map((r) => r.id);
      const marked = this.queue.flatMap((c) => { const r = refused.find((x) => x.id === c.id); return r ? [{ ...c, refused: { code: r.code ?? "error", reason: r.reason ?? "", record: r.record } }] : []; });
      const records = Object.entries(reply.records).flatMap(([collection, list]) => list.map((record) => ({ collection, record })));
      const meta: Partial<Meta> = { datasetId: reply.datasetId, cursor: reply.cursor, schemaVersion: SCHEMA_VERSION, lastSync: new Date().toISOString(), device: reply.device, replaced: undefined };
      const clear = !sent.datasetId;
      // Another window of this browser may have synced in the meantime: then this answer is out of date.
      const ok = await this.store({ clear, records, drop, queue: marked, meta }, (now) => now.datasetId === sent.datasetId && (!sent.datasetId || now.cursor === sent.cursor));
      if (!ok) return this.read();
      if (clear) this.base = new Map(); else this.base = new Map(this.base);
      for (const [collection, list] of Object.entries(reply.records)) {
        const all = new Map(this.base.get(collection));
        for (const r of list) all.set(r.id, r);
        this.base.set(collection, all);
      }
      this.queue = this.queue.filter((c) => !drop.includes(c.id)).map((c) => marked.find((m) => m.id === c.id) ?? c);
      this.meta = { ...this.meta, ...meta };
      this.draw();
    });
  }

  /** A refused change: send it once more, or give it up. */
  retry = (id: string) => this.inTurn(async () => {
    const c = this.queue.find((x) => x.id === id && x.refused); if (!c) return;
    const { refused: _, ...again } = c;
    await this.store({ queue: [again] });
    this.queue = this.queue.map((x) => (x.id === id ? again : x)); this.draw();
  });
  discard = (id: string) => this.inTurn(async () => {
    if (!this.queue.some((x) => x.id === id && x.refused)) return;
    await this.store({ drop: [id] });
    this.queue = this.queue.filter((x) => x.id !== id); this.draw();
  });

  note = (meta: Partial<Meta>) => this.inTurn(async () => { await this.setMeta(meta); this.draw(); });
  private async setMeta(meta: Partial<Meta>) { await this.store({ meta }); this.meta = { ...this.meta, ...meta }; }

  /** After a restore: take the server's records as they are. They arrive with the next sync, which also sends what waits. */
  useServer = () => this.note({ datasetId: undefined, cursor: 0, replaced: undefined });

  /** After a restore: the server's records, and on top of them, before everything that waits, what it is missing. */
  putBack(server: { datasetId: string; revision: number; records: Grouped }, ops: Op[]): Promise<void> {
    return this.inTurn(async () => {
      const change: Change = { id: newId(), seq: (this.queue[0]?.seq ?? Date.now()) - 1, at: new Date().toISOString(), message: "Put back after a restore", ops };
      const records = Object.entries(server.records).flatMap(([collection, list]) => list.map((record) => ({ collection, record })));
      await this.store({ clear: true, records, queue: ops.length ? [change] : [], meta: { datasetId: server.datasetId, cursor: server.revision, replaced: undefined, schemaVersion: SCHEMA_VERSION } });
      await this.read();
    });
  }
}
