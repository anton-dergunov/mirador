import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Library } from "./library";
import { dayOf, nightsOf, nightsPlanned, sectionsOf, stopsOf, tickDate, timesIn, tripDate } from "./trip";
import type { Trip, TripItem } from "../model.gen";
import { names, type Data } from "../sync/types";

const data = { ...Object.fromEntries(names.map((n) => [n, []])), ...JSON.parse(readFileSync("test/sample.json", "utf8")) } as Data;
const lib = new Library(data, 30, 7), named = (n: string) => [...lib.places.values()].find((p) => p.name === n)!, journey = lib.trips.find((t) => t.name === "Coast and mountains")!;
/** A trip of its own: each line is a stop, or inside the one before it. */
function made(trip: Partial<Trip>, lines: (Partial<TripItem> & { in?: string })[]) {
  const t = { id: "t", name: "T", ...trip }, items = lines.map(({ in: parentId, ...x }, n) => ({ id: `s${n}`, tripId: "t", kind: "stop" as const, position: n + 1, parentId, ...x })), l = new Library({ ...data, trips: [t], tripItems: items });
  return { t, l, stops: () => stopsOf(l, t), when: () => stopsOf(l, t).map((s) => [s.from, s.to].filter(Boolean).join("/")) };
}
const [coast, lakes, east] = ["Sørkyst", "Lower Lakes", "Osterland"].map((n) => named(n).id);

describe("the dates of stops", () => {
  it("follow from the nights before them", () => {
    expect(stopsOf(lib, journey).map((s) => [s.n, s.name, s.from, s.to, s.day])).toEqual([[1, "Sørkyst", "2024-06-03", "2024-06-06", 1], [2, "Lower Lakes", "2024-06-06", "2024-06-08", 4], [3, "Osterland", "2024-06-08", "2024-06-12", 6]]);
    expect(made({ date: "2024-06-03" }, [{ text: "A", nights: 5 }, { text: "B", nights: 2 }]).when()).toEqual(["2024-06-03/2024-06-08", "2024-06-08/2024-06-10"]);
  });
  it("start anew at a date of their own, which also says how long the one before was", () => {
    const x = made({ date: "2024-06-03" }, [{ text: "A" }, { text: "B", nights: 2, date: "2024-06-10" }, { text: "C", nights: 1 }]);
    expect(x.when()).toEqual(["2024-06-03/2024-06-10", "2024-06-10/2024-06-12", "2024-06-12/2024-06-13"]); expect(x.stops()[0].nights).toBe(7); expect(x.stops()[1].day).toBe(8);
  });
  it("are not made up", () => {
    expect(made({ date: "2024-06-03" }, [{ text: "A" }, { text: "B", nights: 2 }]).when()).toEqual(["2024-06-03", ""]);
    const rough = made({ date: "2015" }, [{ text: "A", nights: 3 }, { text: "B", nights: 2 }, { text: "C", date: "2015-07" }]); expect(rough.when()).toEqual(["", "", "2015-07"]); expect(rough.stops()[1].day).toBe(4); expect(tripDate(rough.l, rough.t)).toBe("2015");
  });
  it("leave out a stop that wasn't made", () => { const x = made({ date: "2024-06-03" }, [{ text: "A", nights: 1 }, { text: "B", nights: 9, skipped: true }, { text: "C", nights: 1 }]); expect(x.when()).toEqual(["2024-06-03/2024-06-04", "", "2024-06-04/2024-06-05"]); expect(x.stops().map((s) => s.n)).toEqual([1, 0, 2]); expect(nightsOf(x.stops())).toBe(2); });
  it("give the trip its own", () => {
    expect(tripDate(lib, journey)).toBe("2024-06-03/2024-06-12"); const x = made({}, [{ text: "A", nights: 2, date: "2027-01-05" }]); expect(tripDate(x.l, x.t)).toBe("2027-01-05/2027-01-07"); expect(x.l.tripState(x.t, "2027-01-06")).toBe("now");
    expect(tripDate(lib, lib.trips.find((t) => t.name === "Lower Lakes")!)).toBeUndefined(); expect(nightsPlanned({ id: "", name: "", date: "2024-06-03/2024-06-17" })).toBe(14);
  });
});
it("makes the headings for the countries, also when one comes twice", () => {
  const x = made({ date: "2024-06-03" }, [{ placeId: coast, nights: 3 }, { text: "The hut", nights: 1 }, { placeId: east, nights: 2 }, { placeId: lakes, nights: 1 }]);
  expect(sectionsOf(x.l, x.stops()).map((s) => [s.country?.name, s.stops.length, s.from, s.to, s.nights])).toEqual([["Norland", 2, "2024-06-03", "2024-06-07", 4], ["Osterland", 1, "2024-06-07", "2024-06-09", 2], ["Norland", 1, "2024-06-09", "2024-06-10", 1]]);
  expect(timesIn(x.l, x.t, named("Norland"))).toEqual(["2024-06-03/2024-06-06", "2024-06-09/2024-06-10"]); expect(timesIn(x.l, x.t, named("Harbour Castle"))).toBeUndefined();
});
describe("a tick", () => {
  const item = (id: string) => lib.item(`${id}000000000000`)!;
  it("gets the day, the stop or the trip, once that is over", () => {
    expect(dayOf(lib, journey, item("j03"))).toEqual({ from: "2024-06-04" });
    expect(tickDate(lib, item("j04"), "2026-12-27")).toBe("2024-06-04"); expect(tickDate(lib, item("j08"), "2026-12-27")).toBe("2024-06-06/2024-06-08");
    const x = made({ date: "2015-22~" }, [{ kind: "item", placeId: coast }]); expect(tickDate(x.l, x.l.item("s0")!, "2026-12-27")).toBe("2015-22~");
  });
  it("is today while the trip goes on, or has no date", () => {
    expect(tickDate(lib, item("j08"), "2024-06-07")).toBe("2024-06-07"); expect(tickDate(lib, item("j02"), "2024-06-07")).toBe("2024-06-03/2024-06-06"); expect(tickDate(lib, item("j08"), "2024-06-01")).toBe("2024-06-01");
    expect(tickDate(lib, item("i02"), "2026-12-27")).toBe("2026-12-27");
  });
});
