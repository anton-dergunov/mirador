import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { inTurn, nodes, size } from "../ui/tree";
import { allOpen, allShut, isOpen, toggled } from "./fold";
import { date, dayDate, duration, monthSpan } from "./format";
import { Library } from "./library";
import { names, type Data } from "./model";
import { parse, tabOf, write } from "./nav";
import { shareAt, track } from "./split";

const data = { ...Object.fromEntries(names.map((n) => [n, []])), ...JSON.parse(readFileSync("public/sample/data.json", "utf8")) } as Data;
const lib = new Library(data, false, 30, 7); const named = (n: string) => [...lib.places.values()].find((p) => p.name === n)!;

describe("the border between text and map", () => {
  it("follows the finger", () => { expect(shareAt("wide", 700, 1400)).toBe(0.5); expect(shareAt("narrow", 422, 844)).toBe(0.5); });
  it("leaves both sides their room", () => { expect(shareAt("wide", 5, 1000)).toBe(0.3); expect(shareAt("wide", 990, 1000)).toBe(0.8); expect(shareAt("narrow", 0, 800)).toBe(0.15); expect(shareAt("narrow", 800, 800)).toBe(0.65); });
  it("stays where it starts on a screen without room for both", () => expect(shareAt("wide", 300, 450)).toBe(0.44));
  it("ignores a remembered size that makes no sense", () => { for (const x of [undefined, 0, 1.2, NaN, "half" as unknown as number]) expect(track("wide", x)).toBeUndefined(); expect(track("wide", 0.5)).toContain("50%"); });
});

describe("the tree", () => {
  it("counts a place once, in however many areas it is shown", () => {
    const farm = named("Hill Farm");
    expect(lib.children(named("Sunflower fields").id)).toContain(farm);
    expect(lib.below(named("Capital & Nearby").id).filter((p) => p === farm)).toHaveLength(1);
  });
  it("shows an area's place elsewhere too", () => expect(lib.children(named("Osterland").id).map((p) => p.name)).toEqual(["Three Passes Trail"]));
  it("keeps proposals and rejected places out of lists, counts and search", () => {
    const id = named("Old Mill").id, less = new Library({ ...data, places: data.places.map((p) => (p.id === id ? { ...p, state: "rejected" as const } : p)) });
    expect(less.below(named("Norland").id).some((p) => p.id === id)).toBe(false); expect(less.search("Old Mill")).toHaveLength(0);
  });
  it("groups only a long list", () => {
    expect(lib.groups(lib.children(named("Lower Lakes").id))).toBeUndefined();
    const g = lib.groups(lib.children(named("Capital & Nearby").id))!;
    expect(g.length).toBeGreaterThan(3); expect(g.flatMap((x) => x.places)).toHaveLength(lib.children(named("Capital & Nearby").id).length);
  });
  it("filters down to what fits, with its headings", () => {
    const list = nodes(lib, lib.children(), { rating: 5 });
    expect(size(list)).toBe(1);
  });
  it("narrows a type of place to one of its categories", () => {
    const of = (groups: string[], categories: string[] = []) => inTurn(nodes(lib, lib.children(), { groups, categories })).length, museums = [...lib.categories.values()].find((c) => c.name.startsWith("Museums"))!;
    expect(of(["Sights"], [museums.id])).toBeGreaterThan(0); expect(of(["Sights"], [museums.id])).toBeLessThan(of(["Sights"]));
    expect(of(["Food & drink", "Sights"], [museums.id])).toBe(of(["Food & drink"]) + of(["Sights"], [museums.id]));
  });
  it("puts areas before places, and steps through every place once", () => {
    const list = nodes(lib, lib.children(named("Norland").id), {}), firstPlace = list.findIndex((n) => n.kind !== "area" || !lib.isArea(n.place)), turn = inTurn(list);
    expect(firstPlace === -1 || list.slice(firstPlace).every((n) => n.kind !== "area" || !lib.isArea(n.place))).toBe(true); expect(new Set(turn).size).toBe(turn.length); expect(turn).toContain(named("Harbour Castle"));
  });
  it("never lends an area a picture of something in it", () => expect(lib.cover(named("Capital & Nearby"))).toBeUndefined());
});
it("sorts trips into planned, ideas, and past years", () => {
  const trips = [["a", "2024-06-09"], ["b", undefined], ["c", "2027-05"], ["d", "2024-08"], ["e", "2027"], ["f", "2019~"]].map(([id, date]) => ({ id: id!, name: id!, date }));
  expect(new Library({ ...data, trips }).tripGroups("2026-12-23").map((g) => `${g.name}: ${g.trips.map((t) => t.id).join("")}`)).toEqual(["Planned: ec", "Ideas: b", "2024: da", "2019: f"]);
});
it("shows a trip on every area it goes to", () => { for (const n of ["Lower Lakes", "Norland", "Old Mill"]) expect(lib.tripsOf(named(n))).toHaveLength(1); expect(lib.tripsOf(named("Osterland"))).toHaveLength(0); });
describe("worked out, not stored", () => {
  it("inherits the season from every area it is in", () => expect(lib.season(named("Hill Farm"))).toMatchObject({ months: [6, 7, 8], from: { name: "Lavender fields" } }));
  it("is visited when there is a visit, dated or not", () => { expect(lib.visitsOf(named("Harbour Castle"))).toHaveLength(2); expect(lib.visited(named("The Tin Museum"))).toBe(false); });
  it("counts a tick in a trip as a visit of that trip", () => {
    const item = data.tripItems.find((i) => i.placeId === named("Old Mill").id)!;
    const after = new Library({ ...data, visits: [...data.visits, { id: "v", placeId: item.placeId!, tripId: item.tripId }] });
    expect(lib.ticked(item)).toBe(false); expect(after.ticked(item)).toBe(true); expect(after.visited(named("Old Mill"))).toBe(true);
  });
  it("invents ratings only when asked, and never changes a real one", () => {
    const filled = new Library(data, true);
    expect([...lib.places.values()].filter((p) => lib.rating(p))).toHaveLength(1);
    expect([...filled.places.values()].filter((p) => filled.rating(p)).length).toBeGreaterThan(15); expect(filled.rating(named("Harbour Castle"))).toBe(5);
  });
  it("finds words in any order, without regard to accents", () => expect(lib.search("havnen slottet")[0].name).toBe("Harbour Castle"));
  it("tells a trip's state from its dates", () => {
    const s = (d?: string) => lib.tripState({ id: "", name: "", date: d }, "2026-12-23");
    expect([s(), s("2026"), s("2026-12-20/2026-12-26"), s("2024-06-09"), s("2026-12")]).toEqual(["idea", "planned", "now", "done", "now"]);
  });
});
it("folds single headings on top of all open or all shut", () => {
  const one = toggled(allShut, "a"); expect([isOpen(one, "a"), isOpen(one, "b"), isOpen(toggled(one, "a"), "a"), isOpen(toggled(allOpen, "a"), "a")]).toEqual([true, false, false, false]);
});
it("writes dates and spans in words", () => {
  expect(["2015", "2015~", "2015-22", "2015-22~", "2015-07~", "2015-07-14", "2015-07-14/2015-07-26", "2024-01-13/2024-03-02"].map(date)).toEqual(["2015", "about 2015", "Summer 2015", "about Summer 2015", "about July 2015", "14 July 2015", "14 to 26 July 2015", "13 January to 2 March 2024"]);
  expect(dayDate("2024-01-13/2024-03-02", 3)).toMatch(/15 Jan/); expect(dayDate("2026", 1)).toBe("");
  expect([monthSpan([6, 7, 8]), monthSpan([1, 2, 12]), monthSpan([5, 9])]).toEqual(["Jun to Aug", "Dec to Feb", "May, Sep"]); expect(duration({ min: 1, unit: "d" })).toBe("1 day");
});
it("keeps the place in the address", () => { for (const h of ["#/", "#/area/a/place/b", "#/trips", "#/trip/t/place/b", "#/conflict/place/x"]) expect(write(parse(h))).toBe(h); expect(["#/area/a", "#/trip/t/place/b"].map((h) => tabOf(parse(h)))).toEqual(["places", "trips"]); });
