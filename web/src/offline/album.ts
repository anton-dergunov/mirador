// The pictures on this device: every one that a record names is kept here, in the size that is shown, so that all of them
// are there without internet (R35). What was added here is sent first. Records never wait for a picture, and a picture that
// didn't arrive is tried again. Without React and without the browser's own storage, so that it can be tested.
import type { Db } from "../sync/db";
import { ServerError, type Server } from "../sync/server";
import type { Waiting } from "../sync/types";

/** Where the pictures are kept, by checksum. */
export interface Shelf { names(): Promise<string[]>; /** Those that are good enough to show, and are to be fetched once more. */ again?(): Promise<string[]>; put(checksum: string, answer: Response): Promise<void>; remove(checksum: string): Promise<void> }
export type Size = [width: number, height: number];
export interface AlbumState { held: number; wanted: number; sending: number; refused: string[]; busy: boolean }
interface Parts {
  db: Db; shelf: Shelf; server: Server; token: () => string | undefined; reachable: () => boolean;
  /** The files that records name, the ones that still wait included. */
  wanted: () => Set<string>;
  sizes?: Map<string, Size>; keepSizes?: (sizes: Map<string, Size>) => void;
  /** For files that are only fetched: nothing is added here, and they have no size. It says how to get one. */
  fetched?: (token: string, checksum: string) => Promise<Response>;
}
const AT_ONCE = 4, DAY = 86_400_000;

export class Album {
  private waiting = new Map<string, { url: string; at: number }>(); private held = new Set<string>(); private old = new Set<string>(); private refused = new Map<string, string>();
  private sizes: Map<string, Size>; private listeners = new Set<() => void>(); private running?: Promise<boolean>; private again = false; private ready?: Promise<void>;
  private state: AlbumState = { held: 0, wanted: 0, sending: 0, refused: [], busy: false };
  constructor(private p: Parts) { this.sizes = p.sizes ?? new Map(); }

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  getState = () => this.state;
  private tell() {
    const wanted = this.p.wanted();
    this.state = { held: [...wanted].filter((x) => this.held.has(x) || this.waiting.has(x)).length, wanted: wanted.size, sending: this.waiting.size - this.refused.size, refused: [...this.refused.values()], busy: !!this.running };
    this.listeners.forEach((f) => f());
  }

  /** What is on the device. Called by itself before anything else. */
  load = () => (this.ready ??= (async () => {
    // First what only this device has: until that is known, nobody can say where a picture is.
    try { for (const c of this.p.fetched ? [] : await this.p.db.waitingFiles()) { const f = await this.p.db.waitingFile(c); if (f) this.show(f); } } finally { this.known = true; this.tell(); }
    this.held = new Set(await this.p.shelf.names().catch(() => [])); this.old = new Set(await this.p.shelf.again?.().catch(() => [])); this.tell();
  })());
  /** Whether it is known what still waits here. */
  known = false;
  private show(f: Waiting) {
    if (!this.waiting.has(f.checksum)) this.waiting.set(f.checksum, { url: URL.createObjectURL(new Blob([f.data], { type: f.type })), at: f.at });
    this.sizes.set(f.checksum, [f.width, f.height]);
  }
  /** One that was just added here, and is stored with its record. */
  added(f: Waiting) { this.show(f); this.tell(); }

  /** Its own bytes, while only this device has them. */
  local = (checksum: string) => this.waiting.get(checksum)?.url;
  has = (checksum: string) => this.held.has(checksum);
  /** Its full size. Unknown for a moment, until the server has been asked. */
  size = (checksum: string) => this.sizes.get(checksum);
  learn(checksum: string, size: Size) { this.sizes.set(checksum, size); this.p.keepSizes?.(this.sizes); }

  /** Sends what waits, then fetches what is missing. True when everything is here. */
  goOn(): Promise<boolean> {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      let all = false;
      try { await this.load(); do { this.again = false; all = await this.round(); } while (this.again); } catch (e) { console.info("pictures:", e); }
      return all;
    })().finally(() => { this.running = undefined; this.tell(); });
    return this.running;
  }

  private async round(): Promise<boolean> {
    const token = this.p.token(); if (!token || !this.p.reachable()) return false;
    const { db, server, shelf } = this.p;
    for (const [c, { at }] of this.waiting) {
      if (this.refused.has(c)) continue;
      // Taken back again. Undo may still want it, so it goes a day later.
      if (!this.p.wanted().has(c)) { if (Date.now() - at > DAY) await this.sent(c); continue; }
      const f = await db.waitingFile(c); if (!f) { await this.sent(c); continue; }
      try { await server.sendPicture(token, c, f.data); await shelf.put(c, await server.viewPicture(token, c)); this.held.add(c); } catch (e) {
        // Without an answer it is tried again. A refusal is for good; the picture stays here, and is shown here.
        if (!(e instanceof ServerError) || ![400, 413, 422].includes(e.status)) throw e;
        this.refused.set(c, e.message); this.tell(); continue;
      }
      await this.sent(c); this.tell();
    }

    const wanted = this.p.wanted(), missing = [...wanted].filter((c) => (!this.held.has(c) || this.old.has(c)) && !this.waiting.has(c));
    if (!this.p.fetched && [...wanted].some((c) => !this.sizes.has(c))) { for (const [c, s] of Object.entries(await server.pictureSizes(token))) this.sizes.set(c, s); this.p.keepSizes?.(this.sizes); }
    this.tell(); let absent = 0, failed: unknown;
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let c; !failed && (c = missing.shift()); ) {
        try { await shelf.put(c, await (this.p.fetched ?? server.viewPicture)(token, c)); this.held.add(c); this.old.delete(c); if (this.held.size % 10 === 0) this.tell(); }
        catch (e) { if (e instanceof ServerError && e.status === 404) absent++; /* another device has yet to send it */ else failed = e; }
      }
    }));
    if (failed) throw failed;
    // Only once everything is here, and with the server at hand, does what no record names any more go.
    const now = this.p.wanted(); for (const c of [...this.held]) if (!now.has(c)) { await shelf.remove(c); this.held.delete(c); }
    return !absent;
  }
  private async sent(c: string) {
    await this.p.db.dropFile(c); const url = this.waiting.get(c)?.url; this.waiting.delete(c);
    // A page may still show it from there.
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
