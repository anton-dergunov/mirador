import "fake-indexeddb/auto";
import { describe, expect, test } from "vitest";
import { SCHEMA_VERSION } from "../model.gen";
import { Db } from "./db";
import { Library } from "../core/library";
import { addPlace, changed, editRecord, removePlace, setSetting, setVisited } from "./edits";
import { undo } from "./undo";
import { Engine } from "./engine";
import { Replica } from "./replica";
import { missing } from "./restore";
import type { Everything } from "./server";
import { same, settingId, type Change, type Rec, type Reply } from "./types";

let n = 0;
const fresh = () => new Db(`unit-${n++}`, { read: 60, write: 60, large: 200 });
const reply = (cursor: number, records: Record<string, Rec[]> = {}, results: Reply["results"] = []): Reply => ({ datasetId: "d", cursor, device: "iPad", records, results });
const castle = (note: string, revision: number): Rec => ({ id: "castle", name: "Castle", note, revision });
async function start(db = fresh()) { const r = new Replica(db); await r.load(); await r.receive(r.toSend(), reply(1, { places: [castle("one", 1)] })); return r; }

describe("the device's storage", () => {
  test("a hanging database is opened again, and the edit is stored once", async () => {
    const db = fresh(), r = await start(db), open = (db as never as { open: () => Promise<unknown> }).open.bind(db); let asked = 0;
    (db as never as { open: () => Promise<unknown> }).open = () => (asked++ ? open() : new Promise(() => {}));
    await editRecord(r, "places", "castle", { note: "two" }, "Castle");
    expect(asked).toBe(2); expect((await db.read()).queue).toHaveLength(1);
  });
  test("an edit that can't be stored is an error and changes nothing", async () => {
    const db = fresh(), r = await start(db); let drawn = 0; r.subscribe(() => drawn++);
    (db as never as { open: () => Promise<unknown> }).open = () => new Promise(() => {});
    await expect(editRecord(r, "places", "castle", { note: "two" }, "Castle")).rejects.toThrow("did not answer");
    expect(r.get("places", "castle")!.note).toBe("one"); expect(r.waiting()).toEqual([]); expect(drawn).toBe(0);
  });
  test("a transaction is written whole or not at all", async () => {
    const db = fresh(); await start(db);
    const bad = { id: "x", seq: 1, at: "", message: "", ops: [() => {}] } as unknown as Change; // a function can't be stored
    await expect(db.write({ records: [{ collection: "places", record: castle("half", 9) }], queue: [bad], meta: { cursor: 9 } })).rejects.toThrow();
    const { records, meta, queue } = await db.read();
    expect([records[0].record.note, meta.cursor, queue.length]).toEqual(["one", 1, 0]);
  });
});

describe("the copy and what waits", () => {
  test("a pulled record doesn't hide a waiting edit, and another field shows through", async () => {
    const r = await start(); await editRecord(r, "places", "castle", { note: "mine" }, "Castle");
    await r.receive({ datasetId: "d", cursor: 1, changes: [] }, reply(2, { places: [{ ...castle("theirs", 2), rating: 4 }] }));
    expect(r.get("places", "castle")).toMatchObject({ note: "mine", rating: 4 });
  });
  test("an outdated answer from another window is not stored", async () => {
    const db = fresh(), r = await start(db); await db.write({ meta: { cursor: 5 } });
    await r.receive({ datasetId: "d", cursor: 1, changes: [] }, reply(2, { places: [castle("old", 2)] }));
    expect(r.meta.cursor).toBe(5); expect(r.get("places", "castle")!.note).toBe("one");
  });
  test("after an update with another shape of records, everything is fetched again and what waits is kept", async () => {
    const db = fresh(), r = await start(db); await editRecord(r, "places", "castle", { note: "mine" }, "Castle"); await db.write({ meta: { schemaVersion: SCHEMA_VERSION - 1 } });
    const again = new Replica(db); await again.load();
    expect(again.toSend()).toMatchObject({ datasetId: undefined, cursor: 0, changes: [{ message: "Castle: note" }] });
    expect(again.get("places", "castle")!.note).toBe("mine");
  });
  test("a form saves against what it opened with", async () => {
    const r = await start(), opened = r.get("places", "castle")!;
    await r.receive({ datasetId: "d", cursor: 1, changes: [] }, reply(2, { places: [castle("theirs", 2)] }));
    await editRecord(r, "places", "castle", { name: "Castle", note: "mine" }, "Castle", opened);
    expect(r.waiting()[0].ops).toEqual([{ op: "update", collection: "places", id: "castle", fields: { note: { old: "one", new: "mine" } } }]);
  });
  test("nothing changed is no change, and nothing is always written as null", () => {
    expect(changed({ id: "a", note: undefined, alsoIn: [] }, { note: null, alsoIn: undefined, rating: 3 })).toEqual({ rating: { old: null, new: 3 } });
    expect(same({ a: 1, b: null }, { a: 1 })).toBe(true); expect(same([1, 2], [2, 1])).toBe(false); expect(same(0, null)).toBe(false);
    expect(settingId("groupAbove")).toBe("groupabove00000");
  });
  test("a server that forgets a result isn't asked for ever", async () => {
    const r = await start(); await r.note({ token: "t" }); await editRecord(r, "places", "castle", { note: "two" }, "Castle"); let asked = 0;
    await new Engine(r, { sync: async () => { asked++; return reply(1); } } as never).syncNow();
    expect(asked).toBe(1); expect(r.waiting()).toHaveLength(1);
  });
});

describe("what a restored server is missing", () => {
  const server = (records: Record<string, Rec[]>, restored: Everything["restored"] = { datasetId: "d", revision: 10 }): Everything => ({ datasetId: "new", revision: 12, restored, records });
  test("only what was made after the copy", () => {
    const m = missing({ places: [castle("newer", 11), { id: "same", name: "S", revision: 3 }, { id: "added", name: "A", revision: 12 }, { id: "bin", name: "B", revision: 12, deleted: true }] },
      server({ places: [castle("older", 9), { id: "same", name: "S", revision: 3 }, { id: "bin", name: "B", revision: 4 }] }), "d");
    expect(m.ops).toEqual([{ op: "update", collection: "places", id: "castle", fields: { note: { old: "older", new: "newer" } } }, { op: "create", collection: "places", id: "added", fields: { name: "A" } }, { op: "delete", collection: "places", id: "bin", seen: 4 }]);
  });
  test("a device that was behind never overwrites something newer", () => {
    expect(missing({ places: [castle("old", 5)] }, server({ places: [castle("newer", 9)] }), "d").ops).toEqual([]);
  });
  test("what can't be told apart is asked about", () => {
    const ask = [{ op: "update", collection: "places", id: "castle", fields: { note: { new: "mine" } } }];
    expect(missing({ places: [castle("mine", 11)] }, server({ places: [castle("edited since", 12)] }), "d").ops).toEqual(ask);
    expect(missing({ places: [castle("mine", 5)] }, server({ places: [castle("theirs", 9)] }, null), "d").ops).toEqual(ask);
  });
});

test("a setting is made once, then changed", async () => {
  const r = await start(); await setSetting(r, "groupAbove", 10, "Group long lists"); await setSetting(r, "groupAbove", 0, "Group long lists");
  expect(r.data().settings).toMatchObject([{ id: settingId("groupAbove"), key: "groupAbove", value: 0 }]); expect(new Library(r.data()).groupAbove).toBe(0);
  expect(r.waiting().map((c) => c.ops[0].op)).toEqual(["create", "update"]);
});
test("one tap takes back a bare visit, and never one that says more", async () => {
  const r = await start(), lib = () => new Library(r.data()), place = () => [...lib().places.values()][0];
  await setVisited(r, lib(), place(), true); expect(lib().visited(place())).toBe(true); await setVisited(r, lib(), place(), false); expect(lib().visited(place())).toBe(false);
  await setVisited(r, lib(), place(), true); await editRecord(r, "visits", lib().visitsOf(place())[0].id, { note: "In the rain." }, "Visit");
  await expect(setVisited(r, lib(), place(), false)).rejects.toThrow("aren't removed"); expect(lib().visited(place())).toBe(true);
});

describe("undo", () => {
  test("a place and the country that came with it go together, and come back together", async () => {
    const r = await two(), id = await addPlace(r, { name: "Glass Palace" }, { name: "Westmark", countryCode: "FR" }), land = r.get("places", id)!.parentId as string; expect(r.get("places", land)).toMatchObject({ name: "Westmark", countryCode: "FR" });
    await undo(r, last(r)); expect(last(r).ops.map((op) => [op.op, op.id])).toEqual([["delete", id], ["delete", land]]);
    await undo(r, last(r)); expect([id, land].map((x) => !!r.get("places", x)!.deleted)).toEqual([false, false]); expect(r.get("places", id)!.parentId).toBe(land);
  });
  const mill: Rec = { id: "mill", name: "Mill", parentId: "castle", facts: { price: { text: "5" } }, revision: 1 };
  async function two() { const r = await start(); await r.receive(r.toSend(), reply(2, { places: [mill] })); return r; }
  const last = (r: Replica) => r.waiting().at(-1)!;
  test("puts back what was there, also nothing", async () => {
    const r = await two(); await editRecord(r, "places", "castle", { note: "two", rating: 4 }, "Castle"); await undo(r, last(r));
    expect(r.get("places", "castle")).toMatchObject({ note: "one" }); expect(r.get("places", "castle")!.rating).toBeUndefined();
    expect(last(r).ops).toEqual([{ op: "update", collection: "places", id: "castle", fields: { note: { old: "two", new: "one" }, rating: { old: 4, new: null } } }]);
    await undo(r, last(r)); expect(r.get("places", "castle")).toMatchObject({ note: "two", rating: 4 }); // and that can be taken back too
  });
  test("leaves alone what has changed again, and says so when nothing is left", async () => {
    const r = await two(); await editRecord(r, "places", "castle", { note: "two", rating: 4 }, "Castle"); const c = last(r);
    await editRecord(r, "places", "castle", { note: "three" }, "Castle"); await undo(r, c); expect(r.get("places", "castle")!.note).toBe("three"); expect(r.get("places", "castle")!.rating).toBeUndefined();
    await expect(undo(r, c)).rejects.toThrow("changed again");
  });
  test("of one practical detail keeps the others", async () => {
    const r = await two(); await editRecord(r, "places", "mill", { facts: { price: { text: "6" } } }, "Mill"); const c = last(r);
    await editRecord(r, "places", "mill", { facts: { price: { text: "6" }, opening: { text: "daily" } } }, "Mill"); await undo(r, c);
    expect(r.get("places", "mill")!.facts).toEqual({ price: { text: "5" }, opening: { text: "daily" } });
  });
  test("brings a deleted area back, with what was in it", async () => {
    const r = await two(); await removePlace(r, r.get("places", "castle")!); expect(r.get("places", "mill")!.parentId).toBeUndefined();
    await undo(r, last(r)); expect(r.get("places", "castle")!.deleted).toBeFalsy(); expect(r.get("places", "mill")!.parentId).toBe("castle");
  });
  test("takes a visit away again", async () => {
    const r = await two(), p = r.get("places", "castle")!; await setVisited(r, new Library(r.data()), p, true); await undo(r, last(r)); expect(new Library(r.data()).visited(p)).toBe(false);
  });
});
