import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nodes, size } from "../ui/tree";
import { headingOpen, rowDetail, toggled } from "./fold";
import { date, dayDate, duration, monthSpan } from "./format";
import { Library } from "./library";
import { names, type Data } from "./model";
import { parse, write } from "./nav";

const data = { ...Object.fromEntries(names.map((n) => [n, []])), ...JSON.parse(readFileSync("public/sample/data.json", "utf8")) } as Data;
const lib = new Library(data, false, 30, 7); const named = (n: string) => [...lib.places.values()].find((p) => p.name === n)!;

describe("the tree", () => {
  it("counts a place once, in however many areas it is shown", () => {
    const farm = named("Hill Farm");
    expect(lib.children(named("Sunflower fields").id)).toContain(farm);
    expect(lib.below(named("Capital & Nearby").id).filter((p) => p === farm)).toHaveLength(1);
  });
  it("shows an area's place elsewhere too", () => expect(lib.children(named("Osterland").id).map((p) => p.name)).toEqual(["Three Passes Trail"]));
  it("keeps the inbox out of lists and counts", () => expect(lib.below(named("Norland").id).some((p) => p.state)).toBe(false));
  it("groups only a long list", () => {
    expect(lib.groups(lib.children(named("Lower Lakes").id))).toBeUndefined();
    const g = lib.groups(lib.children(named("Capital & Nearby").id))!;
    expect(g.length).toBeGreaterThan(3); expect(g.flatMap((x) => x.places)).toHaveLength(lib.children(named("Capital & Nearby").id).length);
  });
  it("filters down to what fits, with its headings", () => {
    const list = nodes(lib, lib.children(), { rating: 5 });
    expect(size(list)).toBe(1);
  });
});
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
describe("folding", () => {
  it("opens one heading on top of the level", () => { const f = toggled(new Map(), "a", false); expect([headingOpen("areas", f, "a"), headingOpen("areas", f, "b"), headingOpen("names", new Map(), "b")]).toEqual([true, false, true]); });
  it("opens one row fully", () => expect([rowDetail("names", new Map([["a", "open"]]), "a"), rowDetail("short", new Map(), "b"), rowDetail("all", new Map([["b", "shut"]]), "b")]).toEqual(["all", "short", "names"]));
});
it("writes dates and spans in words", () => {
  expect(["2015", "2015~", "2015-22", "2015-22~", "2015-07~", "2015-07-14", "2015-07-14/2015-07-26", "2024-01-13/2024-03-02"].map(date)).toEqual(["2015", "about 2015", "Summer 2015", "about Summer 2015", "about July 2015", "14 July 2015", "14 to 26 July 2015", "13 January to 2 March 2024"]);
  expect(dayDate("2024-01-13/2024-03-02", 3)).toMatch(/15 Jan/); expect(dayDate("2026", 1)).toBe("");
  expect([monthSpan([6, 7, 8]), monthSpan([1, 2, 12]), monthSpan([5, 9])]).toEqual(["Jun to Aug", "Dec to Feb", "May, Sep"]); expect(duration({ min: 1, unit: "d" })).toBe("1 day");
});
it("keeps the place in the address", () => { for (const h of ["#/", "#/area/a/place/b", "#/trips", "#/trip/t?map", "#/area/a?map", "#/conflict/place/x"]) expect(write(parse(h))).toBe(h); });
