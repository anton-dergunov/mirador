import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { date, dayDate, duration, monthSpan, parseDate } from "./format";
import { isOpen, allShut, toggled } from "./fold";
import { Library, type Filter } from "./library";
import { shareAt, track } from "./split";
import { inNumbers, inTurn, nodes, size, type Node } from "../ui/tree";
import { names, type Data } from "../sync/types";
import { parse, tabOf, write } from "./nav";
import { parseSpot } from "./spot";

const data = { ...Object.fromEntries(names.map((n) => [n, []])), ...JSON.parse(readFileSync("test/sample.json", "utf8")) } as Data;
const lib = new Library(data, 30, 7); const named = (n: string) => [...lib.places.values()].find((p) => p.name === n)!;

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
  it("lists proposals by area", () => {
    const id = named("Old Mill").id, more = new Library({ ...data, places: data.places.map((p) => (p.id === id ? { ...p, state: "proposed" as const } : p)) }), names = (area?: string) => more.proposed(area ? [...more.places.values()].find((p) => p.name === area) : undefined).map((p) => p.name);
    expect(names()).toEqual(["Old Mill"]); expect(names("Norland")).toEqual(["Old Mill"]); expect(names("Osterland")).toEqual([]); expect(more.search("Old Mill")).toHaveLength(0);
  });
  it("shows proposals where they would stand, and counts them apart", () => {
    const id = named("Old Mill").id, more = new Library({ ...data, places: data.places.map((p) => (p.id === id ? { ...p, state: "proposed" as const } : p)) }, 30, 7), lakes = named("Lower Lakes").id, both = more.withProposals(), before = lib.below(lakes).length;
    expect(more.below(lakes)).toHaveLength(before - 1); expect(both.below(lakes)).toHaveLength(before); expect([more.counts(lakes), both.counts(lakes)]).toEqual([{ count: before - 1, proposed: 0 }, { count: before - 1, proposed: 1 }]);
    expect(both.search("Old Mill")[0].place.id).toBe(id); expect(both.own).toBe(more); expect(more.withProposals()).toBe(both); expect(both.withProposals()).toBe(both);
    const only = nodes(both, undefined, { proposals: "only" }); expect(inTurn(only).map((p) => p.id)).toEqual([id]); expect(only).toHaveLength(1); expect(inNumbers(only[0] as { count: number; proposed: number })).toBe("1 proposed");
    expect(inNumbers(nodes(both, undefined, { proposals: "with" }).find((n) => n.kind === "area" && n.place.name === "Norland") as { count: number; proposed: number })).toMatch(/^\d+ · 1 proposed$/);
  });
  it("shows a proposed area with nothing in it, and never a rejected place", () => {
    const more = new Library({ ...data, places: [...data.places, { id: "town", name: "New Town", parentId: named("Norland").id, state: "proposed" as const, categoryIds: named("Norland").categoryIds }, { id: "gone", name: "Gone", parentId: named("Norland").id, state: "rejected" as const }] }, 30, 7).withProposals();
    const [norland] = nodes(more, undefined, { proposals: "only" }); expect(norland.kind === "area" && norland.kids.map((k) => k.kind !== "group" && k.place.name)).toEqual(["New Town"]); expect(more.search("Gone")).toHaveLength(0);
  });
  it("counts a place that holds others along with them", () => {
    const mill = named("Old Mill"), more = new Library({ ...data, places: [...data.places, { id: "wheel", name: "The Wheel", parentId: mill.id }] }, 30, 7), of = (filter: Filter) => nodes(more, named("Lower Lakes").id, filter);
    expect(size(of({ visited: "no" }))).toBe(more.below(named("Lower Lakes").id).filter((p) => !more.visited(p)).length); expect(size(of({}))).toBe(more.below(named("Lower Lakes").id).length);
  });
  it("groups only a long list", () => {
    expect(lib.groups(lib.children(named("Lower Lakes").id))).toBeUndefined();
    const g = lib.groups(lib.children(named("Capital & Nearby").id))!;
    expect(g.length).toBeGreaterThan(3); expect(g.flatMap((x) => x.places)).toHaveLength(lib.children(named("Capital & Nearby").id).length);
  });
  it("never lends an area a picture of something in it", () => expect(lib.cover(named("Capital & Nearby"))).toBeUndefined());
});
it("sorts trips into planned, ideas, and past years", () => {
  const trips = [["a", "2024-06-09"], ["b", undefined], ["c", "2027-05"], ["d", "2024-08"], ["e", "2027"], ["f", "2019~"]].map(([id, date]) => ({ id: id!, name: id!, date }));
  expect(new Library({ ...data, trips }).tripGroups("2026-12-23").map((g) => `${g.name}: ${g.trips.map((t) => t.id).join("")}`)).toEqual(["Planned: ec", "Ideas: b", "2024: da", "2019: f"]);
});
it("shows a trip on every area it goes to", () => { for (const n of ["Lower Lakes", "Norland", "Old Mill"]) expect(lib.tripsOf(named(n))).toHaveLength(2); expect(lib.tripsOf(named("Osterland"))).toHaveLength(1); expect(lib.tripsOf(named("Harbour Castle"))).toHaveLength(0); });
describe("worked out, not stored", () => {
  it("inherits the season from every area it is in", () => expect(lib.season(named("Hill Farm"))).toMatchObject({ months: [6, 7, 8], from: { name: "Lavender fields" } }));
  it("is visited when there is a visit, dated or not", () => { expect(lib.visitsOf(named("Harbour Castle"))).toHaveLength(2); expect(lib.visited(named("The Tin Museum"))).toBe(false); });
  it("counts a tick in a trip as a visit of that trip", () => {
    const item = data.tripItems.find((i) => i.placeId === named("Old Mill").id)!;
    const after = new Library({ ...data, visits: [...data.visits, { id: "v", placeId: item.placeId!, tripId: item.tripId }] });
    expect(lib.ticked(item)).toBe(false); expect(after.ticked(item)).toBe(true); expect(after.visited(named("Old Mill"))).toBe(true);
  });
  it("tells a trip's state from its dates", () => {
    const s = (d?: string) => lib.tripState({ id: "", name: "", date: d }, "2026-12-23");
    expect([s(), s("2026"), s("2026-12-20/2026-12-26"), s("2024-06-09"), s("2026-12")]).toEqual(["idea", "planned", "now", "done", "now"]);
  });
});
it("writes dates and spans in words", () => {
  expect(["2015", "2015~", "2015-22", "2015-22~", "2015-07~", "2015-07-14", "2015-07-14/2015-07-26", "2024-01-13/2024-03-02"].map(date)).toEqual(["2015", "about 2015", "Summer 2015", "about Summer 2015", "about July 2015", "14 July 2015", "14 to 26 July 2015", "13 January to 2 March 2024"]);
  expect(dayDate("2024-01-13/2024-03-02", 3)).toMatch(/15 Jan/); expect(dayDate("2026", 1)).toBe("");
  expect([monthSpan([6, 7, 8]), monthSpan([1, 2, 12]), monthSpan([5, 9])]).toEqual(["Jun to Aug", "Dec to Feb", "May, Sep"]); expect(duration({ min: 1, unit: "d" })).toBe("1 day"); expect([{ min: 0.5 }, { min: 0.33, max: 0.67 }, { min: 0.5, max: 1 }, { min: 0.75, max: 1.5 }, { min: 1, max: 2 }, { min: 1 }].map((d) => duration({ ...d, unit: "h" }))).toEqual(["30 minutes", "20 to 40 minutes", "30 minutes to 1 hour", "45 minutes to 1.5 hours", "1 to 2 hours", "1 hour"]);
});
it("keeps the place in the address", () => { for (const h of ["#/", "#/area/a/place/b", "#/trips", "#/trip/t/place/b", "#/question/q", "#/rejected", "#/add/area/a", "#/add/area/a/at/60.1,-5.2", "#/add/area/a/card", "#/settings", "#/programmes", "#/programmes/area/a", "#/trips/trip/t"]) expect(write(parse(h))).toBe(h); expect(["#/area/a", "#/trip/t/place/b"].map((h) => tabOf(parse(h)))).toEqual(["places", "trips"]); });

describe("search", () => {
  const found = (text: string) => lib.search(text).map((h) => h.place.name);
  it("finds words in any order, without regard to accents", () => expect(found("havnen slottet")[0]).toBe("Harbour Castle"));
  it("works in every script, also in the middle of a word", () => { for (const [text, name] of [["sorkyst", "Sørkyst"], ["straedet", "Strædet Cinema"], ["моря", "Кафе у моря"], ["の庭", "灯台の庭"], ["CASTLE", "Harbour Castle"]]) expect(found(text)[0]).toBe(name); });
  it("puts names first, and says where else something was found", () => {
    expect(lib.search("harbour")[0]).toEqual({ place: named("Harbour Castle") });
    expect(lib.search("tapestry")).toEqual([{ place: named("Harbour Castle"), where: "Link", text: "The story of the tapestry" }]);
    expect(lib.search("07:40")[0]).toMatchObject({ place: { name: "Lower Lakes" }, where: "Text" }); expect(lib.search("in bloom")[0].where).toBe("Visit"); expect(lib.search("tue to sun")[0].where).toBe("Details");
  });
  it("narrows by the area's name, which alone finds only the area", () => { expect(found("cafe norland").length).toBeGreaterThan(10); expect(found("castle osterland")).toEqual([]); expect(found("norland")).toEqual(["Norland"]); });
  it("sees an edit", () => { const p = { ...named("Old Mill"), note: "Bring a torch." }; expect(lib.search("torch")).toHaveLength(0); expect(new Library({ ...data, places: data.places.map((x) => (x.id === p.id ? p : x)) }).search("torch")[0].where).toBe("My note"); });
  it("finds trips by their name and by what is in them", () => { expect(lib.searchTrips("lakes")).toHaveLength(1); expect(lib.searchTrips("steamer noon")).toHaveLength(1); expect(lib.searchTrips("nothing like it")).toHaveLength(0); });
});
describe("lists", () => {
  const capital = named("Capital & Nearby").id, lakes = named("Lower Lakes").id, names = (f: Filter, area?: string) => inTurn(nodes(lib, area, f)).map((p) => p.name);
  it("keeps what fits a filter, wherever it is", () => { expect(names({ rating: 5 })).toEqual(["Harbour Castle"]); expect(names({ rating: 4 })).toEqual(["Harbour Castle", "灯台の庭"]); expect(names({ visited: "yes" })).toEqual(["Harbour Castle", "灯台の庭"]); });
  it("takes the season from the area", () => { expect(names({ season: true })).toEqual(["Hill Farm", "灯台の庭"]); expect(new Library(data, 30, 1).matches(named("Hill Farm"), { season: true })).toBe(false); });
  it("narrows a broad type to its categories, and leaves other types alone", () => {
    const f: Filter = { groups: ["Nature", "Sights"], categories: ["cgardens0000000"] }, list = names(f); expect(list).toContain("灯台の庭"); expect(list).toContain("The Tin Museum"); expect(list).not.toContain("Old Mill");
  });
  it("puts links about a category above its places, and nowhere twice", () => {
    const group = nodes(lib, capital, {}).find((n) => n.kind === "group" && n.category?.name === "Cafes") as Extract<Node, { kind: "group" }>;
    expect(group.links.map((l) => l.title)).toEqual(["Ten cafes by the water"]); expect(lib.linksLeft(capital)).toEqual([]);
    expect(new Library(data, 0).linksLeft(capital)).toHaveLength(1);
  });
  it("groups by the number in the settings", () => {
    const with_ = (value: number) => new Library({ ...data, settings: [{ id: "groupabove00000", key: "groupAbove", value }] }).groups(lib.children(lakes));
    expect(new Library(data).groupAbove).toBe(30); expect(with_(2)).toBeDefined(); expect(with_(10)).toBeUndefined(); expect(with_(0)).toBeUndefined();
  });
  it("groups one area as chosen for it, whatever the number says", () => {
    const own = lib.children(lakes), places = lib.children(capital), is = (n: number, grouped: Record<string, boolean>) => new Library(data, n, 6, grouped);
    expect(is(30, { [lakes]: true }).groups(own, lakes)).toBeDefined(); expect(is(30, { [lakes]: true }).groups(own, capital)).toBeUndefined(); expect(is(2, { [lakes]: false }).groups(own, lakes)).toBeUndefined(); expect(is(0, { [capital]: true }).groups(places, capital)).toBeDefined();
    // A link about a category stands above its group, or with the area's own links when there is no such group.
    expect(is(30, { [capital]: false }).linksLeft(capital)).toHaveLength(1); expect(is(0, { [capital]: true }).linksLeft(capital)).toEqual([]);
    const flat = nodes(is(30, { [capital]: false }), capital, {}); expect(flat.some((n) => n.kind === "group")).toBe(false);
  });
  it("goes through programmes, everywhere or in one area", () => {
    expect(lib.programmes().map((g) => [g.area?.name, g.places.map((x) => x.place.name)])).toEqual([["Capital & Nearby", ["Quay Theatre"]], ["Sørkyst", ["Strædet Cinema"]]]);
    expect(lib.programmes(named("Sørkyst"))).toHaveLength(1); expect(lib.programmes(named("Lower Lakes"))).toHaveLength(0);
  });
});
it("folds single headings on top of a list that is open or shut", () => { const f = toggled(allShut, "a"); expect([isOpen(f, "a"), isOpen(f, "b"), isOpen(toggled(f, "a"), "a")]).toEqual([true, false, false]); });
it("leaves room on both sides of the border", () => { expect(shareAt("wide", 10, 1000)).toBe(0.3); expect(shareAt("wide", 990, 1000)).toBe(0.8); expect(shareAt("narrow", 400, 800)).toBe(0.5); expect(track("wide", undefined)).toBeUndefined(); });

describe("what is typed", () => {
  const today = new Date(2026, 11, 24);
  it.each([
    ["2015", "2015"], ["about 2015", "2015~"], ["2015~", "2015~"], ["Summer 2015", "2015-22"], ["about summer 2015", "2015-22~"], ["winter 2015", "2015-24"], ["July 2015", "2015-07"], ["7/2015", "2015-07"], ["Sept 2015", "2015-09"],
    ["14 July 2015", "2015-07-14"], ["July 14th, 2015", "2015-07-14"], ["14.7.2015", "2015-07-14"], ["14/07/2015", "2015-07-14"], ["2015-07-14", "2015-07-14"], ["14 to 26 July 2015", "2015-07-14/2015-07-26"], ["14-26 July 2015", "2015-07-14/2015-07-26"],
    ["14 July to 3 August 2015", "2015-07-14/2015-08-03"], ["28 Dec to 3 Jan 2026", "2025-12-28/2026-01-03"], ["July to August 2015", "2015-07/2015-08"], ["2015-2016", "2015/2016"], ["2015-07-14/2015-07-26", "2015-07-14/2015-07-26"],
    ["today", "2026-12-24"], ["yesterday", "2026-12-23"], ["3 May", "2026-05-03"], ["28 December", "2025-12-28"], ["last week", undefined], ["30 February 2015", undefined], ["2015-13", undefined], ["26 to 14 July 2015", undefined], ["14", undefined], ["", undefined],
  ])("understands the date %s", (text, stored) => expect(parseDate(text, today)).toBe(stored));
  it("reads back every date it writes", () => { for (const d of ["2015", "2015~", "2015-22", "2015-22~", "2015-07~", "2015-07-14", "2015-07-14/2015-07-26", "2024-01-13/2024-03-02", "2024-12-13/2025-03-02", "2015-07-14~/2015-07-26~", "2015-07/2015-08"]) expect(parseDate(date(d))).toBe(d); });
  it.each([
    ["60.1, 5.2", 60.1, 5.2], ["60.1 -5.2", 60.1, -5.2], ["60°06'00\"N 5°12'00\"W", 60.1, -5.2], ["60.1° N, 5.2° E", 60.1, 5.2], ["geo:60.1,5.2?z=12", 60.1, 5.2], ["https://www.openstreetmap.org/?mlat=60.1&mlon=5.2#map=12/1/2", 60.1, 5.2], ["https://www.openstreetmap.org/#map=12/60.1/5.2", 60.1, 5.2],
    ["https://www.google.com/maps/search/?api=1&query=60.1%2C5.2", 60.1, 5.2], ["https://maps.apple.com/?ll=60.1,5.2&q=Mill", 60.1, 5.2], ["https://www.google.com/maps/@60.1,5.2,15z", 60.1, 5.2],
  ])("finds the spot in %s", (text, lat, lon) => expect(parseSpot(text)).toEqual({ lat, lon }));
  it("takes the place of a Google link, not the middle of the screen, and its name", () => expect(parseSpot("https://www.google.com/maps/place/Harbour+Castle/@1.5,2.5,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d60.1!4d5.2!16s")).toEqual({ lat: 60.1, lon: 5.2, name: "Harbour Castle" }));
  it("doesn't take anything else for a spot", () => { for (const t of ["Harbour Castle", "91, 5", "https://example.org/a", "12", ""]) expect(parseSpot(t)).toBeUndefined(); });
});

describe("near", () => {
  const castle = named("Harbour Castle"), at = lib.at(castle)!;
  it("puts the nearest first, leaves out areas and proposals, and keeps to the filter", () => {
    const all = lib.nearTo(at, { exclude: castle.id });
    expect(all.length).toBeGreaterThan(2);
    expect(all.map((x) => x.km)).toEqual([...all.map((x) => x.km)].sort((a, b) => a - b));
    expect(all.some((x) => x.place === castle || lib.isArea(x.place) || x.place.state)).toBe(false);
    const filter: Filter = { visited: "yes" };
    expect(lib.nearTo(at, { filter }).every((x) => lib.visited(x.place))).toBe(true);
    expect(lib.nearTo(at, { count: 2 })).toHaveLength(2);
  });
  it("still gives a place's neighbours within 60 km", () => expect(lib.near(castle).every((x) => x.km < 60 && x.place !== castle)).toBe(true));
  it("has its own address, from me or from a place", () => {
    expect(parse("#/near")).toEqual({ view: "near" });
    expect(write({ view: "near", place: castle.id })).toBe(`#/near/place/${castle.id}`);
    expect(parse(`#/near/place/${castle.id}`)).toEqual({ view: "near", place: castle.id });
  });
});
