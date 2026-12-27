// What a found place is and where it belongs. The places are the invented sample.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { names, type Data } from "../sync/types";
import { already, guessArea, guessCategory, searchNear } from "./guess";
import { meaningOf } from "./kinds";
import { Library } from "./library";

const data = { ...Object.fromEntries(names.map((n) => [n, []])), ...JSON.parse(readFileSync("test/sample.json", "utf8")) } as Data, lib = new Library(data, 30, 7), named = (n: string) => [...lib.places.values()].find((p) => p.name === n)!;
const is = (kind: string, name = "Something") => guessCategory(lib, { kind, name })?.name;

it("knows the category from the type", () => {
  expect(["historic:castle", "tourism:museum", "leisure:park", "natural:waterfall", "natural:peak", "amenity:cafe", "amenity:theatre", "route:hiking", "place:country", "place:town", "place:state"].map((k) => is(k)))
    .toEqual(["Castles & palaces", "Museums & galleries", "Gardens & parks", "Landscapes & natural landmarks", "Landscapes & natural landmarks", "Cafes", "Theatres & shows", "Walks", "Country", "City or town", "Region"]);
});
it("asks the name when the type says little", () => { expect([is("tourism:attraction", "Reed Castle"), is("landuse:residential", "Reed Fortress"), is("building:yes", "Musée du Verre"), is("place:locality", "The Hanging Garden")]).toEqual(["Castles & palaces", "Castles & palaces", "Museums & galleries", "Gardens & parks"]); });
it("tells motorcycles, cars and bicycles apart", () => { expect(["Motorcycle routes", "Motorbike tours", "Car routes", "Cycling routes", "Card shops", "Walks"].map(meaningOf)).toEqual(["motorcycle", "motorcycle", "car", "cycling", "shop", "walk"]); });
it("says nothing where nothing is certain, or the category isn't there", () => { expect([is("building:yes", "Number Nine"), is("railway:station", "Castle"), is("amenity:pub"), is("amenity:cinema"), is("shop:books")]).toEqual([undefined, undefined, undefined, undefined, undefined]); });

describe("the area", () => {
  const at = (lon: number, lat: number, more: object = {}) => ({ at: [lon, lat] as [number, number], countryCode: "NO", country: "Norway", ...more }), guess = (x: Parameters<typeof guessArea>[1], open?: string) => { const g = guessArea(lib, x, open ? named(open) : undefined); return [g.area?.name, g.others.map((p) => p.name)]; };
  it("is where my nearest places are", () => { expect(guess(at(5.2, 60.1))).toEqual(["Capital & Nearby", ["Norland"]]); expect(guess(at(7.5, 61.2), "Norland")).toEqual(["Lower Lakes", ["Norland"]]); });
  it("is the city's or region's when it has one", () => { expect(guess(at(9, 65, { city: "Sorkyst" }))[0]).toBe("Sørkyst"); expect(guess(at(9, 65, { city: "Elsewhere", state: "Lower Lakes" }))[0]).toBe("Lower Lakes"); });
  it("stays the open one in the same country, and offers the other", () => expect(guess(at(7.5, 61.2), "Capital & Nearby")).toEqual(["Capital & Nearby", ["Lower Lakes", "Norland"]]));
  it("leaves the open one when the place names another of my areas, and still offers it", () => { expect(guess(at(9, 65, { city: "Elsewhere", state: "Lower Lakes" }), "Capital & Nearby")).toEqual(["Lower Lakes", ["Norland", "Capital & Nearby"]]); expect(guess(at(9, 65, { state: "Norland" }), "Capital & Nearby")[0]).toBe("Capital & Nearby"); });
  it("leaves the open one for another country", () => expect(guess({ at: [15, 62], countryCode: "SE" }, "Capital & Nearby")).toEqual(["Osterland", []]));
  it("is the country when nothing is near", () => expect(guess(at(25, 70))).toEqual(["Norland", []]));
  it("stays in an area that belongs to no country", () => expect(guess(at(25, 70), "Cruise to the far south")[0]).toBe("Cruise to the far south"));
  it("offers a country that isn't there yet", () => { expect(guessArea(lib, { at: [2, 48], countryCode: "FR", country: "France" }, named("Norland"))).toEqual({ others: [named("Norland")], country: { name: "France", countryCode: "FR" } }); });
  it("of a country is none", () => expect(guessArea(lib, { at: [2, 48], countryCode: "FR", country: "France", kind: "place:country" }, named("Norland"))).toEqual({ others: [] }));
});
it("recognizes a place that is there already", () => {
  const found = (name: string, lon: number, lat: number, kind = "historic:castle") => already(lib, { id: "x", name, kind, at: [lon, lat], countryCode: "NO" })?.name;
  expect(found("harbour castle", 5.2005, 60.1005)).toBe("Harbour Castle"); expect(found("Harbour Castle", 5.3, 60.1)).toBeUndefined(); expect(found("Other", 5.2, 60.1)).toBeUndefined(); expect(found("Norway", 0, 0, "place:country")).toBe("Norland");
});
it("searches near me only when I am in the open area", () => {
  const capital = named("Capital & Nearby"); expect(searchNear(lib)).toBeUndefined(); expect(searchNear(lib, undefined, [1, 2])).toEqual([1, 2]); expect(searchNear(lib, capital, [5.3, 60.2])).toEqual([5.3, 60.2]);
  expect(searchNear(lib, capital, [15, 40])![1]).toBeCloseTo(60.1, 0); expect(searchNear(lib, named("Osterland"))).toBeDefined();
});
