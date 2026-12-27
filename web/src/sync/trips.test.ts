// What changes a trip: where a line stands, its tick, and what one Undo brings back. The records are the invented sample.
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Library } from "../core/library";
import { daysIn, groupsOf, stopFor, stopsOf, toAdd } from "../core/trip";
import type { Visit } from "../model.gen";
import { Db } from "./db";
import { Replica } from "./replica";
import { addLines, addPlan, addStop, keepPlan, makePlace, moveItem, removeItem, removePlan, tickItems, untick } from "./trips";
import type { Rec } from "./types";
import { undo } from "./undo";

const sample = JSON.parse(readFileSync("test/sample.json", "utf8")) as Record<string, Rec[]>; let n = 0;
async function start(change: (records: Record<string, Rec[]>) => void = () => {}) {
  const r = new Replica(new Db(`trips-${n++}`, { read: 60, write: 60, large: 400 })), records = structuredClone(sample); change(records); await r.load();
  await r.receive(r.toSend(), { datasetId: "d", cursor: 1, device: "iPad", records, results: [] }); const lib = () => new Library(r.data(), 30, 7);
  return { r, lib, journey: () => lib().trip("trip10000000000")!, lakes: () => lib().trip("trip00000000000")!, item: (id: string) => lib().item(id)!, last: () => r.waiting().at(-1)! };
}
const place = (lib: Library, name: string) => [...lib.places.values()].find((p) => p.name === name)!, coast = "j01000000000000", garden = "j02000000000000", bakery = "j05000000000000", mill = "j08000000000000", kafe = "j06000000000000";
const shown = (lib: Library, trip: string, holder: string, days = 0) => groupsOf(lib, lib.trip(trip)!, holder, days).map((g) => [g.day ?? g.kind, g.lines.map((i) => (i.placeId ? lib.places.get(i.placeId)!.name : i.text)).join(", ")].join(": "));

describe("where lines stand", () => {
  it("shows them by day, the empty days between, and at the end what is only for if there is time", async () => {
    const { lib, journey } = await start();
    expect(shown(lib(), journey().id, coast)).toEqual(["plain: 灯台の庭, The blue bakery", "2: Strædet Cinema", "ifTime: Кафе у моря"]);
    expect(shown(lib(), journey().id, coast, 3)).toEqual(["plain: 灯台の庭, The blue bakery", "1: ", "2: Strædet Cinema", "3: ", "ifTime: Кафе у моря"]);
    expect(groupsOf(lib(), journey(), coast, 3).map((g) => g.dates?.from)).toEqual([undefined, "2024-06-03", "2024-06-04", "2024-06-05", undefined]); expect(daysIn(journey(), stopsOf(lib(), journey())[0])).toBe(3);
  });
  it("makes a day with its first line, and takes it away with its last", async () => {
    const { r, lib, journey, item } = await start(); await moveItem(r, lib(), journey(), item(garden), { parent: coast, day: 3 }, "end");
    expect(shown(lib(), journey().id, coast)).toEqual(["plain: The blue bakery", "2: Strædet Cinema", "3: 灯台の庭", "ifTime: Кафе у моря"]);
    await moveItem(r, lib(), journey(), item(garden), { parent: coast, ifTime: true }, kafe); expect(shown(lib(), journey().id, coast)).toEqual(["plain: The blue bakery", "2: Strædet Cinema", "ifTime: Кафе у моря, 灯台の庭"]);
    // A day with words of its own stays.
    await moveItem(r, lib(), journey(), item("j04000000000000"), { parent: coast }); expect(shown(lib(), journey().id, coast)).toEqual(["plain: Strædet Cinema, The blue bakery", "2: ", "ifTime: Кафе у моря, 灯台の庭"]);
  });
  it("moves a line within its list and to another stop, and one Undo brings it back", async () => {
    const { r, lib, journey, item } = await start(), before = shown(lib(), journey().id, coast); await moveItem(r, lib(), journey(), item(bakery), { parent: coast }); expect(shown(lib(), journey().id, coast)[0]).toBe("plain: The blue bakery, 灯台の庭");
    await undo(r, r.waiting().at(-1)!); expect(shown(lib(), journey().id, coast)).toEqual(before); await moveItem(r, lib(), journey(), item(kafe), { parent: "j07000000000000" }, mill);
    expect(shown(lib(), journey().id, "j07000000000000")).toEqual(["plain: Old Mill, Кафе у моря, Glass Village", "ifTime: "]); expect(item(kafe).ifTime).toBeFalsy();
  });
  it("adds places and words, and finds the stop of a place", async () => {
    const { r, lib, journey } = await start(), falls = place(lib(), "Upper Falls"), stop = stopFor(lib(), journey(), falls)!; expect(stop.name).toBe("Lower Lakes"); expect(stopFor(lib(), journey(), place(lib(), "Harbour Castle"))).toBeUndefined();
    await addLines(r, lib(), journey(), { parent: stop.item.id, day: 1 }, [{ placeId: falls.id }, { text: "A swim" }]); expect(shown(lib(), journey().id, stop.item.id)).toEqual(["plain: Old Mill, Glass Village", "1: Upper Falls, A swim", "ifTime: "]);
    expect(toAdd(lib(), journey(), stop).map((x) => x.place.name)).toEqual(["Glass Village", "Old Mill", "Upper Falls"]); const id = await addStop(r, lib(), journey(), undefined, { text: "The island" }); expect(stopsOf(lib(), journey()).at(-1)!.item.id).toBe(id);
  });
  it("leaves what stands in a stop, when that goes", async () => { const { r, lib, journey, item } = await start(); await removeItem(r, lib(), item("j07000000000000")); expect(lib().itemsOf(journey().id).filter((i) => i.kind === "item")).toHaveLength(2); });
});

describe("several plans", () => {
  it("begin with what is there", async () => { const { r, lib, journey } = await start(), id = await addPlan(r, lib(), journey(), "By boat"); expect(lib().itemsOf(journey().id).map((i) => i.text)).toEqual(["First plan", "By boat"]); expect(lib().itemsOf(id)).toEqual([]); expect(stopsOf(lib(), journey())).toHaveLength(3); });
  it("end with one of them", async () => {
    const { r, lib, lakes, item } = await start(); await keepPlan(r, lib(), lakes(), item("i04000000000000")); expect(lib().itemsOf(lakes().id).map((i) => i.kind)).toEqual(["day", "day", "stop"]); await undo(r, r.waiting().at(-1)!);
    expect(lib().itemsOf(lakes().id)).toHaveLength(2); await removePlan(r, lib(), lakes(), item("i04000000000000")); expect(lib().data.tripItems.filter((i) => !i.deleted && i.tripId === lakes().id)).toHaveLength(3);
  });
});

describe("ticks", () => {
  const visits = (lib: Library, name: string) => lib.visitsOf(place(lib, name)), bare = (fields: Partial<Visit> = {}) => (records: Record<string, Rec[]>) => { records.visits.push({ id: "v90000000000000", placeId: "mill00000000000", ...fields } as Rec); };
  it("make a visit with the trip and its date", async () => {
    const { r, lib, item } = await start(); await tickItems(r, lib(), [item(mill)]); expect(visits(lib(), "Old Mill")).toMatchObject([{ tripId: "trip10000000000", date: "2024-06-06/2024-06-08" }]); expect(lib().ticked(item(mill))).toBe(true);
    await tickItems(r, lib(), [item(mill)]); expect(visits(lib(), "Old Mill")).toHaveLength(1); await untick(r, lib(), item(mill)); expect(visits(lib(), "Old Mill")).toEqual([]);
  });
  it("give a bare visit its date after the trip, and not while it is still going on", async () => {
    const { r, lib, item } = await start(bare()); await tickItems(r, lib(), [item(mill)]); expect(visits(lib(), "Old Mill")).toMatchObject([{ id: "v90000000000000", date: "2024-06-06/2024-06-08" }]);
    const now = await start(bare()); await tickItems(now.r, now.lib(), [now.item(mill)], "2024-06-07"); expect(visits(now.lib(), "Old Mill")).toHaveLength(2);
  });
  it("leave a visit alone that says something", async () => { const { r, lib, item } = await start(bare({ note: "In the rain." })); await tickItems(r, lib(), [item(mill)]); expect(visits(lib(), "Old Mill")).toHaveLength(2); });
  it("stay on a line of words, and become a visit when that gets a place", async () => {
    const { r, lib, item } = await start(), cafe = place(lib(), "The cafe with the blue door"); await makePlace(r, lib(), item(bakery), cafe.id); expect(item(bakery)).toMatchObject({ placeId: cafe.id }); expect(item(bakery).done).toBeFalsy(); expect(item(bakery).text).toBeFalsy(); expect(lib().visitsOf(cafe)).toMatchObject([{ tripId: "trip10000000000" }]);
  });
});
