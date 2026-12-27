// Pictures on several devices, with the real server: added, sent, fetched, replaced, and gone.
import "fake-indexeddb/auto";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openDB } from "idb";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Library } from "../src/core/library";
import { SCHEMA_VERSION } from "../src/model.gen";
import { Album, type Shelf } from "../src/offline/album";
import { addPlace, addRoutes, choosePicture, keepSmall, noPicture, removeRecord } from "../src/sync/edits";
import { Db } from "../src/sync/db";
import { Replica } from "../src/sync/replica";
import type { Waiting } from "../src/sync/types";
import { undo } from "../src/sync/undo";
import { Device } from "./device";
import { TestServer } from "./python";

let server: TestServer;
beforeAll(async () => { server = await new TestServer().start(); });
afterAll(() => server.remove());

const picture = (n: 192 | 512): Waiting => { const b = readFileSync(join(import.meta.dirname, `../public/icon-${n}.png`)); return { checksum: createHash("sha256").update(b).digest("hex"), data: new Uint8Array(b).buffer, type: "image/png", width: n, height: n, at: Date.now() }; };
class Memory implements Shelf {
  all = new Map<string, ArrayBuffer>();
  names = async () => [...this.all.keys()];
  put = async (c: string, a: Response) => { this.all.set(c, await a.arrayBuffer()); };
  remove = async (c: string) => { this.all.delete(c); };
}
const shelves = new Map<Device, Memory>();
/** The pictures of a device, as after opening the app: only what is stored is still known. */
function albumOf(d: Device) {
  const shelf = shelves.get(d) ?? shelves.set(d, new Memory()).get(d)!;
  return { shelf, album: new Album({ db: d.db, shelf, server: d.engine.server, token: () => d.replica.meta.token, reachable: () => true, wanted: () => new Set(d.replica.data().pictures.filter((x) => !x.deleted).map((x) => x.file)) }) };
}
const device = (name: string) => new Device(name, server).signIn(), lib = (d: Device) => new Library(d.replica.data()), place = (d: Device, id: string) => d.replica.get("places", id)!, cover = (d: Device, id: string) => lib(d).cover(place(d, id))?.file;

describe("pictures", () => {
  test("one added offline waits with its record, survives closing the app, and arrives", async () => {
    const a = await device("p1"), b = await device("p2"), one = picture(192); a.net = "off";
    const id = await addPlace(a.replica, { name: "Old Mill" }); await choosePicture(a.replica, lib(a), place(a, id), { file: one.checksum }, one); await a.sync();
    await a.reopen(); const { album, shelf } = albumOf(a); await album.load();
    expect(cover(a, id)).toBe(one.checksum); expect(album.local(one.checksum)).toMatch(/^blob:/); expect(album.size(one.checksum)).toEqual([192, 192]);
    expect(await album.goOn()).toBe(false); expect(album.getState().sending).toBe(1);
    // The record may arrive before its picture.
    a.net = "on"; await a.sync(); await b.sync(); const other = albumOf(b); expect(cover(b, id)).toBe(one.checksum); expect(await other.album.goOn()).toBe(false); expect(other.shelf.all.size).toBe(0);
    expect(await album.goOn()).toBe(true); expect(await a.db.waitingFiles()).toEqual([]); expect(album.getState()).toMatchObject({ sending: 0, held: 1, wanted: 1 }); expect(new Uint8Array(shelf.all.get(one.checksum)!)).toEqual(new Uint8Array(one.data));
    expect(await other.album.goOn()).toBe(true); expect([...other.shelf.all.keys()]).toEqual([one.checksum]); expect(other.album.size(one.checksum)).toEqual([192, 192]);
  });

  test("a lost answer: it is sent again, and stays until the server has it", async () => {
    const a = await device("p3"), one = picture(512), id = await addPlace(a.replica, { name: "Lost Mill" }); await choosePicture(a.replica, lib(a), place(a, id), { file: one.checksum }, one); await a.sync();
    const { album } = albumOf(a); a.net = "loses answers"; expect(await album.goOn()).toBe(false); expect(await a.db.waitingFiles()).toEqual([one.checksum]);
    a.net = "on"; expect(await album.goOn()).toBe(true); expect(await a.db.waitingFiles()).toEqual([]);
  });

  test("one that the server refuses stays here, and holds up nothing", async () => {
    const a = await device("p4"), good = picture(192), bad: Waiting = { ...good, checksum: createHash("sha256").update("no picture").digest("hex"), data: new TextEncoder().encode("no picture").buffer as ArrayBuffer };
    const x = await addPlace(a.replica, { name: "Bad Mill" }), y = await addPlace(a.replica, { name: "Good Mill" }); await choosePicture(a.replica, lib(a), place(a, x), { file: bad.checksum }, bad); await choosePicture(a.replica, lib(a), place(a, y), { file: good.checksum }, good); await a.sync();
    const { album } = albumOf(a); await album.goOn(); expect(await a.db.waitingFiles()).toEqual([bad.checksum]); expect(album.getState().refused[0]).toMatch(/neither a route/); expect(album.local(bad.checksum)).toBeTruthy(); expect(album.has(good.checksum)).toBe(true);
  });

  test("another one takes its place, one Undo brings the first back, and what nobody names goes", async () => {
    const a = await device("p5"), one = picture(192), two = picture(512), id = await addPlace(a.replica, { name: "New Mill" }), { album, shelf } = albumOf(a);
    await choosePicture(a.replica, lib(a), place(a, id), { file: one.checksum }, one); await a.sync(); await album.goOn();
    const change = (await choosePicture(a.replica, lib(a), place(a, id), { file: two.checksum, source: "https://a.test/", credit: "Jo" }, two))!; await a.sync(); await album.goOn();
    expect(lib(a).picturesOf(place(a, id)).map((x) => [x.file, x.source, x.credit])).toEqual([[two.checksum, "https://a.test/", "Jo"]]);
    await undo(a.replica, change); await a.sync(); expect(lib(a).picturesOf(place(a, id)).map((x) => x.file)).toEqual([one.checksum]);
    await noPicture(a.replica, lib(a), place(a, id)); await a.sync(); expect([cover(a, id), place(a, id).noPicture]).toEqual([undefined, true]); expect(lib(a).withoutPicture().some((p) => p.id === id)).toBe(false);
    await choosePicture(a.replica, lib(a), place(a, id), { file: two.checksum }); await a.sync(); expect([cover(a, id), place(a, id).noPicture ?? null]).toEqual([two.checksum, null]);
    // Other tests of this server have places with the same pictures, so only a look at this device's own list tells.
    const stray = "0".repeat(64); shelf.all.set(stray, new ArrayBuffer(1)); const again = albumOf(a); expect(await again.album.goOn().then(() => shelf.all.has(stray))).toBe(false);
  });

  test("two devices choose at the same time: no question, and both see the same", async () => {
    const a = await device("p6"), b = await device("p7"), one = picture(192), two = picture(512), id = await addPlace(a.replica, { name: "Twin Mill" }); await choosePicture(a.replica, lib(a), place(a, id), { file: "a".repeat(64) }); await a.sync(); await b.sync();
    await choosePicture(a.replica, lib(a), place(a, id), { file: one.checksum }, one); await choosePicture(b.replica, lib(b), place(b, id), { file: two.checksum }, two); await a.sync(); await b.sync(); await a.sync();
    expect(lib(a).questions.filter((q) => q.collection === "pictures")).toEqual([]); expect(cover(a, id)).toBe(cover(b, id)); expect([one.checksum, two.checksum]).toContain(cover(a, id));
  });

  test("what still has no picture, and which ones are small", async () => {
    const a = await device("p8"), size = (f: string): [number, number] => (f === "b".repeat(64) ? [320, 200] : [800, 600]);
    const land = await addPlace(a.replica, { name: "Westmark", countryCode: "FR" }), town = await addPlace(a.replica, { name: "Glass City", parentId: land }), cafe = await addPlace(a.replica, { name: "Cafe", parentId: town }), idea = await addPlace(a.replica, { name: "Idea", parentId: town, state: "proposed" });
    const names = (list: { name: string }[]) => list.map((p) => p.name).filter((n) => ["Westmark", "Glass City", "Cafe", "Idea"].includes(n));
    expect(names(lib(a).withoutPicture())).toEqual(["Westmark", "Glass City", "Cafe"]); expect(names(lib(a).withoutPicture(place(a, town)))).toEqual(["Glass City", "Cafe"]); expect(idea).toBeTruthy();
    await choosePicture(a.replica, lib(a), place(a, cafe), { file: "b".repeat(64) }); await choosePicture(a.replica, lib(a), place(a, town), { file: "c".repeat(64) });
    expect(names(lib(a).withoutPicture())).toEqual(["Westmark"]); expect(names(lib(a).smallPictures(size))).toEqual(["Cafe"]);
    await keepSmall(a.replica, place(a, cafe), lib(a).cover(place(a, cafe))!); expect(names(lib(a).smallPictures(size))).toEqual([]);
  });
});

test("a device's storage from before pictures is opened, with what waits in it", async () => {
  const name = "from-version-one", old = await openDB(name, 1, { upgrade(db) { db.createObjectStore("records"); db.createObjectStore("queue", { keyPath: "id" }); db.createObjectStore("meta"); } });
  await old.put("records", { collection: "places", record: { id: "mill", name: "Mill", revision: 3 } }, "places/mill"); await old.put("meta", 3, "cursor"); await old.put("meta", "d", "datasetId"); await old.put("meta", SCHEMA_VERSION, "schemaVersion");
  await old.put("queue", { id: "waits", seq: 1, at: "2026-12-24T10:00:00Z", message: "Mill: note", ops: [{ op: "update", collection: "places", id: "mill", fields: { note: { old: null, new: "Mine" } } }] }); old.close();
  const db = new Db(name), r = new Replica(db); await r.load(); expect(await db.waitingFiles()).toEqual([]);
  expect(r.waiting().map((c) => c.id)).toEqual(["waits"]); expect(r.get("places", "mill")).toMatchObject({ name: "Mill", note: "Mine" }); expect(r.meta.cursor).toBe(3);
});

test("route files are only fetched: the light copy, on every device, and gone with the route", async () => {
  const d = await device("r1"), token = d.replica.meta.token!, line = [0, 1, 2, 3].map((i) => `<trkpt lat="${60 + i / 100}" lon="5"><ele>${i * 100}</ele></trkpt>`).join(""), data = new TextEncoder().encode(`<gpx version="1.1" creator="invented"><trk><name>North</name><trkseg>${line}</trkseg></trk></gpx>`).buffer as ArrayBuffer, sum = createHash("sha256").update(new Uint8Array(data)).digest("hex");
  await d.engine.server.sendFile(token, sum, data); const { variants } = await d.engine.server.arrange(token, [{ checksum: sum, name: "north.gpx" }]); expect(variants).toHaveLength(1);
  const id = await addPlace(d.replica, { name: "North Way" }); await addRoutes(d.replica, id, variants); expect(place(d, id).locations?.[0]).toMatchObject({ lat: 60, lon: 5 }); await d.sync();
  // The test's server can't ask for the terrain, so the copy is only for now.
  let asked = 0; const shelf = Object.assign(new Memory(), { again: async () => [...shelf.all].filter(([, x]) => JSON.parse(new TextDecoder().decode(x)).heights !== "terrain").map(([c]) => c) }), make = () => new Album({ db: d.db, shelf, server: d.engine.server, token: () => token, reachable: () => true, wanted: () => new Set(d.replica.data().routes.filter((r) => !r.deleted).flatMap((r) => r.parts.map((p) => p.file))), fetched: (t, c) => (asked++, d.engine.server.lightRoute(t, c, 2)) });
  let album = make(); expect(await album.goOn()).toBe(true); expect(album.getState()).toMatchObject({ held: 1, wanted: 1, sending: 0 }); expect(JSON.parse(new TextDecoder().decode(shelf.all.get(sum)!))).toMatchObject({ format: 2, kind: "gpx", heights: "file", lines: [{ name: "North", up: 300 }] });
  // It is there all the same, and asked for once more when the app is opened again, until it is final.
  await album.goOn(); expect(asked).toBe(1); album = make(); await album.load(); expect(album.getState()).toMatchObject({ held: 1, wanted: 1 }); expect(await album.goOn()).toBe(true); expect(asked).toBe(2);
  shelf.all.set(sum, new TextEncoder().encode('{"heights":"terrain"}').buffer as ArrayBuffer); album = make(); await album.goOn(); expect(asked).toBe(2);
  await removeRecord(d.replica, "routes", d.replica.data().routes[0].id, "Gone");
  expect(await album.goOn()).toBe(true); expect(shelf.all.size).toBe(0);
});
