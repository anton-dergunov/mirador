import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FRESH, GIVE_UP, PATIENCE, REST, Tiles, type Kind, type Tile } from "./tiles";

const data = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer, text = (b: ArrayBuffer) => new TextDecoder().decode(b);
/** Every source, each with what it has. The internet answers after `wait` ms. */
function made() {
  const has = { device: new Map<string, string>(), server: new Map<string, string>(), seen: new Map<string, { data: ArrayBuffer; at: number }>() };
  const net = { on: true, status: 200, wait: 10, broken: false, body: (key: string) => `net ${key}` }, asked: string[] = [], redrawn: [Kind, Tile[] | undefined][] = [], good = vi.fn(), bad = vi.fn();
  const find = (m: Map<string, string>) => async (k: Kind, z: number, x: number, y: number) => { const s = m.get(`${k}/${z}/${x}/${y}`); return s === undefined ? undefined : data(s); };
  const t = new Tiles({ device: find(has.device), server: find(has.server), seen: { tile: async (k) => has.seen.get(k), keep: (k, d) => void has.seen.set(k, { data: d, at: Date.now() }) },
    url: async (k, z, x, y) => `${k}/${z}/${x}/${y}`, internet: () => net.on,
    get: (url, signal) => new Promise((done, fail) => { asked.push(url); const timer = setTimeout(() => (net.broken ? fail(new TypeError("no network")) : done(new Response(net.status === 200 ? net.body(url) : "", { status: net.status }))), net.wait); signal.addEventListener("abort", () => { clearTimeout(timer); fail(signal.reason); }); }) });
  t.listen({ good, bad, redraw: (k, tiles) => redrawn.push([k, tiles]) });
  const get = async (key: string, signal?: AbortSignal) => { const [k, z, x, y] = key.split("/"); return t.get(k as Kind, +z, +x, +y, signal).then(text, (e) => e.status ?? "gave up"); };
  /** Asks, and lets the time pass that an answer needs. */
  const soon = async (key: string, ms = 50) => { const p = get(key); await vi.advanceTimersByTimeAsync(ms); return p; };
  return { t, has, net, asked, redrawn, good, bad, get, soon };
}
beforeEach(() => void vi.useFakeTimers({ now: 1.8e12 })); afterEach(() => void vi.useRealTimers());
const T = "map/12/2100/1200", UP = "map/11/1050/600";

describe("the order of a tile", () => {
  it("is device, seen before, server, internet", async () => {
    const m = made(); expect(await m.soon(T)).toBe(`net ${T}`); expect(m.has.seen.has(T)).toBe(true); m.has.seen.clear();
    m.has.server.set(T, "server"); expect(await m.soon(T)).toBe("server"); expect(text(m.has.seen.get(T)!.data)).toBe("server");
    m.has.seen.set(T, { data: data("seen"), at: Date.now() }); expect(await m.soon(T)).toBe("seen"); m.has.device.set(T, "device"); expect(await m.soon(T)).toBe("device"); expect(m.asked).toEqual([T]);
  });
  it("ends in 'not there' without internet, and is asked again when it is back", async () => {
    const m = made(); m.net.on = false; expect(await m.soon(T)).toBe(404); expect(m.asked).toEqual([]); expect(m.bad).not.toHaveBeenCalled();
    m.net.on = true; m.t.wake(); expect(m.redrawn).toEqual([["map", [{ z: 12, x: 2100, y: 1200 }]]]); expect(await m.soon(T)).toBe(`net ${T}`); await vi.advanceTimersByTimeAsync(60_000); expect(m.redrawn.length).toBe(1);
  });
  it("stays owed when the redraw comes while something coarser is still looked for", async () => {
    const m = made(); m.net.on = false; expect(await m.soon(T)).toBe(404); m.net.on = true; m.t.wake(); expect(await m.soon(UP)).toBe(404);          // MapLibre passed over the redraw of T.
    await vi.advanceTimersByTimeAsync(1100); expect(m.redrawn.at(-1)![1]).toContainEqual({ z: 12, x: 2100, y: 1200 }); expect(await m.soon(T)).toBe(`net ${T}`); expect(await m.soon(UP)).toBe(`net ${UP}`);
  });
  it("is forgotten when nobody looks at it any more", async () => { const m = made(); m.net.on = false; await m.soon(T); m.net.on = true; m.t.wake(); await vi.advanceTimersByTimeAsync(60_000); expect(m.redrawn.length).toBe(5); expect(await m.soon(UP)).toBe(`net ${UP}`); });
  it("looks once for a tile that is asked for twice, and gives it up when nobody waits", async () => {
    const m = made(), a = new AbortController(), b = new AbortController(), one = m.get(T, a.signal), two = m.get(T, b.signal); await vi.advanceTimersByTimeAsync(1); a.abort(); await vi.advanceTimersByTimeAsync(50); expect(await two).toBe(`net ${T}`); void one; expect(m.asked.length).toBe(1);
    const c = new AbortController(), three = m.get(UP, c.signal); await vi.advanceTimersByTimeAsync(1); c.abort(); expect(await three).toBe("gave up"); expect(m.bad).not.toHaveBeenCalled(); expect(m.has.seen.has(UP)).toBe(false);
  });
  it("takes the service's word that there is no tile", async () => { const m = made(); m.net.status = 404; expect(await m.soon(T)).toBe(404); expect(m.good).toHaveBeenCalled(); m.t.wake(); expect(m.redrawn).toEqual([]); });
});

describe("a tile that was seen", () => {
  it("is renewed behind the map after a month, and drawn anew only if it changed", async () => {
    const m = made(), old = Date.now() - FRESH - 1; m.has.seen.set(T, { data: data("old"), at: old }); expect(await m.soon(T)).toBe("old"); expect(await m.soon(T)).toBe(`net ${T}`); expect(m.redrawn).toEqual([["map", [{ z: 12, x: 2100, y: 1200 }]]]);
    m.has.seen.set(T, { data: data(`net ${T}`), at: old }); await m.soon(T); expect(m.asked.length).toBe(2); expect(m.redrawn.length).toBe(1);
  });
  it("is good however old it is without internet", async () => { const m = made(); m.net.on = false; m.has.seen.set(T, { data: data("old"), at: 0 }); expect(await m.soon(T)).toBe("old"); expect(m.asked).toEqual([]); });
});

describe("internet that is slow or gone", () => {
  it("shows something coarser meanwhile, and the tile when it arrives", async () => {
    const m = made(); m.net.wait = PATIENCE + 2000; const p = m.get(T); await vi.advanceTimersByTimeAsync(PATIENCE + 1); expect(await p).toBe(404);
    m.has.device.set(UP, "coarse"); expect(await m.soon(UP, 1)).toBe("coarse"); expect(await m.soon("map/10/525/300", 1)).toBe(404); expect(m.asked).toEqual([T]);          // Looking for something coarser never waits.
    await vi.advanceTimersByTimeAsync(3000); expect(m.redrawn[0][1]).toContainEqual({ z: 12, x: 2100, y: 1200 }); expect(await m.soon(T, 1)).toBe(`net ${T}`); expect(m.asked).toEqual([T]);
  });
  it("is left alone for a while after a failure, longer each time, and asked again by itself", async () => {
    const m = made(); m.net.broken = true; const all = ["map/12/1/1", "map/12/2/1", "map/12/3/1"].map((k) => m.get(k)); await vi.advanceTimersByTimeAsync(20); expect(await Promise.all(all)).toEqual([404, 404, 404]); expect(m.bad).toHaveBeenCalledTimes(3);
    expect(await m.soon("map/12/4/1", 1)).toBe(404); expect(m.asked.length).toBe(3); await vi.advanceTimersByTimeAsync(REST); expect(m.redrawn.length).toBe(1); expect(m.redrawn[0][1]!.length).toBe(4);
    expect(await m.soon("map/12/1/1")).toBe(404); await vi.advanceTimersByTimeAsync(REST); expect(m.redrawn.length).toBe(1); await vi.advanceTimersByTimeAsync(REST); expect(m.redrawn.length).toBeGreaterThan(1);
    m.net.broken = false; expect(await m.soon("map/12/1/1")).toBe("net map/12/1/1"); expect(await m.soon("map/12/9/1")).toBe("net map/12/9/1");
  });
  it("doesn't take the other services down with it", async () => { const m = made(); m.net.broken = true; await m.soon(T); m.net.broken = false; expect(await m.soon("heights/12/1/1")).toBe("net heights/12/1/1"); expect(await m.soon("map/12/9/9")).toBe(404); });
  it("gives up on an answer that never comes", async () => { const m = made(); m.net.wait = 1e9; const p = m.get(T); await vi.advanceTimersByTimeAsync(PATIENCE + 1); expect(await p).toBe(404); vi.useRealTimers(); expect(GIVE_UP).toBeGreaterThan(PATIENCE); });
});
