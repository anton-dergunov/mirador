import "fake-indexeddb/auto";
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { boxAround, boxWithin, covers, tileAt, tileBox, withCorner, type Box } from "./box";
import type { Disk } from "./disk";
import { Keeper, WORLD, type Area, type Listing, type MapFile } from "./keeper";
import { download, resumeAt, Stopped, type Job, type Target } from "./pieces";
import { MapStore } from "./store";

const bytes = (n: number, of = 1) => new Uint8Array(n).fill(of).buffer as ArrayBuffer, sha = (b: ArrayBuffer) => createHash("sha256").update(new Uint8Array(b)).digest("hex");

describe("boxes", () => {
  it("leaves a margin around the places, also around a single one", () => {
    const [w, s, e, n] = boxAround([[5, 60], [7, 61]])!; expect(w).toBeLessThan(4.8); expect(e).toBeGreaterThan(7.2); expect(s).toBeLessThan(59.9); expect(n).toBeGreaterThan(61.1);
    const one = boxAround([[5, 60]])!; expect((one[3] - one[1]) * 111.2).toBeCloseTo(6, 1); expect((one[2] - one[0]) * 111.2 * Math.cos((60 * Math.PI) / 180)).toBeCloseTo(6, 1); expect(boxAround([])).toBeUndefined();
  });
  it("never leaves the map, nor turns inside out", () => {
    expect(boxAround([[179.99, 84.99]])).toEqual([expect.any(Number), expect.any(Number), 180, 85]); expect(boxWithin([0, 0, 10, 10], 0.5)).toEqual([2.5, 2.5, 7.5, 7.5]);
    const b: Box = [5, 60, 6, 61]; expect(withCorner(b, 0, 1, [4, 59])).toEqual([4, 59, 6, 61]); const [w, s, e, n] = withCorner(b, 0, 1, [9, 70]); expect(w).toBeLessThan(e); expect(s).toBeLessThan(n);
  });
  it("knows which tiles a box touches", () => {
    const f = { minzoom: 7, maxzoom: 14 }, b: Box = [5, 60, 5.4, 60.2];
    for (const z of [7, 10, 14]) { const [x, y] = tileAt(z, [5.2, 60.1]); expect(covers(f, b, z, x, y)).toBe(true); expect(covers(f, b, z, x + 2 ** (z - 5), y)).toBe(false); const [w, s, e, n] = tileBox(z, x, y); expect(w <= 5.2 && e >= 5.2 && s <= 60.1 && n >= 60.1).toBe(true); }
    expect(covers(f, b, 6, ...tileAt(6, [5.2, 60.1]))).toBe(false); expect(covers({ minzoom: 0, maxzoom: 6 }, null, 3, 0, 0)).toBe(true);
  });
});

/** A file in memory, and a server that gives pieces of `whole`. */
class Memory implements Target {
  data = new Uint8Array(0); room = Infinity;
  getSize = () => this.data.length;
  truncate = (n: number) => { const d = new Uint8Array(n); d.set(this.data.subarray(0, n)); this.data = d; };
  write = (d: ArrayBuffer, { at }: { at: number }) => { const n = Math.min(d.byteLength, this.room - at); this.truncate(Math.max(this.data.length, at + n)); this.data.set(new Uint8Array(d, 0, n), at); return n; };
  flush = () => {};
}
const whole = Uint8Array.from({ length: 25 }, (_, i) => i), job: Job = { name: "a.pmtiles", url: "/a", token: "t", bytes: 25, piece: 10, pieces: [0, 10, 20].map((i) => sha(whole.slice(i, i + 10).buffer)) };
const serving = (answer: (from: number, to: number, n: number) => Uint8Array | number | Error = (a, b) => whole.slice(a, b + 1)) => { let n = 0; return vi.fn(async (_: unknown, init?: RequestInit) => { const [, a, b] = /bytes=(\d+)-(\d+)/.exec((init!.headers as Record<string, string>).Range)!, r = answer(+a, +b, n++); if (r instanceof Error) throw r; return typeof r === "number" ? new Response("", { status: r }) : new Response(r as BodyInit, { status: 206 }); }) as unknown as typeof fetch & ReturnType<typeof vi.fn>; };
const why = (p: Promise<unknown>) => p.then(() => "done", (e) => (e as Stopped).reason), never = new AbortController().signal;

describe("downloading in pieces", () => {
  it("goes on after the last good piece", async () => {
    expect([resumeAt(0, 10, 25), resumeAt(19, 10, 25), resumeAt(25, 10, 25), resumeAt(30, 10, 25)]).toEqual([0, 10, 25, 0]);
    const f = new Memory(), told: number[] = []; expect(await why(download(job, f, () => {}, never, serving((a, b, n) => (n === 1 ? new TypeError("gone") : whole.slice(a, b + 1)))))).toBe("offline"); expect(f.data.length).toBe(10);
    f.write(bytes(4, 99), { at: 10 }); const get = serving(); await download(job, f, (n) => told.push(n), never, get); expect([...f.data]).toEqual([...whole]); expect(told).toEqual([10, 20, 25]); expect(get).toHaveBeenCalledTimes(2);
  });
  it("never keeps a damaged piece, and tries it once more", async () => {
    const f = new Memory(), bad = new Uint8Array(10).fill(9); await download(job, f, () => {}, never, serving((a, b, n) => (n === 0 ? bad : whole.slice(a, b + 1)))); expect([...f.data]).toEqual([...whole]);
    const g = new Memory(); expect(await why(download(job, g, () => {}, never, serving(() => bad)))).toBe("damaged"); expect(g.data.length).toBe(0);
  });
  it("says why it stopped", async () => {
    for (const [status, reason] of [[404, "gone"], [401, "signed out"], [500, "offline"], [200, "offline"]] as const) expect(await why(download(job, new Memory(), () => {}, never, serving(() => status)))).toBe(reason);
    const small = new Memory(); small.room = 14; expect(await why(download(job, small, () => {}, never, serving()))).toBe("full"); expect(small.data.length).toBe(10);
    const abort = new AbortController(); expect(await why(download(job, new Memory(), (n) => n === 10 && abort.abort(), abort.signal, serving((a, b) => (abort.signal.aborted ? new DOMException("", "AbortError") : whole.slice(a, b + 1)))))).toBe("stopped");
  });
});

let n = 0;
describe("tiles that were seen", () => {
  const made = () => { let time = 1e12; const s = new MapStore(`seen-${n++}`, () => time); return { s, later: (ms: number) => (time += ms) }; };
  it("are there again, and counted", async () => {
    const { s } = made(); s.keep("map/1/0/0", bytes(100)); expect((await s.tile("map/1/0/0"))!.data.byteLength).toBe(100); await s.flush(); s.keep("map/1/0/0", bytes(60)); s.keep("map/1/0/1", bytes(50)); await s.flush();
    expect(await s.seen()).toEqual({ bytes: 110, tiles: 2 }); expect((await s.tile("map/1/0/0"))!.data.byteLength).toBe(60); expect(await s.tile("map/9/9/9")).toBeUndefined();
  });
  it("make room by letting go of what was used longest ago", async () => {
    const { s, later } = made(); s.limit = 1000; for (let i = 0; i < 10; i++) { s.keep(`t${i}`, bytes(100)); await s.flush(); later(1000); }
    later(2 * 86_400_000); await s.tile("t0"); await new Promise((r) => setTimeout(r, 20)); s.keep("new", bytes(100)); await s.flush();
    expect(await s.tile("t0")).toBeDefined(); expect(await s.tile("t1")).toBeUndefined(); expect(await s.tile("new")).toBeDefined(); expect(await s.seen()).toEqual({ bytes: 900, tiles: 9 });
    await s.setLimit(300); expect((await s.seen()).bytes).toBeLessThanOrEqual(300); await s.setLimit(0); s.keep("x", bytes(9)); await s.flush(); expect(await s.seen()).toEqual({ bytes: 0, tiles: 0 });
  });
  it("can be cleared, and the styles stay", async () => {
    const { s } = made(); s.keep("a", bytes(9)); await s.flush(); await s.keepFixed("https://x/style", bytes(7)); s.keep("b", bytes(9)); await s.clear(); await s.flush();
    expect(await s.tile("a")).toBeUndefined(); expect(await s.seen()).toEqual({ bytes: 0, tiles: 0 }); expect((await s.fixed("https://x/style"))!.data.byteLength).toBe(7); expect(await s.fixedBytes()).toBe(7);
  });
});

/** A server and a disk, played. */
function world() {
  const file = (id: string, part: MapFile["part"], build = "20261220"): MapFile => ({ part, name: `${id}-${part}-${build}.pmtiles`, build, bytes: 10, pieces: ["x"], minzoom: part === "map" ? (id === WORLD ? 0 : 7) : 5, maxzoom: id === WORLD ? 6 : 14 });
  const area = (id: string, box: Box | null): Area => ({ id, name: id, box, added: "", about: 20, files: [], waiting: true, error: null });
  const listing: Listing = { piece: 10, overview: 6, newest: "20261220", areas: [] }, up = { on: true }, facts = new Map<string, unknown>(), files = new Map<string, number>(), order: string[] = []; let fails: ((name: string) => Error | undefined) | undefined;
  const ask = <T,>(f: () => T) => async () => { if (!up.on) throw new TypeError("no server"); return structuredClone(f()); };
  const find = (id: string) => listing.areas.find((a) => a.id === id);
  const add = (id: string, box: Box | null) => { if (!find(id)) listing.areas.push(area(id, box)); return find(id)!; };
  const cut = (build = "20261220") => { for (const a of listing.areas) if (a.waiting) Object.assign(a, { waiting: false, files: a.box ? [file(a.id, "map", build), file(a.id, "heights")] : [file(a.id, "map", build)] }); };
  const disk: Disk = { list: async () => new Map(files), open: async () => new Blob([]), remove: async (name) => void files.delete(name),
    download: async (job, told) => { order.push(job.name); if (!up.on) throw new Stopped("offline"); const e = fails?.(job.name); if (e) throw e; told(5); await Promise.resolve(); files.set(job.name, 10); told(10); } };
  const start = () => new Keeper({ disk, token: () => "t", reachable: () => up.on, store: { fact: async (k) => structuredClone(facts.get(k)) as never, setFact: async (k, v) => { facts.set(k, structuredClone(v)); return true; } },
    server: { maps: ask(() => listing), addMap: async (_, _name, box) => ask(() => { add(WORLD, null); return add(`box${box[0]}`, box); })(), addWorld: ask(() => add(WORLD, null)), updateMap: async (_, id) => ask(() => { find(id)!.waiting = true; return find(id)!; })(), removeMap: async (_, id) => ask(() => { listing.areas = listing.areas.filter((a) => a.id !== id); })(), mapFile: (x) => `/f/${x}` } });
  const settle = () => new Promise((r) => setTimeout(r, 15)), states = (k: Keeper) => Object.fromEntries(k.snapshot().rows.map((r) => [r.id, r.state]));
  return { listing, up, files, order, facts, cut, start, settle, states, failing: (f: typeof fails) => (fails = f) };
}
const lakes: Box = [5, 60, 6, 61];

describe("areas kept on the device", () => {
  it("are offered to a device that has none yet, and it writes nothing by itself", async () => {
    const w = world(), k = w.start(); await k.load(); w.listing.areas.push({ id: "box5", name: "Lakes", box: lakes, added: "", about: 20, files: [], waiting: true, error: null }); w.cut(); await k.goOn();
    expect(k.snapshot().server.map((a) => a.name)).toEqual(["Lakes"]); expect(w.facts.has("kept")).toBe(false); await k.keepToo(k.snapshot().server[0]); w.cut(); await k.refresh(); await w.settle(); expect(w.states(k)).toEqual({ world: "ready", box5: "ready" });
  });
  it("bring the overview along, and are drawn when complete", async () => {
    const w = world(), k = w.start(), drawn = vi.fn(); k.onFiles = drawn; await k.load(); drawn.mockClear(); await k.keep("Lakes", lakes);
    expect(w.states(k)).toEqual({ world: "cutting", box5: "cutting" }); expect(k.detail([5.5, 60.5])).toBe(false); w.cut(); await k.refresh(); await w.settle();
    expect(w.states(k)).toEqual({ world: "ready", box5: "ready" }); expect(w.order[0]).toBe("world-map-20261220.pmtiles"); expect(drawn).toHaveBeenCalledTimes(2); expect(k.detail([5.5, 60.5])).toBe(true); expect(k.detail([8, 60.5])).toBe(false); expect(k.overview()).toBe(true);
  });
  it("go on after the app was closed, or the server away", async () => {
    const w = world(), k = w.start(); await k.load(); await k.keep("Lakes", lakes); w.cut(); w.failing((name) => (name.startsWith("box5") ? new Stopped("offline") : undefined)); await k.refresh(); await w.settle(); expect(w.states(k)).toEqual({ world: "ready", box5: "waiting" });
    w.up.on = false; w.failing(undefined); const again = w.start(); await again.load(); await again.goOn(); await w.settle(); expect(w.states(again)).toEqual({ world: "ready", box5: "waiting" }); expect(again.overview()).toBe(true);
    w.up.on = true; await again.goOn(); await w.settle(); expect(w.states(again)).toEqual({ world: "ready", box5: "ready" });
  });
  it("can be paused, and removed without a trace", async () => {
    const w = world(), k = w.start(); await k.load(); await k.keep("Lakes", lakes); await k.pause("box5"); w.cut(); await k.refresh(); await w.settle(); expect(w.states(k)).toEqual({ world: "ready", box5: "paused" });
    await k.again("box5"); await w.settle(); expect(w.states(k).box5).toBe("ready"); await k.remove("box5"); await k.remove(WORLD); expect(w.files.size).toBe(0); expect(k.snapshot().rows).toEqual([]); expect(k.snapshot().server.map((a) => a.id)).toEqual(["box5"]);
  });
  it("keep the old map until the newer one is complete", async () => {
    const w = world(), k = w.start(); await k.load(); await k.keep("Lakes", lakes); w.cut(); await k.refresh(); await w.settle(); expect(k.snapshot().rows[1].newer).toBeUndefined(); w.listing.newest = "20270125"; await k.refresh(); expect(k.snapshot().rows[1].newer).toBe("20270125");
    await k.update("box5"); expect(k.detail([5.5, 60.5])).toBe(true); w.failing(() => new Stopped("offline")); w.cut("20270125"); await k.refresh(); await w.settle(); expect(k.detail([5.5, 60.5])).toBe(true); expect(w.files.has("box5-map-20261220.pmtiles")).toBe(true);
    w.failing(undefined); await k.refresh(); await w.settle(); expect([...w.files.keys()].sort()).toEqual(["box5-heights-20261220.pmtiles", "box5-map-20270125.pmtiles", "world-map-20261220.pmtiles"]);
  });
  it("say what is wrong, and can be tried again", async () => {
    const w = world(), k = w.start(); await k.load(); await k.keep("Lakes", lakes); w.cut(); w.failing((x) => (x.startsWith("box5") ? new Stopped("full") : undefined)); await k.refresh(); await w.settle(); expect(k.snapshot().rows[1]).toMatchObject({ state: "failed", problem: expect.stringContaining("no room") }); expect(w.states(k).world).toBe("ready");
    w.failing(undefined); await k.again("box5"); await w.settle(); expect(w.states(k).box5).toBe("ready");
  });
  it("are fetched again when the browser threw the files away, or the server lost them", async () => {
    const w = world(), k = w.start(); await k.load(); await k.keep("Lakes", lakes); w.cut(); await k.refresh(); await w.settle(); w.files.delete("box5-map-20261220.pmtiles"); w.files.set("left-over.pmtiles", 3); w.listing.areas = w.listing.areas.filter((a) => a.id !== "box5");
    const again = w.start(); await again.load(); expect(again.detail([5.5, 60.5])).toBe(false); await again.goOn(); expect(w.states(again).box5).toBe("cutting"); w.cut(); await again.refresh(); await w.settle(); expect(w.states(again).box5).toBe("ready"); expect(w.files.has("left-over.pmtiles")).toBe(false);
  });
  it("never throws files away when the storage doesn't say what is kept", async () => { const w = world(); w.files.set("some.pmtiles", 3); const k = w.start(); await k.load(); await w.settle(); expect(w.files.size).toBe(1); });
});
