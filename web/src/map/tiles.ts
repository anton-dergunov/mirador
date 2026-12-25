// Where every piece of the map comes from, in this order (R76): the files on this device, what was seen before, the server,
// the internet. Otherwise it is "not there", and MapLibre draws the nearest coarser one (`sparse`): never a hole, never an
// error.
//
// - What wasn't there because of the network is owed: it is asked for again when the network is back.
// - Slow internet doesn't hold the map up: the coarser map is shown, and the tile is drawn when it arrives.
// - Something seen more than a month ago is shown, and fetched anew behind it. Without internet, age doesn't matter.
export type Kind = "map" | "protomaps" | "heights" | "relief";
export interface Tile { z: number; x: number; y: number }
export interface Parts {
  device: (kind: Kind, z: number, x: number, y: number) => Promise<ArrayBuffer | undefined>;
  server: (kind: Kind, z: number, x: number, y: number) => Promise<ArrayBuffer | undefined>;
  seen: { tile: (key: string) => Promise<{ data: ArrayBuffer; at: number } | undefined>; keep: (key: string, data: ArrayBuffer) => void };
  url: (kind: Kind, z: number, x: number, y: number) => Promise<string>;
  get: (url: string, signal: AbortSignal) => Promise<Response>;
  /** Whether the internet may and can be used. */
  internet: () => boolean;
  now?: () => number;
}
export interface Listener {
  /** The service behind this kind gave a tile, or didn't answer as it should. */
  good?: (kind: Kind) => void; bad?: (kind: Kind) => void;
  /** These tiles can now be had, or all of that kind. */
  redraw?: (kind: Kind, tiles?: Tile[]) => void;
}
export const FRESH = 30 * 86_400_000, PATIENCE = 4000, HURRY = 700, REST = 10_000, LONGEST = 60_000, GIVE_UP = 30_000;
const MOST = 400, SETTLE = 300, AGAIN = 1000, TRIES = 5;
/** As the server says it, so that MapLibre looks for a coarser tile. */
export const missing = (what: string) => Object.assign(new Error(`${what} isn't there`), { status: 404 });
const under = (a: Tile, t: Tile) => a.z < t.z && t.x >> (t.z - a.z) === a.x && t.y >> (t.z - a.z) === a.y;

/** How one service answers: after a failure it is left alone for a while, longer each time. A tile stays owed until it was
 *  delivered, because MapLibre passes over a redraw while it still looks for something coarser; after a few redraws that
 *  nobody took up, it is out of view and forgotten. */
interface Line { until: number; rest: number; slow: boolean; owed: Map<string, { tile: Tile; tries: number }>; timer?: ReturnType<typeof setTimeout>; soon?: ReturnType<typeof setTimeout> }

export class Tiles {
  private lines = new Map<Kind, Line>(); private listeners = new Set<Listener>();
  private asked = new Map<string, { answer: Promise<ArrayBuffer>; waiting: number; abort: AbortController }>(); private coming = new Map<string, Promise<ArrayBuffer | null>>();
  private now: () => number;
  constructor(private parts: Parts) { this.now = parts.now ?? Date.now; }
  listen = (l: Listener) => { this.listeners.add(l); return () => void this.listeners.delete(l); };
  private line(kind: Kind) { let l = this.lines.get(kind); if (!l) this.lines.set(kind, (l = { until: 0, rest: 0, slow: false, owed: new Map() })); return l; }

  /** One tile. The same one asked for twice is looked for once; it is given up when nobody waits for it any more. */
  get(kind: Kind, z: number, x: number, y: number, signal?: AbortSignal): Promise<ArrayBuffer> {
    const key = `${kind}/${z}/${x}/${y}`; let a = this.asked.get(key);
    if (!a) { const abort = new AbortController(), made = { answer: this.look(kind, { z, x, y }, key, abort.signal).finally(() => { if (this.asked.get(key) === made) this.asked.delete(key); }), waiting: 0, abort }; this.asked.set(key, (a = made)); }
    const mine = a; mine.waiting++;
    signal?.addEventListener("abort", () => { if (!--mine.waiting) { if (this.asked.get(key) === mine) this.asked.delete(key); mine.abort.abort(); } }, { once: true });
    return mine.answer;
  }
  private async look(kind: Kind, t: Tile, key: string, signal: AbortSignal): Promise<ArrayBuffer> {
    const data = await this.find(kind, t, key, signal); this.line(kind).owed.delete(key); return data;
  }
  private async find(kind: Kind, t: Tile, key: string, signal: AbortSignal): Promise<ArrayBuffer> {
    const { parts } = this, l = this.line(kind), { z, x, y } = t;
    const own = await parts.device(kind, z, x, y).catch(() => undefined); if (own) return own;
    const seen = await parts.seen.tile(key).catch(() => undefined), can = () => parts.internet() && this.now() >= l.until;
    if (seen) { if (can() && this.now() - seen.at > FRESH) this.renew(kind, t, key, seen.data); return seen.data; }
    // MapLibre looks for something coarser in place of a tile that is owed: that must be quick, and needn't come from afar.
    if (!l.owed.get(key)?.tries && [...l.owed.values()].some((o) => under(t, o.tile))) { this.owe(l, key, t); throw missing(key); }
    const near = await parts.server(kind, z, x, y).catch(() => undefined); if (near) { parts.seen.keep(key, near); return near; }
    if (!can()) { this.owe(l, key, t); throw missing(key); }
    return this.fromInternet(kind, t, key, signal);
  }
  private async fromInternet(kind: Kind, t: Tile, key: string, signal: AbortSignal): Promise<ArrayBuffer> {
    const l = this.line(kind), late = new AbortController(), job = this.fetch(kind, t, key, AbortSignal.any([late.signal, AbortSignal.timeout(GIVE_UP)])), stop = () => late.abort();
    signal.addEventListener("abort", stop); let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const first = await Promise.race([job, new Promise<"late">((done) => { timer = setTimeout(() => done("late"), l.slow ? HURRY : PATIENCE); })]);
      if (first === "late") { l.slow = true; this.owe(l, key, t); throw missing(key); }          // It goes on, and is drawn when it arrives.
      if (!first) { l.owed.delete(key); throw missing(key); }
      l.slow = false; return first;
    } catch (e) { if (signal.aborted) throw signal.reason; if ((e as { status?: number }).status !== 404) this.owe(l, key, t); throw missing(key); } finally { clearTimeout(timer); signal.removeEventListener("abort", stop); }
  }
  /** Fetches and keeps a tile; null when the service says that there is none. */
  private fetch(kind: Kind, t: Tile, key: string, signal: AbortSignal): Promise<ArrayBuffer | null> {
    const there = this.coming.get(key); if (there) return there;
    const job = (async () => {
      const l = this.line(kind); let data: ArrayBuffer | null;
      try {
        const r = await this.parts.get(await this.parts.url(kind, t.z, t.x, t.y), signal); if (!r.ok && r.status !== 404) throw new Error(`answered ${r.status}`);
        data = r.ok ? await r.arrayBuffer() : null;
      } catch (e) { if (!(signal.aborted && (signal.reason as Error)?.name === "AbortError")) this.failed(kind, l); throw e; }
      if (data) this.parts.seen.keep(key, data);
      l.until = l.rest = 0; clearTimeout(l.timer); l.timer = undefined; this.listeners.forEach((f) => f.good?.(kind));
      if (l.owed.size) this.later(kind, SETTLE);
      return data;
    })().finally(() => this.coming.delete(key));
    job.catch(() => {}); this.coming.set(key, job); return job;
  }
  private renew(kind: Kind, t: Tile, key: string, old: ArrayBuffer) {
    void this.fetch(kind, t, key, AbortSignal.timeout(GIVE_UP)).then((data) => { if (data && !same(data, old)) this.listeners.forEach((f) => f.redraw?.(kind, [t])); }, () => {});
  }
  private failed(kind: Kind, l: Line) {
    this.listeners.forEach((f) => f.bad?.(kind)); if (this.now() < l.until) return;          // The others of the same moment.
    l.rest = Math.min(LONGEST, l.rest * 2 || REST); l.until = this.now() + l.rest; clearTimeout(l.timer); l.timer = setTimeout(() => this.redraw(kind), l.rest);
  }
  private owe(l: Line, key: string, tile: Tile) { if (l.owed.size < MOST) l.owed.set(key, { tile, tries: 0 }); }
  private later(kind: Kind, ms: number) { const l = this.line(kind); l.soon ??= setTimeout(() => { l.soon = undefined; this.redraw(kind); }, ms); }
  /** Asks again for what is owed: only what is in view is really fetched. */
  private redraw(kind: Kind) {
    const l = this.line(kind), tiles: Tile[] = []; if (!this.parts.internet() || this.now() < l.until) return;
    for (const [key, o] of l.owed) { if (this.coming.has(key)) continue; if (++o.tries > TRIES) l.owed.delete(key); else tiles.push(o.tile); }
    if (tiles.length) { this.listeners.forEach((f) => f.redraw?.(kind, tiles)); this.later(kind, AGAIN); }
  }
  /** The internet is back, or may be used again. */
  wake() { for (const [kind, l] of this.lines) { l.until = l.rest = 0; l.slow = false; clearTimeout(l.timer); for (const o of l.owed.values()) o.tries = 0; this.redraw(kind); } }
  /** The files on the device have changed. */
  anew() { for (const kind of ["map", "heights"] as const) { this.line(kind).owed.clear(); this.listeners.forEach((f) => f.redraw?.(kind)); } }
}
function same(a: ArrayBuffer, b: ArrayBuffer) { if (a.byteLength !== b.byteLength) return false; const x = new Uint8Array(a), y = new Uint8Array(b); return x.every((v, i) => v === y[i]); }
