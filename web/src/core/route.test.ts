// Adding up the stages of a variant, and writing it as GPX and KML. The lines are invented.
import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import type { Place, Route } from "../model.gen";
import { beside, besideLine, boxOf, called, climbOf, drawn, gpx, heightsOf, lengthOf, looked, measures, metres, namedOf, reach, seenFrom, spotAt, stages, walk, write, type Files, type LightRoute, type RoutePoint } from "./route";

const light = (lines: LightRoute["lines"], named: LightRoute["named"] = []): LightRoute => ({ format: 1, kind: "gpx", source: null, lines, named });
const one = light([{ name: "Up", km: 4, up: 210, segments: [[[5, 60, 10], [5.1, 60.1, 220]], [[5.11, 60.1], [5.2, 60.05]]] }], [{ name: 'Spring & "well" <cold>', at: [5.05, 60.05] }]), two = light([{ name: null, km: 6, up: null, segments: [[[5.2, 60.05], [5.3, 60]]] }, { name: "By the lake", km: 1, up: 5, segments: [[[5.2, 60.05], [5.25, 60.2]]] }]);
const files: Files = new Map([["a", one], ["b", two]]);
const route = (parts: Route["parts"], name: string | null = null) => ({ name, parts }), days = route([{ file: "a", name: "To the hut", distanceKm: 4, ascentM: 210 }, { file: "b", distanceKm: 6, ascentM: 90 }, { file: "b", line: 1, name: "By the lake", distanceKm: 1, ascentM: 5, detour: true }], "Two days");
const xml = (s: string) => new DOMParser({ onError: (level, m) => { throw new Error(`${level}: ${m}`); } }).parseFromString(s, "text/xml"), all = (d: ReturnType<typeof xml>, tag: string) => Array.from(d.getElementsByTagName(tag));

describe("a variant", () => {
  it("adds up its stages, and never a detour", () => { expect([stages(days).length, lengthOf(days), climbOf(days)]).toEqual([2, 10, 300]); });
  it("says no sum when a stage has none", () => { expect(climbOf(route([{ file: "a", ascentM: 5 }, { file: "b" }]))).toBeUndefined(); expect(lengthOf({ parts: [{ file: "a", detour: true, distanceKm: 3 }] })).toBeUndefined(); });
  it("rounds how much it climbs", () => { expect([metres(214), metres(1234), metres(10040)]).toEqual(["about 210 m up", "about 1,250 m up", "about 10,000 m up"]); expect(measures(4, 3)).toMatch(/· flat$/); expect(measures(null, null)).toBe(""); });
  it("has a name in any case", () => { expect([called(days), called(route(days.parts)), called(route([{ file: "a" }]))]).toEqual(["Two days", "2 stages", "One line"]); });
});
describe("its lines", () => {
  it("are those on this device", () => { expect(drawn(days, files).map((l) => [l.index, l.detour])).toEqual([[0, false], [1, false], [2, true]]); expect(drawn(days, new Map([["b", two]])).map((l) => l.index)).toEqual([1, 2]); });
  it("have a box around them", () => { expect(boxOf(drawn(days, files))).toEqual([5, 60, 5.3, 60.2]); expect(boxOf([])).toBeUndefined(); });
  it("name each point once", () => expect(namedOf([{ file: "a" }, { file: "a" }], files)).toHaveLength(1));
});
describe("along the line", () => {
  // Due north on the equator's scale: a tenth of a degree is 11.12 km. The second line has a pause of 5 km that doesn't count.
  const north = (from: number, to: number, a: number, b: number): RoutePoint[] => Array.from({ length: 11 }, (_, i) => [0, from + ((to - from) * i) / 10, a + ((b - a) * i) / 10]);
  const up = { km: 11.12, segments: [north(0, 0.1, 100, 600)] }, down = { km: 22.24, segments: [north(0.1, 0.2, 600, 200), north(0.245, 0.345, 300, 300)] }, w = walk([up, down]);
  it("goes on from one stage to the next, and not over a pause", () => { expect(w.km).toBeCloseTo(33.36); expect(w.starts).toEqual([0, 11.12]); expect(w.pieces.map((s) => [s[0].km, s.at(-1)!.km].map((x) => +x.toFixed(1)))).toEqual([[0, 11.1], [11.1, 22.2], [22.2, 33.4]]); });
  it("is as long as the file says, though the light line is shorter", () => expect(walk([{ ...up, km: 12 }]).pieces[0].at(-1)!.km).toBeCloseTo(12));
  it("has a lowest and a highest point, or none", () => { expect(heightsOf(w)).toEqual({ low: 100, high: 600 }); expect(heightsOf(walk([up, { km: 1, segments: [[[0, 0.1], [0, 0.11]]] }]))).toBeUndefined(); expect(heightsOf(walk([]))).toBeUndefined(); });
  it("has a spot for every distance", () => {
    expect(spotAt(w, 5.56)).toMatchObject({ height: expect.closeTo(350, 0), at: [0, expect.closeTo(0.05, 4)] }); expect(spotAt(w, 27.8)!.at[1]).toBeCloseTo(0.295, 3);
    expect(spotAt(w, -3)!.at).toEqual([0, 0]); expect(spotAt(w, 99)!.at[1]).toBeCloseTo(0.345); expect(spotAt(walk([]), 1)).toBeUndefined();
  });
  const at = (name: string, x: number, y: number) => ({ place: { id: name, name } as Place, at: [x, y] as [number, number] });
  it("passes my places in their order, with how far off they are", () => {
    const near = beside(w, [at("late", 0.01, 0.3), at("early", -0.005, 0.03), at("too far", 0.05, 0.03), at("beyond the end", 0, 0.36), at("on it", 0, 0.15)], 2);
    expect(near.map((x) => x.place.name)).toEqual(["early", "on it", "late", "beyond the end"]); expect(near[0].km).toBeCloseTo(3.3, 1); expect(near[0].off).toBeCloseTo(0.56, 2); expect(near[2].km).toBeCloseTo(22.24 + 6.1, 1);
    expect(near.map(besideLine)).toEqual(["at 3.3 km · 560 m off", "at 17 km · on the route", "at 28 km · 1.1 km off", "at 33 km · 1.7 km off"]); expect(besideLine({ km: 0, off: 0.3 })).toBe("at the start · 300 m off");
  });
  it("counts the first time when it comes back the same way", () => { const there = north(0, 0.1, 0, 0), back = walk([{ km: 22.24, segments: [[...there, ...there.toReversed().slice(1)]] }]); expect(beside(back, [at("mill", 0.003, 0.02)], 1)[0].km).toBeCloseTo(2.2, 1); });
  it("says near for more on a long route, and on wheels", () => expect([reach(4.7, false), reach(20, false), reach(170, false), reach(300, true)]).toEqual([0.5, 1, 2, 5]));
  it("leaves the detours out, unless one was chosen", () => { const all = drawn(days, files); expect(looked(all).map((l) => l.index)).toEqual([0, 1]); expect(looked(all, 2).map((l) => l.index)).toEqual([2]); });
  it("is seen from afar when it is long", () => { const long = seenFrom([5, 45, 7, 46]), short = seenFrom([5, 45, 5.05, 45.02]); expect(long).toBeCloseTo(4.4, 1); expect(short - long).toBeCloseTo(Math.log2(2 / 0.05), 1); expect(seenFrom([5, 45, 5, 45])).toBeGreaterThan(20); });
});
describe("written for other apps", () => {
  it("is a track for each stage in GPX, in order, with pauses and heights kept", () => {
    const out = write("gpx", "Tarn Way", days, files)!, d = xml(out.body); expect([out.name, out.type]).toEqual(["Tarn Way, Two days.gpx", "application/gpx+xml"]);
    expect(all(d, "trk").map((t) => t.getElementsByTagName("name")[0].textContent)).toEqual(["1 To the hut", "2 Stage", "By the lake"]); expect(all(d, "trkseg")).toHaveLength(4); expect(all(d, "rte")).toHaveLength(0);
    expect(all(d, "trkpt").slice(0, 3).map((p) => [p.getAttribute("lon"), p.getAttribute("lat"), p.getElementsByTagName("ele")[0]?.textContent])).toEqual([["5", "60", "10"], ["5.1", "60.1", "220"], ["5.11", "60.1", undefined]]);
    expect(all(d, "wpt")[0].getElementsByTagName("name")[0].textContent).toBe('Spring & "well" <cold>');
  });
  it("is a line for each stage in KML", () => { const d = xml(write("kml", "Tarn Way", days, files)!.body); expect(all(d, "LineString")).toHaveLength(4); expect(all(d, "MultiGeometry")).toHaveLength(1); expect(all(d, "coordinates")[1].textContent).toBe("5,60,10 5.1,60.1,220"); });
  it("can be one stage or one detour", () => { expect(write("gpx", "Tarn Way", days, files, 1)!.name).toBe("Tarn Way, 2 Stage.gpx"); const lake = write("kml", "Tarn Way", days, files, 2)!; expect(lake.name).toBe("Tarn Way, By the lake.kml"); expect(all(xml(lake.body), "Placemark")).toHaveLength(1); });
  it("has a file name that every system takes", () => { expect(write("gpx", 'A/B: "C"?', route([{ file: "a" }]), files)!.name).toBe("A B C.gpx"); expect(write("gpx", "Loop", route([{ file: "a" }], "Loop"), files)!.name).toBe("Loop.gpx"); });
  it("waits until every line is there", () => { expect(write("gpx", "Tarn Way", days, new Map([["a", one]]))).toBeUndefined(); expect(write("gpx", "Tarn Way", days, new Map([["a", one]]), 0)).toBeDefined(); });
  it("leaves out what XML can't hold", () => expect(() => xml(gpx({ name: "a\u0000b\u000b", lines: [], named: [] }))).not.toThrow());
});
