// What is offered of the details that were looked up, and what is written when they are taken. All places are invented.
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Library } from "../core/library";
import type { Place } from "../model.gen";
import { Db } from "../sync/db";
import { takeDetails } from "../sync/edits";
import { Replica } from "../sync/replica";
import { names, type Change, type Data } from "../sync/types";
import { undoOps } from "../sync/undo";
import { askFor, offers, tick, type Details, type FoundDetail } from "./details";

const data = { ...Object.fromEntries(names.map((n) => [n, []])), ...JSON.parse(readFileSync("test/sample.json", "utf8")) } as Data;
const idOf = (name: string) => data.places.find((p) => p.name === name)!.id, castle = idOf("Harbour Castle");
/** The sample with one place changed. */
const having = (id: string, fields: Partial<Place>) => { const lib = new Library({ ...data, places: data.places.map((p) => (p.id === id ? { ...p, ...fields } : p)) }, 30, 7); return { lib, place: lib.places.get(id)! }; };
const row = (kind: string, value: unknown, more: object = {}) => ({ kind, value, source: "Google", url: "https://maps.example/7", quotes: [], byModel: false, sure: true, also: [], ...more }) as FoundDetail;
const answer = (...found: FoundDetail[]): Details => ({ found, failed: [], closed: null }), spot = (lat: number, lon: number) => row("location", { lat, lon, precision: "exact", source: "Google", address: "1 Quay Road" });
const bare = { facts: undefined, duration: undefined, summary: undefined, locations: [{ lat: 60.1, lon: 5.2, precision: "exact" as const }] };

it("asks with the real area, and with a position only if it is exact", () => {
  const exact = having(castle, bare), rough = having(castle, {}); expect(askFor(exact.lib, exact.place)).toMatchObject({ names: ["Harbour Castle", "Slottet ved Havnen"], at: [60.1, 5.2] }); expect(askFor(rough.lib, rough.place).at).toBeUndefined();
  const group = data.categories.find((c) => c.builtIn === "group")!, around = { id: "around", name: "Around the harbour", parentId: idOf("Norland"), categoryIds: [group.id] }, lib = new Library({ ...data, places: [...data.places, around, { id: "inn", name: "Inn", parentId: "around" }] });
  expect(askFor(lib, lib.places.get("inn")!).area).toBe("Norland");
});
it("ticks what is certain and replaces nothing", () => {
  const { lib, place } = having(castle, { ...bare, facts: { price: { text: "12 EUR" }, access: { text: "Guided  tours only" } }, summary: "Mine." });
  const { list } = offers(lib, place, answer(row("opening", "Daily 10 to 17"), row("price", "14 EUR"), row("access", "guided tours only"), row("summary", "A fort."), row("booking", "Advised", { sure: false })));
  expect(list.map((x) => [x.row.kind, x.now, x.ticked])).toEqual([["opening", false, true], ["price", true, false], ["booking", false, false]]);
});
it("ticks nothing where two values are offered, and lets only one be taken", () => {
  const { lib, place } = having(castle, bare), { list } = offers(lib, place, answer(row("opening", "10 to 17"), row("opening", "10 to 16"), row("price", "5 EUR")));
  expect(list.map((x) => x.ticked)).toEqual([false, false, true]); const first = tick(list, ["price:2"], list[0]); expect(first).toEqual(["price:2", "opening:0"]); expect(tick(list, first, list[1])).toEqual(["price:2", "opening:1"]); expect(tick(list, first, list[0])).toEqual(["price:2"]);
});
it("doesn't offer a site again that is linked, however it was linked", () => {
  const lib = new Library({ ...data, links: [...data.links, { id: "own", placeId: castle, url: "http://www.fort.example/?utm_source=x" }] }), place = lib.places.get(castle)!;
  expect(offers(lib, place, answer(row("site", "https://fort.example/"))).list).toEqual([]); expect(offers(lib, place, answer(row("site", "https://castle.example/"))).list).toHaveLength(1);
});
it("offers an exact location for an approximate one, unless it is somewhere else", () => {
  const { lib, place } = having(castle, {}); expect(offers(lib, place, answer(spot(60.11, 5.21), row("booking", "Advised"))).list.map((x) => [x.row.kind, x.now, x.ticked])).toEqual([["location", true, false], ["booking", false, true]]);
  const other = offers(lib, place, answer(spot(61.5, 5.21), row("booking", "Advised"))); expect(other.list).toEqual([]); expect(other.away).toBeGreaterThan(100);
});
it("knows a visit of the same length", () => {
  const { lib, place } = having(castle, { ...bare, duration: { min: 2, unit: "h", byModel: true } }); expect(offers(lib, place, answer(row("duration", { min: 2, unit: "h" }))).list).toEqual([]); expect(offers(lib, place, answer(row("duration", { min: 2, max: 3, unit: "h" }))).list[0]).toMatchObject({ now: true, ticked: false });
});
it("writes everything in one change, and one Undo takes it back", async () => {
  const r = new Replica(new Db("details", { read: 60, write: 60, large: 400 })); await r.load(); const { revision: _, ...old } = data.places.find((p) => p.id === castle)! as Place & { revision?: number };
  await r.commit("sample", [{ op: "create", collection: "places", id: castle, fields: { ...old, id: undefined, locations: [{ label: "Gate", lat: 60.1, lon: 5.2, precision: "approximate" }], duration: undefined, facts: { price: { text: "12 EUR" } } } }]);
  const before = structuredClone(r.get("places", castle)) as unknown as Place, changes: Change[] = []; r.onCommit = (c) => changes.push(c);
  await takeDetails(r, castle, [row("site", "https://www.facebook.com/fort"), row("opening", "Daily 10 to 17"), row("access", "Tours only", { byModel: true, url: "https://fort.example/visit" }), row("duration", { min: 1.5, unit: "h" }, { byModel: true }), spot(60.11, 5.21)], "2026-12");
  const now = r.get("places", castle) as unknown as Place, [link] = r.data().links; expect(changes).toHaveLength(1);
  expect(now.facts).toEqual({ price: { text: "12 EUR" }, opening: { text: "Daily 10 to 17", source: "https://maps.example/7", checkedAt: "2026-12" }, access: { text: "Tours only", source: "https://fort.example/visit", checkedAt: "2026-12", byModel: true } });
  expect(now.duration).toEqual({ min: 1.5, unit: "h", byModel: true }); expect(now.locations).toEqual([{ label: "Gate", lat: 60.11, lon: 5.21, precision: "exact", source: "Google", address: "1 Quay Road" }]); expect(link).toMatchObject({ placeId: castle, kind: "social", title: "Facebook page", position: 1 });
  await r.commit("undone", undoOps(r, changes[0])); const back = r.get("places", castle) as unknown as Place; expect([back.facts, back.duration ?? undefined, back.locations]).toEqual([before.facts, before.duration, before.locations]); expect(r.data().links.filter((l) => !l.deleted)).toEqual([]);
});
