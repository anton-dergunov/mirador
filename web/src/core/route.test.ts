// Adding up the stages of a variant, and writing it as GPX and KML. The lines are invented.
import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import type { Route } from "../model.gen";
import { boxOf, called, climbOf, drawn, gpx, lengthOf, measures, metres, namedOf, stages, write, type Files, type LightRoute } from "./route";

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
