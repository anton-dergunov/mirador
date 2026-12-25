// The order of lists, and the categories: what is written, and what one Undo brings back. The records are the invented sample.
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { guessCategory } from "../core/guess";
import { Library } from "../core/library";
import { meaningOf } from "../core/kinds";
import { Db } from "./db";
import { addPlace, mergeCategory, moveOps, orderOps, orderPlace, saveCategory, usedBy } from "./edits";
import { Replica } from "./replica";
import type { Op, Rec } from "./types";
import { undo } from "./undo";

const sample = JSON.parse(readFileSync("test/sample.json", "utf8")) as Record<string, Rec[]>; let n = 0;
async function start(change: (records: Record<string, Rec[]>) => void = () => {}) {
  const r = new Replica(new Db(`order-${n++}`, { read: 60, write: 60, large: 400 })), records = structuredClone(sample); change(records); await r.load();
  await r.receive(r.toSend(), { datasetId: "d", cursor: 1, device: "iPad", records, results: [] }); return r;
}
const lib = (r: Replica) => new Library(r.data(), 30, 7), named = (r: Replica, name: string) => r.data().places.find((p) => p.name === name)!, kind = (r: Replica, name: string) => r.data().categories.find((c) => c.name === name && !c.deleted)!;
const list = (r: Replica, area: string) => lib(r).children(named(r, area).id).map((p) => p.name), last = (r: Replica) => r.waiting().at(-1)!;
const written = (ops: Op[]) => ops.map((op) => [op.id, op.op === "update" && op.fields.position.new]), at = (...positions: (number | undefined)[]) => positions.map((position, i) => ({ id: "abcdef"[i], position }));

it("writes only what was moved, while there is room", () => {
  expect(written(orderOps("links", at(1, 2, 3), "c", "a"))).toEqual([["c", 1.5]]); expect(written(orderOps("links", at(1, 2, 3), "c"))).toEqual([["c", 0.5]]); expect(written(orderOps("links", at(1, 2, 3), "a", "c"))).toEqual([["a", 4]]);
  expect(written(moveOps("links", at(1, 2, 3), "a", 1))).toEqual([["a", 2.5]]); expect(written(moveOps("links", at(1, 2, 3), "c", -2))).toEqual([["c", 0.5]]);
});
it("numbers the list anew where there is none", () => {
  expect(written(orderOps("links", at(1, 1, 1), "c", "a"))).toEqual([["c", 2], ["b", 3]]); expect(written(orderOps("links", at(2, undefined, undefined), "c", "a"))).toEqual([["a", 1], ["c", 2], ["b", 3]]);
  let some = at(1, 2, 3); for (let i = 0; i < 80; i++) { const ops = orderOps("links", some, some[2].id, some[0].id); some = some.map((x) => { const op = ops.find((o) => o.id === x.id); return op?.op === "update" ? { ...x, position: op.fields.position.new as number } : x; }).sort((a, b) => a.position! - b.position!); expect(new Set(some.map((x) => x.position)).size).toBe(3); }
});
it("does nothing for a move to where it is, or of what isn't there", () => { expect([orderOps("links", at(1, 2, 3), "b", "a"), orderOps("links", at(1, 2), "a"), orderOps("links", at(1, 2), "x", "a"), moveOps("links", at(1, 2), "b", 1)]).toEqual([[], [], [], []]); });

it("gives a place a position of its own in every area that shows it", async () => {
  const r = await start(), farm = named(r, "Hill Farm"), sun = named(r, "Sunflower fields"), second = await addPlace(r, { name: "Second", parentId: sun.id }), before = list(r, "Lavender fields");
  expect(list(r, "Sunflower fields")).toEqual(["Hill Farm", "Second"].sort((a, b) => list(r, "Sunflower fields").indexOf(a) - list(r, "Sunflower fields").indexOf(b)));
  await orderPlace(r, lib(r), sun, second); expect(list(r, "Sunflower fields")).toEqual(["Second", "Hill Farm"]);
  await orderPlace(r, lib(r), sun, farm.id); expect(list(r, "Sunflower fields")).toEqual(["Hill Farm", "Second"]);
  const now = r.get("places", farm.id)!; expect(now.position).toBe(farm.position); expect(Object.keys(now.alsoPositions!)).toEqual([sun.id]); expect(list(r, "Lavender fields")).toEqual(before);
  await undo(r, last(r)); expect(list(r, "Sunflower fields")).toEqual(["Second", "Hill Farm"]);
});
it("puts what is new last, and what is dropped in a part of the list beside its neighbour", async () => {
  const r = await start(), area = named(r, "Capital & Nearby"), id = await addPlace(r, { name: "New here", parentId: area.id }); expect(list(r, "Capital & Nearby").at(-1)).toBe("New here");
  const tin = named(r, "The Tin Museum"), names = list(r, "Capital & Nearby"), i = names.indexOf("The Tin Museum");
  await orderPlace(r, lib(r), area, id, undefined, tin.id); expect(list(r, "Capital & Nearby")).toEqual([...names.slice(0, i), "New here", ...names.slice(i, -1)]);
  await undo(r, last(r)); expect(list(r, "Capital & Nearby")).toEqual(names);
});

const guess = (r: Replica, kind: string, name = "Something") => guessCategory(lib(r), { kind, name })?.name;
it("finds a category by what it means, in whatever order they are", async () => {
  expect(["Attractions & theme parks", "Gardens & parks", "Landscapes & natural landmarks", "Coffee shops", "Classes & workshops", "Theatres & shows", "Tea houses", "Walks", "Something else"].map(meaningOf)).toEqual(["attraction", "garden", "landscape", "coffee", "class", "theatre", "tea", "walk", undefined]);
  const r = await start((d) => d.categories.unshift({ id: "cattractions000", name: "Attractions & theme parks", group: "Sights", position: 3.5 }));
  expect([guess(r, "leisure:park"), guess(r, "tourism:theme_park"), guess(r, "place:locality", "Reed Park")]).toEqual(["Gardens & parks", "Attractions & theme parks", "Gardens & parks"]);
});
it("still finds a category after a new name, which keeps its icon and its old names", async () => {
  const r = await start(), c = kind(r, "Castles & palaces"), was = { name: c.name, group: c.group, icon: null }, all = [...lib(r).categories.values()];
  await saveCategory(r, all, c.id, { ...was, name: "Strongholds" }, was, "castle"); expect(r.get("categories", c.id)).toMatchObject({ name: "Strongholds", otherNames: ["Castles & palaces"], icon: "castle", position: c.position }); expect(guess(r, "historic:castle")).toBe("Strongholds");
  const now = { ...was, name: "Strongholds", icon: "castle" }; await saveCategory(r, all, c.id, { ...now, name: "Castles & palaces" }, now, "castle"); expect(r.get("categories", c.id)!.otherNames).toEqual(["Strongholds"]);
});
it("puts a category last in its new group, in one change", async () => {
  const r = await start(), c = kind(r, "Walks"), was = { name: c.name, group: c.group, icon: null }; await saveCategory(r, [...lib(r).categories.values()], c.id, { ...was, group: "Sights" }, was, "footprints");
  const names = () => [...lib(r).categories.values()].map((x) => x.name), i = names().indexOf("Museums & galleries"); expect(names()[i + 1]).toBe("Walks"); expect(r.waiting()).toHaveLength(1); await undo(r, last(r)); expect(r.get("categories", c.id)).toMatchObject({ group: "On the move", position: c.position });
  const id = await saveCategory(r, [...lib(r).categories.values()], undefined, { name: "Bridges", group: "Sights", icon: null }, { name: "", group: "", icon: null }, "pin"); expect(names()[i + 1]).toBe("Bridges"); expect(r.get("categories", id)!.icon).toBeUndefined();
});
it("merges a category with everything that has it, and one Undo brings it back", async () => {
  const r = await start((d) => { d.places.push({ id: "gone00000000000", name: "Rejected", state: "rejected", categoryIds: ["cgardens0000000"] }); d.links.push({ id: "aboutgardens000", url: "https://example.org", placeId: "norland00000000", categoryId: "cgardens0000000" }); });
  const from = kind(r, "Gardens & parks"), into = kind(r, "Castles & palaces"), before = structuredClone(r.data()), castle = named(r, "Harbour Castle").id;
  expect(usedBy(r, from.id).links).toBe(1); await mergeCategory(r, from, into); expect(usedBy(r, from.id)).toEqual({ places: 0, links: 0 });
  expect(r.get("places", castle)!.categoryIds).toEqual([into.id]); expect(r.get("places", "gone00000000000")!.categoryIds).toEqual([into.id]); expect(r.get("links", "aboutgardens000")!.categoryId).toBe(into.id); expect(lib(r).categories.has(from.id)).toBe(false); expect(guess(r, "leisure:park")).toBe("Castles & palaces");
  await undo(r, last(r)); const bare = (list: Rec[]) => list.map(({ editedAt: _, editedBy: __, ...x }) => JSON.parse(JSON.stringify(x))); for (const k of ["places", "links", "categories"] as const) expect(bare(r.data()[k] as unknown as Rec[])).toEqual(bare(before[k] as unknown as Rec[]));
});
