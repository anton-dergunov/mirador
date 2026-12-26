// The search on the internet, played: tests never ask the real service. All places are invented.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forget, reverse, search, searchEach, Unreachable } from "./index";

const feature = (name: string | undefined, kind: string, at: [number, number], more: object = {}) => { const [osm_key, osm_value] = kind.split(":"); return { type: "Feature", geometry: { type: "Point", coordinates: at }, properties: { osm_type: "N", osm_id: Math.round(at[0] * 1e5), osm_key, osm_value, ...(name && { name }), countrycode: "NO", country: "Norland", city: "Reed Town", ...more } }; };
const answer = (...features: object[]) => new Response(JSON.stringify({ type: "FeatureCollection", features })), asked: URL[] = [];
const play = (reply: (url: URL, n: number) => Response | Promise<Response>) => vi.stubGlobal("fetch", (url: string, { signal }: RequestInit) => new Promise((done, fail) => { signal?.addEventListener("abort", () => fail(signal.reason)); if (signal?.aborted) return fail(signal.reason); const u = new URL(url); asked.push(u); Promise.resolve(reply(u, asked.length)).then(done, fail); }));
beforeEach(() => { forget(); asked.length = 0; }); afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("reads what was found, in English, and says roughly where to look", async () => {
  play(() => answer(feature("Reed Castle", "historic:castle", [5.21234567, 60.1], { street: "Quay", housenumber: "3", state: "West" })));
  expect(await search(" reed castle ", { near: [5.23456, 60.16789] })).toEqual([{ id: "N521235", name: "Reed Castle", kind: "historic:castle", at: [5.212346, 60.1], address: "Quay 3, Reed Town", countryCode: "NO", country: "Norland", state: "West", city: "Reed Town" }]);
  expect(Object.fromEntries(asked[0].searchParams)).toMatchObject({ q: "reed castle", lang: "en", lon: "5.2", lat: "60.2" });
});
it("shows the same thing once, and leaves out what nobody looks for", async () => {
  play(() => answer(feature("Reed Castle", "tourism:attraction", [5.2, 60.1]), feature("reed castle", "landuse:residential", [5.2004, 60.1002]), feature("Reed Castle", "amenity:vending_machine", [5.3, 60.1]), feature("Reed Castle", "amenity:pub", [6, 61]), feature(undefined, "building:yes", [5.4, 60.1])));
  expect((await search("reed castle")).map((x) => x.kind)).toEqual(["tourism:attraction", "amenity:pub"]);
});
it("an address without a name is called by its address", async () => { play(() => answer(feature(undefined, "building:yes", [5.4, 60.1], { street: "Quay", housenumber: "7" }))); expect((await search("quay 7"))[0]).toMatchObject({ name: "Quay 7", address: "Quay 7, Reed Town" }); });
it("tries the shorter text when the longer one finds nothing, and asks nothing twice", async () => {
  play((url) => (url.searchParams.get("q") === "Old Mill" ? answer(feature("Old Mill", "man_made:watermill", [7.4, 61.2])) : answer()));
  for (let i = 0; i < 2; i++) expect(await search(["Old Mill, Lower Lakes", "Old Mill"])).toHaveLength(1); expect(asked).toHaveLength(2);
});
it("looks for several names of one place, the first one's results first, each once", async () => {
  const castle = feature("Reed Castle", "historic:castle", [5.2, 60.1]), bar = feature("Замок Рид", "amenity:bar", [40, 64]); let down = "";
  play((url) => { const q = url.searchParams.get("q")!; return q === down ? new Response("", { status: 400 }) : q === "Reed Castle" ? answer(castle) : q === "Замок Рид" ? answer(bar, castle) : answer(); });
  const both = () => searchEach([["Reed Castle, Озёра", "Reed Castle"], ["Замок Рид"]]);
  expect((await both()).map((x) => x.kind)).toEqual(["historic:castle", "amenity:bar"]);
  forget(); down = "Замок Рид"; expect(await both()).toHaveLength(1);
  forget(); await expect(searchEach([["Nowhere"], ["Замок Рид"]])).rejects.toThrow(Unreachable); expect(await searchEach([["Nowhere"], ["Nothing"]])).toEqual([]);
});
it("asks once more after a refusal, and then gives up without keeping it", async () => {
  vi.useFakeTimers(); let refuse = 1; play((_, n) => (n <= refuse ? new Response("", { status: 503 }) : answer(feature("Reed", "place:town", [5, 60]))));
  const first = search("reed"); await vi.advanceTimersByTimeAsync(1100); expect(await first).toHaveLength(1);
  refuse = 99; const second = search("other").catch((e) => e); await vi.advanceTimersByTimeAsync(1100); expect(await second).toBeInstanceOf(Unreachable); expect(asked).toHaveLength(4);
  refuse = 0; expect(await search("other")).toHaveLength(1);
});
it("no internet is Unreachable, and a cancelled search is neither that nor remembered", async () => {
  play(() => Promise.reject(new TypeError("offline"))); await expect(search("reed")).rejects.toBeInstanceOf(Unreachable);
  play(() => new Promise(() => {})); const stop = new AbortController(), waiting = search("reed", { signal: stop.signal }).catch((e) => e); play(() => answer(feature("Reed", "place:town", [5, 60]))); stop.abort(); expect(await search("reed")).toHaveLength(1); expect((await waiting).name).toBe("AbortError");
});
it("says what is around, without streets, and the area even where nothing is", async () => {
  play((url) => (url.searchParams.get("radius") === "0.2" && url.searchParams.get("lon") === "5" ? answer(feature("Long Road", "highway:residential", [5, 60]), feature("Reed Cafe", "amenity:cafe", [5.0001, 60])) : url.searchParams.get("radius") === "20" ? answer(feature(undefined, "building:yes", [6.1, 60], { city: "Far Town" })) : answer()));
  expect(await reverse([5, 60])).toMatchObject({ region: { city: "Reed Town" }, found: [{ name: "Reed Cafe" }] }); expect(await reverse([6, 60])).toMatchObject({ region: { city: "Far Town", countryCode: "NO" }, found: [] });
});
