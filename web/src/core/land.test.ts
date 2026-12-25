import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shapeOf, withoutCuts, type BorderFile } from "../map/borders/shape";
import type { Place } from "../model.gen";
import { names, type Data } from "../sync/types";
import { continents, continentOf } from "./continents";
import { landOf, viewOf } from "./land";
import { Library } from "./library";
import { mainPart } from "./mainland";

const file = JSON.parse(readFileSync("src/map/borders/countries.json", "utf8")) as BorderFile, { frames } = file;
const square = (x: number, y: number, d: number) => [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]];
const inside = ([x, y]: number[], ring: number[][]) => { let is = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [a, b] = ring[i], [c, d] = ring[j]; if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) is = !is; } return is; };
const holds = (code: string, at: number[]) => shapeOf(file, code)?.polygons.some((p) => inside(at, p[0]) && !p.slice(1).some((h) => inside(at, h))) ?? false;

describe("the main part of a country", () => {
  it("is the largest piece, those nearly as large, and what is near, step by step", () => {
    expect(mainPart([square(0, 0, 10), square(11, 0, 1), square(13, 0, 1), square(40, 0, 1)])).toEqual([0, 0, 14, 10]);
    expect(mainPart([square(0, 0, 10), square(40, 0, 7)])).toEqual([0, 0, 47, 10]);
  });
  it("goes across the date line", () => expect(mainPart([square(170, 0, 10), square(-180, 0, 5)])).toEqual([170, 0, 185, 10]));
  // Spots that have to be in the frame, and spots that must not be.
  const near: [string, number[][], number[][]][] = [["FR", [[2.35, 48.86], [9.1, 42.2]], [[-52.3, 4.9], [55.5, -21.1]]], ["US", [[-122.4, 37.8], [-80.2, 25.8], [-68, 47]], [[-149.9, 61.2], [-157.9, 21.3]]], ["NL", [[4.9, 52.4], [5.7, 50.85]], [[-68.3, 12.2]]],
    ["GB", [[-0.1, 51.5], [-1.2, 60.4], [-6, 54.6]], []], ["ES", [[2.6, 39.6], [-8.5, 42.9]], [[-16.3, 28.5]]], ["PT", [[-9.1, 38.7]], [[-16.9, 32.7], [-25.7, 37.7]]], ["NO", [[10.7, 59.9], [31, 70.3]], [[15.6, 78.2]]], ["MY", [[101.7, 3.1], [110.3, 1.6]], []], ["NZ", [[174.8, -36.8], [168.7, -45]], [[183.5, -44]]],
    ["JP", [[139.7, 35.7], [141.3, 43], [130.6, 31.6]], []], ["EC", [[-78.5, -0.2]], [[-90.3, -0.7]]], ["RU", [[37.6, 55.8], [131.9, 43.1], [190, 66]], [[20.5, 54.7]]], ["FJ", [[178.4, -18.1], [180.1, -16.8]], []], ["AU", [[151.2, -33.9], [147.3, -42.9]], [[158.9, -54.6]]], ["KZ", [[76.9, 43.2], [51.2, 43.7]], []], ["EH", [[-13.2, 27.1], [-15.9, 23.7]], []]];
  for (const [code, there, away] of near) it(code, () => { const [w, s, e, n] = frames[code], within = ([x, y]: number[]) => x >= w && x <= e && y >= s && y <= n; expect(there.filter((p) => !within(p))).toEqual([]); expect(away.filter(within)).toEqual([]); });
  it("is known for every country that the app knows", () => {
    const codes = Array.from({ length: 676 }, (_, i) => String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26))).filter((c) => continentOf(c) !== continents.at(-1));
    expect(codes.filter((c) => !frames[c])).toEqual([]);
  });
});
describe("disputed areas belong to nobody", () => {
  const spots: Record<string, number[]> = { Crimea: [34.2, 45.2], Kosovo: [20.9, 42.6], Taiwan: [121, 23.8], "Western Sahara": [-13, 25], "Northern Cyprus": [33.4, 35.3], "West Bank": [35.2, 32], Golan: [35.8, 33], Kashmir: [74.8, 34.1], Abkhazia: [41.3, 43], Donetsk: [38, 48] };
  for (const [name, at] of Object.entries(spots)) it(name, () => expect(Object.keys(file.topology.objects).filter((c) => holds(c, at))).toEqual([]));
  it("and what lies beside them still belongs to its country", () => { for (const [code, at] of [["UA", [33.4, 46.8]], ["RS", [20.5, 44.8]], ["CY", [32.6, 34.9]], ["IL", [34.8, 32.1]], ["BZ", [-88.5, 17.2]], ["KZ", [64, 46.5]], ["GE", [44.8, 41.7]]] as const) expect(holds(code, [...at]), code).toBe(true); });
  it("no line is drawn where a country meets one", () => {
    const near = (code: string, [x, y]: number[], d: number) => shapeOf(file, code)!.lines.some((l) => l.some((p) => Math.hypot(p[0] - x, p[1] - y) < d));
    expect(near("UA", [34.05, 46.12], 0.12)).toBe(false); expect(near("UA", [30.75, 46.45], 0.4)).toBe(true); expect(near("RS", [21.3, 43.1], 0.12)).toBe(false);
  });
});
it("draws no line along the date line", () => {
  expect(withoutCuts([[179, 1], [180, 2], [180, 3], [179, 4]])).toEqual([[[179, 1], [180, 2]], [[180, 3], [179, 4]]]);
  for (const c of ["RU", "FJ"]) for (const l of shapeOf(file, c)!.lines) for (let i = 1; i < l.length; i++) expect(Math.abs(l[i][0]) > 179.99 && Math.abs(l[i - 1][0]) > 179.99).toBe(false);
});

describe("what the map shows of an area", () => {
  const kind = (builtIn: "country" | "city" | "group") => ({ id: `c${builtIn}`, name: builtIn, group: "Areas", builtIn }), border = { polygons: [square(5, 60, 1)] };
  const make = (...places: Partial<Place>[]) => { const lib = new Library({ ...Object.fromEntries(names.map((n) => [n, []])), categories: [kind("country"), kind("city"), kind("group")], places: places.map((p) => ({ name: p.id!, ...p })) } as unknown as Data); return { lib, at: (id: string) => lib.places.get(id)!, view: (id: string, shown = lib.below(id)) => viewOf(lib, lib.places.get(id), shown, frames) }; };
  const land = { id: "land", countryCode: "NO", categoryIds: ["ccountry"] }, town = { id: "town", parentId: "land", categoryIds: ["ccity"] }, spot = (lon: number, lat: number) => [{ lon, lat }];
  it("its places, if any has a location", () => expect(make(land, town, { id: "a", parentId: "town", locations: spot(5, 60) }, { id: "b", parentId: "town" }).view("town")).toEqual({ places: [[5, 60]] }));
  it("without one, its border; the country's is its main part", () => { const m = make(land, { ...town, border, locations: spot(5.2, 60.2) }); expect(m.view("town")).toEqual({ box: [5, 60, 6, 61] }); expect(m.view("land")).toEqual({ box: frames.NO }); });
  it("then its own location", () => expect(make(land, { ...town, locations: spot(5.2, 60.2) }).view("town")).toEqual({ at: [5.2, 60.2] }));
  it("then what is above it", () => { expect(make(land, town).view("town")).toEqual({ box: frames.NO }); expect(make(land, town, { id: "c", parentId: "land", locations: spot(9, 61) }).view("town")).toEqual({ places: [[9, 61]] }); });
  it("also when a filter leaves no place", () => expect(make(land, { id: "c", parentId: "land", locations: spot(9, 61) }).view("land", [])).toEqual({ box: frames.NO }));
  it("nothing, where nothing is known", () => { expect(make({ id: "cruises", categoryIds: ["cgroup"] }).view("cruises")).toBeUndefined(); expect(viewOf(make().lib, undefined, [], frames)).toBeUndefined(); });
  it("highlights the nearest border", () => {
    const { lib, at } = make(land, { ...town, border }, { id: "group", parentId: "land", categoryIds: ["cgroup"] }, { id: "street", parentId: "town" }, { id: "cruises" });
    expect(landOf(lib, at("street"))).toEqual({ place: at("town") }); expect(landOf(lib, at("group"))).toEqual({ code: "NO" }); expect(landOf(lib, at("cruises"))).toBeUndefined(); expect(landOf(lib, undefined)).toBeUndefined();
  });
  it("highlights nothing for a town or a spot without a border, but the country for a group", () => {
    const { lib, at } = make(land, town, { id: "street", parentId: "town" }, { id: "dockyard", parentId: "land", locations: spot(5, 60) }, { id: "fields", parentId: "land" }, { id: "group", parentId: "land", categoryIds: ["cgroup"], locations: spot(5, 60) });
    for (const id of ["town", "street", "dockyard"]) expect(landOf(lib, at(id))).toBeUndefined(); for (const id of ["fields", "group"]) expect(landOf(lib, at(id))).toEqual({ code: "NO" });
  });
});
