// The map areas that this device keeps: what was chosen, what is on the device, and what is still on its way.
//
// - The server cuts an area; the device downloads the files one after the other, and goes on by itself after a break.
// - An area is drawn once all its files are there. During an update the old ones stay until the new ones are complete.
// - Nothing here needs the server, except to get something new.
import { useSyncExternalStore } from "react";
import { FetchSource, PMTiles, type RangeResponse, type Source } from "pmtiles";
import { covers, holds, type Box } from "./box";
import type { Disk } from "./disk";
import { Stopped, type Reason } from "./pieces";
import type { MapStore } from "./store";
import type { Server } from "../sync/server";

export interface MapFile { part: "map" | "heights"; name: string; build: string; bytes: number; pieces: string[]; minzoom: number; maxzoom: number }
/** An area on the server. The world overview is one without a box. */
export interface Area { id: string; name: string; box: Box | null; added: string; about: number; files: MapFile[]; waiting: boolean; error: string | null; progress?: number }
export interface Listing { piece: number; overview: number; newest: string | null; areas: Area[] }
export interface Sizes { map: number; heights: number; bytes: number; world: number; most: number }
/** An area on this device: `files` are complete and drawn, `target` is what is being downloaded. */
export interface Kept { id: string; name: string; box: Box | null; about: number; files: MapFile[]; target?: MapFile[]; /** The server was asked to cut it. */ asked?: boolean; paused?: boolean }
export type State = "ready" | "cutting" | "loading" | "paused" | "waiting" | "failed";
export interface Row extends Kept { state: State; stored: number; total: number; /** How far the server is, in percent. */ progress: number; problem?: string; /** A build that is at least a month newer. */ newer?: string }

export const WORLD = "world", MONTH = 30 * 86_400_000;
const POLL = 2500, LATER = 30_000, problems: Partial<Record<Reason | "server", string>> = {
  damaged: "It arrived damaged, twice.", full: "This device has no room left for it.", "signed out": "This device is signed out.",
  storage: "This browser doesn't let the app keep files, as in a private window." };
/** "20261220" as a time. */
export const buildTime = (b: string) => Date.parse(`${b.slice(0, 4)}-${b.slice(4, 6)}-${b.slice(6, 8)}T00:00:00Z`);
const sum = (files: MapFile[]) => files.reduce((n, f) => n + f.bytes, 0), sameFiles = (a: MapFile[], b: MapFile[]) => a.map((f) => f.name).join() === b.map((f) => f.name).join();

class Stored implements Source {
  constructor(private name: string, private file: Blob) {}
  getKey = () => this.name;
  getBytes = async (at: number, length: number): Promise<RangeResponse> => ({ data: await this.file.slice(at, at + length).arrayBuffer() });
}

export interface Around {
  disk: Disk; server: Pick<Server, "maps" | "addMap" | "addWorld" | "updateMap" | "removeMap" | "mapFile">; store: Pick<MapStore, "fact" | "setFact">;
  token: () => string | undefined;
  /** Whether it makes sense to ask the server at all. */
  reachable: () => boolean;
}

export class Keeper {
  private kept: Kept[] = []; private list?: Listing; private sizes = new Map<string, number>(); private wrong = new Map<string, string>(); private offline = false;
  private running = new Map<string, AbortController>(); private open = new Map<string, Promise<PMTiles>>(); private timer?: ReturnType<typeof setTimeout>;
  private listeners = new Set<() => void>(); private now?: { rows: Row[]; server: Area[] };
  /** The files that can be drawn have changed. */
  onFiles?: () => void; onWrite?: () => void;
  readonly ready: Promise<void>; private loaded!: () => void;
  constructor(private around: Around, private clock = Date.now) { this.ready = new Promise((done) => (this.loaded = done)); }

  subscribe = (f: () => void) => { this.listeners.add(f); return () => void this.listeners.delete(f); };
  private changed() { this.now = undefined; this.listeners.forEach((f) => f()); }
  private async save() { this.changed(); await this.around.store.setFact("kept", this.kept); this.onWrite?.(); }

  /** What is on the device. Never waits for the network. */
  async load() {
    try {
      const [kept, list, sizes] = await Promise.all([this.around.store.fact<Kept[]>("kept"), this.around.store.fact<Listing>("listing"), this.around.disk.list()]);
      this.sizes = sizes; this.kept = kept ?? this.kept; this.list = list;
      // A browser that ran out of room may have thrown files away: they are downloaded again.
      for (const k of this.kept) if (k.files.length && !this.complete(k.files)) { k.target ??= k.files; k.files = []; }
      // Without an answer from the storage nothing is known, so nothing is taken for left over.
      const known = new Set(this.kept.flatMap((k) => [...k.files, ...(k.target ?? [])].map((f) => f.name)));
      if (kept) for (const name of sizes.keys()) if (!known.has(name)) void this.drop(name);
    } catch (e) { console.info("stored maps:", e); }
    this.loaded(); this.changed(); this.onFiles?.();
  }
  /** Another window changed what is kept. */
  async reread() {
    const kept = await this.around.store.fact<Kept[]>("kept"), sizes = await this.around.disk.list().catch(() => undefined); if (!kept || !sizes || this.running.size) return;
    this.kept = kept; this.sizes = sizes; this.changed(); this.onFiles?.();
  }
  private pending = () => this.kept.some((k) => k.asked || (k.target && !k.paused));
  /** Goes on with everything that was started, and learns what the server has: areas of other devices, and newer maps. */
  async goOn() { await this.ready; this.offline = false; await this.refresh(); }

  private complete = (files: MapFile[]) => files.every((f) => this.sizes.get(f.name) === f.bytes);
  private async drop(name: string) { this.open.delete(name); this.sizes.delete(name); await this.around.disk.remove(name).catch(() => {}); }
  private area = (id: string) => this.list?.areas.find((a) => a.id === id);

  // --- what is shown ---------------------------------------------------------------------------------------------------

  private row = (k: Kept): Row => {
    const files = k.target ?? k.files, a = this.area(k.id), problem = this.wrong.get(k.id), newest = this.list?.newest, build = k.files[0]?.build;
    const state: State = problem ? "failed" : k.paused ? "paused" : k.asked ? (this.offline ? "waiting" : "cutting") : k.target ? (this.offline || !this.running.size ? "waiting" : "loading") : "ready";
    return { ...k, state, problem, progress: a?.progress ?? 0, stored: files.reduce((n, f) => n + Math.min(f.bytes, this.sizes.get(f.name) ?? 0), 0), total: sum(files) || a?.about || k.about,
      newer: newest && build && state === "ready" && buildTime(newest) - buildTime(build) >= MONTH ? newest : undefined };
  };
  snapshot = () => (this.now ??= { rows: [...this.kept].sort((a, b) => +(b.id === WORLD) - +(a.id === WORLD) || a.name.localeCompare(b.name)).map(this.row), server: (this.list?.areas ?? []).filter((a) => a.id !== WORLD && !this.kept.some((k) => k.id === a.id)) });
  has = (id: string) => this.kept.some((k) => k.id === id);
  overview = () => this.kept.some((k) => k.id === WORLD && k.files.length > 0);

  // --- choosing --------------------------------------------------------------------------------------------------------

  private token() { const t = this.around.token(); if (!t) throw new Error("This device is signed out."); return t; }
  private take(a: Area) {
    this.wrong.delete(a.id); const there = this.kept.find((k) => k.id === a.id);
    if (there) Object.assign(there, { asked: true, paused: undefined }); else this.kept.push({ id: a.id, name: a.name, box: a.box, about: a.about, files: [], asked: true });
  }
  /** Keeps a box, and with the first one the world overview, which every area needs around it. */
  async keep(name: string, box: Box) {
    await this.ready; const a = await this.around.server.addMap(this.token(), name, box);
    this.take(a); if (!this.has(WORLD)) this.take({ ...a, id: WORLD, name: "World overview", box: null, about: 0 });
    await this.save(); await this.refresh();
  }
  /** An area that is on the server already, for another device. */
  async keepToo(a: Area) { await this.ready; this.take(a); if (!this.has(WORLD)) return this.keepWorld(); await this.save(); await this.refresh(); }
  async keepWorld() { await this.ready; this.take(await this.around.server.addWorld(this.token())); await this.save(); await this.refresh(); }
  async update(id: string) { await this.around.server.updateMap(this.token(), id); const k = this.kept.find((k) => k.id === id); if (k) k.asked = true; this.wrong.delete(id); await this.save(); await this.refresh(); }
  async pause(id: string) { const k = this.kept.find((k) => k.id === id); if (!k) return; k.paused = true; this.stop(k); await this.save(); }
  async again(id: string) { const k = this.kept.find((k) => k.id === id); if (!k) return; k.paused = undefined; const failed = this.wrong.delete(id) && !k.target; await this.save(); if (failed) return this.update(id); this.offline = false; await this.refresh(); }
  /** From this device only. The server keeps it for the others. */
  async remove(id: string) {
    const k = this.kept.find((k) => k.id === id); if (!k) return; this.kept = this.kept.filter((x) => x !== k); this.wrong.delete(id); this.stop(k); await this.save(); this.onFiles?.();
    for (const f of [...k.files, ...(k.target ?? [])]) await this.drop(f.name);
  }
  async removeFromServer(id: string) { await this.around.server.removeMap(this.token(), id); await this.refresh(); }
  private stop = (k: Kept) => { for (const f of k.target ?? []) this.running.get(f.name)?.abort(); };

  // --- getting it ------------------------------------------------------------------------------------------------------

  /** Asks the server what there is, and downloads what is ready. */
  async refresh(): Promise<void> {
    await this.ready; const token = this.around.token(); if (!token) return;
    try { this.list = await this.around.server.maps(token); this.offline = false; } catch { this.offline = true; this.changed(); if (this.pending()) this.soon(LATER); return; }
    const before = this.pending();
    void this.around.store.setFact("listing", this.list);
    for (const k of this.kept) {
      const a = this.area(k.id);
      if (!a) { if (k.asked || k.target) await this.anew(k, token); continue; }
      if (!k.asked || a.waiting) continue;
      k.asked = undefined;
      if (a.error) this.wrong.set(k.id, `The server couldn't cut it: ${a.error}.`);
      else if (!sameFiles(a.files, k.files)) { this.stop(k); await this.aim(k, a.files); } else k.target = undefined;
    }
    // Another window may have kept something meanwhile: without a change of its own this one writes nothing.
    if (before) { await this.save(); void this.work(); } else this.changed();
    if (this.kept.some((k) => k.asked)) this.soon(POLL);
  }
  /** The server lost it, or another device removed it there: it is cut again. */
  private async anew(k: Kept, token: string) {
    try {
      const a = k.box ? await this.around.server.addMap(token, k.name, k.box) : await this.around.server.addWorld(token);
      k.id = a.id; k.asked = true;
    } catch (e) { this.wrong.set(k.id, e instanceof Error ? e.message : String(e)); k.asked = undefined; }
  }
  private async aim(k: Kept, files: MapFile[]) {
    const old = (k.target ?? []).filter((f) => ![...files, ...k.files].some((x) => x.name === f.name)); k.target = files;
    for (const f of old) await this.drop(f.name);
  }
  /** While somebody looks at the app, it asks again by itself. */
  private soon(ms: number) { clearTimeout(this.timer); this.timer = setTimeout(() => { if (typeof document === "undefined" || document.visibilityState === "visible") void this.refresh(); }, ms); }

  private working = false;
  private async work() {
    if (this.working) return; this.working = true; const tried = new Set<Kept>();
    try {
      for (let k; (k = [...this.kept].sort((a, b) => +(b.id === WORLD) - +(a.id === WORLD)).find((k) => k.target && !k.paused && !this.wrong.has(k.id) && !tried.has(k))); ) {
        tried.add(k); await this.fetchAll(k); if (this.offline) break;
      }
    } finally { this.working = false; this.changed(); }
  }
  private async fetchAll(k: Kept) {
    const files = k.target!, piece = this.list?.piece;
    try {
      for (const f of files) {
        if (this.sizes.get(f.name) === f.bytes) continue; if (k.target !== files || k.paused || !this.kept.includes(k)) return;
        const abort = new AbortController(); this.running.set(f.name, abort); this.changed();
        try { await this.around.disk.download({ name: f.name, url: this.around.server.mapFile(f.name), token: this.token(), bytes: f.bytes, piece: piece!, pieces: f.pieces }, (stored) => { this.sizes.set(f.name, stored); this.changed(); }, abort.signal); }
        finally { this.running.delete(f.name); }
      }
    } catch (e) {
      const reason = e instanceof Stopped ? e.reason : "offline";
      if (!this.kept.includes(k)) { for (const f of files) await this.drop(f.name); return; }
      if (reason === "stopped") return;
      if (reason === "gone") { k.asked = true; await this.save(); return this.soon(POLL); }
      if (problems[reason]) this.wrong.set(k.id, problems[reason]); else { if (reason === "offline") this.offline = true; this.soon(LATER); }
      return this.changed();
    }
    if (k.target !== files || !this.kept.includes(k)) return;
    const old = k.files.filter((f) => !files.some((x) => x.name === f.name)); k.files = files; k.target = undefined;
    await this.save(); this.onFiles?.(); for (const f of old) await this.drop(f.name);
  }

  // --- reading tiles ---------------------------------------------------------------------------------------------------

  private archive(name: string) {
    let a = this.open.get(name);
    if (!a) { a = this.around.disk.open(name).then((file) => new PMTiles(new Stored(name, file))); a.catch(() => this.open.delete(name)); this.open.set(name, a); }
    return a;
  }
  /** A tile from the files on this device. */
  async tile(part: MapFile["part"], z: number, x: number, y: number): Promise<ArrayBuffer | undefined> {
    await this.ready;
    for (const k of this.kept) for (const f of k.files) if (f.part === part && covers(f, k.box, z, x, y)) {
      const t = await (await this.archive(f.name)).getZxy(z, x, y).catch(() => { this.open.delete(f.name); return undefined; }); if (t) return t.data;
    }
  }
  /** Whether a downloaded area, not just the overview, shows this spot. */
  detail = (at: [number, number]) => this.kept.some((k) => k.box && k.files.length > 0 && holds(k.box, at));

  private far = new Map<string, PMTiles>(); private silent = -Infinity;
  /** A tile from an area that the server has. It is asked only for what it is known to have, and when it doesn't answer it is left alone for a while. */
  async fromServer(part: MapFile["part"], z: number, x: number, y: number): Promise<ArrayBuffer | undefined> {
    const token = this.around.token(); if (!token || !this.list || !this.around.reachable() || this.clock() - this.silent < 300_000) return undefined;
    for (const a of this.list.areas) for (const f of a.files) if (f.part === part && covers(f, a.box, z, x, y)) {
      if (!this.far.has(f.name)) {
        const source = new FetchSource(new URL(this.around.server.mapFile(f.name), globalThis.location?.href).href, new Headers({ Authorization: `Bearer ${token}` })), get = source.getBytes.bind(source);
        source.getBytes = (at, length, _signal, etag) => get(at, length, AbortSignal.timeout(1500), etag); this.far.set(f.name, new PMTiles(source));
      }
      try { const t = await this.far.get(f.name)!.getZxy(z, x, y); if (t) return t.data; } catch { this.far.delete(f.name); this.silent = this.clock(); return undefined; }
    }
  }
}
export function useKept(k: Keeper) { return useSyncExternalStore(k.subscribe, k.snapshot); }
