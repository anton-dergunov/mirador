// The app's own sync code on several devices, against the real server.
import "fake-indexeddb/auto";
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from "vitest";
import { Library } from "../src/core/library";
import type { Place } from "../src/model.gen";
import { accept, addPlace, editRecord, onlyVisited, removePlace, setVisited, skip } from "../src/sync/edits";
import { answer, atPath, isText } from "../src/sync/questions";
import { missing } from "../src/sync/restore";
import { undo, undoOps } from "../src/sync/undo";
import type { Change, Grouped, Name, Rec } from "../src/sync/types";
import { Device } from "./device";
import { TestServer } from "./python";

let server: TestServer;
/** A server for one test, which ends with it even when it fails. */
async function ownServer() { const s = new TestServer(); onTestFinished(() => s.remove()); return s.start(); }
beforeAll(async () => { server = await new TestServer().start(); });
afterAll(() => server.remove());

const device = (name: string) => new Device(name, server).signIn();
const place = (d: Device, id: string) => d.replica.get("places", id)!;
const lib = (d: Device) => new Library(d.replica.data());
const note = (d: Device, id: string, text: string) => editRecord(d.replica, "places", id, { note: text }, place(d, id).name);
const sorted = (g: Grouped) => Object.fromEntries(Object.entries(g).filter(([, l]) => l.length).sort().map(([k, l]) => [k, l.toSorted((a, b) => (a.id < b.id ? -1 : 1))]));

describe("two devices", () => {
  test("a proposal is decided once, and one of two decisions leads to a question", async () => {
    const a = await device("a0"), b = await device("b0");
    const area = await addPlace(a.replica, { name: "Reed Isle", state: "proposed" }), id = await addPlace(a.replica, { name: "Reed Cafe", parentId: area, state: "proposed", stateReason: "Two articles" });
    await a.sync(); await b.sync(); a.net = "off";
    await accept(a.replica, lib(a), place(a, id)); await skip(b.replica, lib(b), place(b, area)); await b.sync();
    expect([place(a, area), place(a, id)].map((p) => p.state ?? null)).toEqual([null, null]); expect(place(b, id).state).toBe("rejected");
    a.net = "on"; await a.sync(); await b.sync();
    for (const d of [a, b]) { expect(place(d, id).state).toBe("rejected"); expect(lib(d).questionsOn(id).map((q) => q.field)).toEqual(["state"]); expect(place(d, id).stateReason ?? null).toBeNull(); }
  });

  test("an edit made offline survives closing the app, and arrives later", async () => {
    const a = await device("a1"), b = await device("b1");
    a.net = "off";
    const id = await addPlace(a.replica, { name: "Old Mill" });
    await note(a, id, "By the river.");
    await a.sync();
    expect(a.engine.getStatus().state).toBe("offline");
    await a.reopen();
    expect(place(a, id).note).toBe("By the river.");
    expect(a.replica.waiting().map((c) => c.message)).toEqual(["Old Mill: added", "Old Mill: note"]);
    a.net = "on"; await a.sync(); await b.sync();
    expect(a.replica.waiting()).toEqual([]);
    expect(place(b, id)).toMatchObject({ note: "By the river.", editedBy: "device:a1" });
  });

  test("the same note on both: one question, answered on the other device", async () => {
    const a = await device("a2"), b = await device("b2");
    const id = await addPlace(a.replica, { name: "Harbour Castle", note: "old" }); await a.sync(); await b.sync();
    await note(a, id, "from A"); await note(b, id, "from B"); await editRecord(b.replica, "places", id, { rating: 4 }, "x");
    await a.sync(); await b.sync(); await a.sync();
    expect(place(a, id)).toMatchObject({ note: "from A", rating: 4 });
    const [q] = lib(a).questionsOn(id);
    expect([q.present, q.other].map((s) => [s.value, s.by])).toEqual([["from A", "device:a2"], ["from B", "device:b2"]]);
    await answer(a.replica, q, "from B", "Harbour Castle");
    expect(lib(a).questionsOn(id)).toEqual([]); // at once, also offline
    await a.sync(); await b.sync();
    for (const d of [a, b]) { expect(place(d, id).note).toBe("from B"); expect(lib(d).questionsOn(id)).toEqual([]); }
  });

  test("a lost answer changes nothing", async () => {
    const a = await device("a3"), b = await device("b3");
    const id = await addPlace(a.replica, { name: "Upper Falls", note: "old" }); await a.sync(); await b.sync();
    await note(b, id, "from B"); await b.sync();
    a.net = "loses answers"; await note(a, id, "from A"); await a.sync(); await a.sync();
    expect(a.replica.waiting()).toHaveLength(1);
    a.net = "on"; await a.sync();
    expect(a.replica.waiting()).toEqual([]); expect(lib(a).questionsOn(id)).toHaveLength(1);
  });

  test("edits made while a request is under way", async () => {
    const a = await device("a4");
    const id = await addPlace(a.replica, { name: "Lake", note: "0" });
    for (let i = 1; i <= 20; i++) { void a.sync(); await note(a, id, `${i}`); }
    await a.sync(); await a.sync();
    expect(a.replica.waiting()).toEqual([]); expect(lib(a).questionsOn(id)).toEqual([]);
    expect((await a.ask(`/api/records/places/${id}`)).note).toBe("20");
  });

  test("two moves into each other, and choosing the second one anyway", async () => {
    const a = await device("a5"), b = await device("b5");
    const top = await addPlace(a.replica, { name: "Top" }), x = await addPlace(a.replica, { name: "X", parentId: top }), y = await addPlace(a.replica, { name: "Y", parentId: top });
    await a.sync(); await b.sync();
    await editRecord(a.replica, "places", x, { parentId: y }, "X"); await editRecord(b.replica, "places", y, { parentId: x }, "Y");
    await a.sync(); await b.sync();
    const [q] = lib(b).questionsOn(y);
    expect([q.field, q.present.value, q.other.value]).toEqual(["parentId", top, x]);
    await answer(b.replica, q, x, "Y"); await b.sync(); await a.sync();
    expect([place(a, x).parentId, place(a, y).parentId]).toEqual([top, x]);
    expect(lib(a).questionsOn(y)).toEqual([]);
  });

  test("an area deleted here while a place was added there: answered with delete, the place moves up", async () => {
    const a = await device("a6"), b = await device("b6");
    const top = await addPlace(a.replica, { name: "Norland" }), area = await addPlace(a.replica, { name: "Lower Lakes", parentId: top }), mill = await addPlace(a.replica, { name: "Mill", parentId: area });
    await a.sync(); await b.sync();
    const added = await addPlace(b.replica, { name: "Glass Village", parentId: area }); await b.sync();
    await removePlace(a.replica, place(a, area));
    expect(place(a, mill).parentId).toBe(top);
    await a.sync();
    expect(place(a, area).deleted).toBeFalsy();
    const [q] = lib(a).questionsOn(area);
    expect(q.kind).toBe("delete");
    await answer(a.replica, q, true, "Lower Lakes"); await a.sync(); await b.sync();
    expect(place(b, area).deleted).toBe(true); expect(place(b, added).parentId).toBe(top); expect(lib(b).questionsOn(area)).toEqual([]);
  });

  test("a refused change stays, is shown, and can be given up", async () => {
    const a = await device("a7");
    await a.replica.commit("wrong", [{ op: "update", collection: "places", id: "z".repeat(15), fields: { note: { old: null, new: "x" } } }]);
    const id = await addPlace(a.replica, { name: "Fine" }); await a.sync();
    expect(a.replica.refused()).toMatchObject([{ message: "wrong", refused: { code: "not_found" } }]);
    expect((await a.ask(`/api/records/places/${id}`)).name).toBe("Fine");
    await a.replica.retry(a.replica.refused()[0].id); await a.sync();
    await a.replica.discard(a.replica.refused()[0].id);
    await a.reopen(); expect(a.replica.refused()).toEqual([]);
  });

  test("two windows of one browser", async () => {
    const a = await device("a8"), id = await addPlace(a.replica, { name: "Shared" });
    const other = new Device("a8", server); (other as { db: unknown }).db = a.db; await other.reopen();
    await note(other, id, "from the second window");
    await a.sync(); // hasn't noticed yet, and must not lose it
    await a.replica.load(); await a.sync();
    expect((await a.ask(`/api/records/places/${id}`)).note).toBe("from the second window");
  });

  test("a device that was signed out keeps everything", async () => {
    const a = await device("a9"), b = await device("b9");
    const id = await addPlace(a.replica, { name: "Kept" }); await a.sync(); await b.sync();
    await fetch(`${server.url}/api/devices/a9`, { method: "DELETE", headers: { Authorization: `Bearer ${b.replica.meta.token}` } });
    await note(a, id, "while signed out"); await a.sync();
    expect(a.engine.getStatus().state).toBe("signedOut"); expect(place(a, id).note).toBe("while signed out");
    await a.signIn(); await b.sync();
    expect(place(b, id).note).toBe("while signed out");
  });
});

describe("a restored server", () => {
  async function restored() {
    const s = await ownServer(), a = await new Device("a", s).signIn(), b = await new Device("b", s).signIn();
    const castle = await addPlace(a.replica, { name: "Castle", note: "Monday" }), gone = await addPlace(a.replica, { name: "Deleted on Tuesday" }); await a.sync(); await b.sync();
    await fetch(`${s.url}/api/snapshots`, { method: "POST", headers: { Authorization: `Bearer ${a.replica.meta.token}` } });
    await note(a, castle, "Tuesday"); const mill = await addPlace(a.replica, { name: "Added on Tuesday", parentId: castle }); await removePlace(a.replica, place(a, gone)); await a.sync(); await b.sync();
    await s.stop(); s.admin("restore", s.snapshots().find((x) => x.includes("manual"))!); await s.start();
    await note(a, castle, "Wednesday, waiting"); await a.sync();
    expect(a.engine.getStatus().state).toBe("replaced"); expect(a.replica.waiting()).toHaveLength(1); expect(place(a, castle).note).toBe("Wednesday, waiting");
    await a.reopen(); expect(a.engine.getStatus().state).toBe("replaced"); // it still knows after being closed
    return { s, a, b, castle, gone, mill };
  }
  const differences = async (d: Device) => { const all = await d.engine.server.everything(d.replica.meta.token!); return { all, m: missing(d.replica.confirmed(), all, d.replica.meta.datasetId) }; };

  test("put back what the server is missing, from both devices", async () => {
    const { a, b, castle, gone, mill } = await restored();
    const { all, m } = await differences(a);
    expect(m.gone.map(([, r]) => r.name)).toEqual(["Added on Tuesday"]); expect(m.newer.map(([, r]) => r.name).sort()).toEqual(["Castle", "Deleted on Tuesday"]);
    await a.replica.putBack(all, m.ops); await a.sync();
    expect(a.engine.getStatus().state).toBe("idle"); expect(a.replica.refused()).toEqual([]);
    await b.sync(); expect(b.engine.getStatus().state).toBe("replaced");
    const second = await differences(b); // the other device has nothing more to add, only an older note
    await b.replica.putBack(second.all, second.m.ops); await b.sync(); await a.sync();
    for (const d of [a, b]) { expect(place(d, mill).parentId).toBe(castle); expect(place(d, gone).deleted).toBe(true); expect(place(d, castle).note).toBe("Wednesday, waiting"); }
    expect(sorted(a.replica.confirmed())).toEqual(sorted(b.replica.confirmed()));
  });

  test("use the server's version: what waits is still sent", async () => {
    const { a, castle, gone, mill } = await restored();
    await a.replica.useServer(); await a.sync();
    expect(a.replica.get("places", mill)).toBeUndefined(); expect(place(a, gone).deleted).toBeFalsy();
    expect(place(a, castle).note).toBe("Monday"); // and the waiting edit, made on top of Tuesday's, is a question
    expect(lib(a).questionsOn(castle).map((q) => q.other.value)).toEqual(["Wednesday, waiting"]);
  });
});

test.each((process.env.SEEDS ?? "1 2 3 4 5 6").split(" ").map(Number))("devices agree in the end, and nothing that was typed is lost (seed %i)", async (seed) => {
  let x = seed * 7919 + 1;
  const random = () => { x = (x * 48271) % 2147483647; return x / 2147483647; }, pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const s = await ownServer(), devices = await Promise.all(["iPad", "Phone", "Laptop"].map((name) => new Device(name, s).signIn()));
  const typed: [Name, string, string, unknown][] = []; let word = 0;
  const first = devices[0]; for (let i = 0; i < 6; i++) await addPlace(first.replica, { name: `P${i}`, parentId: i > 1 ? pick(lib(first).children()).id : undefined });
  for (const d of devices) await d.sync();

  const done = new Map<Device, Change[]>(devices.map((d) => [d, []]));

  for (let step = 0; step < 280; step++) {
    const d = pick(devices), l = lib(d), all = [...l.places.values()], p = pick(all), r = random();
    const before = d.replica.waiting().length;
    if (r > 0.97) { const c = pick(done.get(d)!); if (c && undoOps(d.replica, c).length) await undo(d.replica, c); }
    else if (!p || r < 0.08) await addPlace(d.replica, { name: `N${++word}`, parentId: p?.id });
    else if (r < 0.3) { const text = `note ${++word}`; typed.push(["places", p.id, "note", text]); await note(d, p.id, text); }
    else if (r < 0.36) { const text = `price ${++word}`; await editRecord(d.replica, "places", p.id, { facts: { ...p.facts, [pick(["price", "opening"])]: { text } } }, p.name); typed.push(["places", p.id, "facts", text]); }
    else if (r < 0.46) { const to = pick(all); if (to !== p && !l.path(to).includes(p)) await editRecord(d.replica, "places", p.id, { parentId: to.id }, p.name); }
    else if (r < 0.52) { const other = pick(all); if (other !== p) await editRecord(d.replica, "places", p.id, { alsoIn: p.alsoIn?.includes(other.id) ? p.alsoIn.filter((i) => i !== other.id) : [...(p.alsoIn ?? []), other.id] }, p.name); }
    else if (r < 0.57) await removePlace(d.replica, p);
    else if (r < 0.61) await setVisited(d.replica, l, p, !onlyVisited(l.visitsOf(p)));      // Two devices may each have added one: then one tap adds another.
    else if (r < 0.64) await editRecord(d.replica, "places", p.id, { position: Math.floor(random() * 9) }, p.name);
    else if (r < 0.74) { const q = pick(l.questions); if (q) { const v = random() < 0.2 && isText(q) ? `both ${++word}` : pick([q.present.value ?? null, q.other.value ?? null]); await answer(d.replica, q, v, "x"); } }
    else if (r < 0.77) await d.reopen();
    else { d.net = pick(["on", "on", "on", "off", "loses answers"]); await d.sync(); }
    if (d.replica.waiting().length > before) { const c = d.replica.waiting().at(-1)!; if (c.ops.every((op) => op.collection !== "conflicts")) done.get(d)!.push(c); }
  }
  for (const d of devices) d.net = "on";
  for (let round = 0; round < 3; round++) for (const d of devices) await d.sync();

  const [a] = devices, truth = sorted(a.replica.confirmed()), live = new Map((truth.places as unknown as Place[]).filter((p) => !p.deleted).map((p) => [p.id, p]));
  for (const d of devices) {
    expect(d.engine.getStatus()).toEqual({ state: "idle" }); expect(d.replica.waiting()).toEqual([]);
    expect(d.replica.refused()).toEqual([]);
    expect(sorted(d.replica.confirmed())).toEqual(truth);
  }
  expect(sorted((await a.ask("/api/records")).records)).toEqual(truth);
  for (const p of live.values()) {
    const seen = new Set([p.id]);
    for (let up = p.parentId; up; up = live.get(up)!.parentId) { expect(live.has(up), `${p.name} is in a deleted area`).toBe(true); expect(seen.has(up), `${p.name} is inside itself`).toBe(false); seen.add(up); }
  }
  for (const q of lib(a).questions) expect(q.present.value ?? null, `the question shows the present ${q.field}`).toEqual(atPath(a.replica.get(q.collection as Name, q.recordId) as unknown as Rec, q.field));
  const asked = (truth.conflicts ?? []) as Rec[], kinds = new Set(asked.map((q) => (q.kind === "delete" ? "deletion" : String(q.field).split(".")[0])));
  if (process.env.SEEDS) console.log(`seed ${seed}: ${asked.length} questions, ${asked.filter((q) => q.deleted).length} closed, about ${[...kinds].join(", ")}; ${typed.length} texts, ${live.size} places`);
  expect(asked.length, "the run was too quiet to prove anything").toBeGreaterThan(5);
  const histories = new Map<string, string>();
  for (const [, id, field, value] of typed) {
    if (!histories.has(id)) histories.set(id, JSON.stringify(await a.ask(`/api/history/places/${id}`)));
    expect(histories.get(id)!.includes(`${value}"`), `${field} "${value}" can still be found`).toBe(true);
  }
});
