// What is offered of the places that a page names. All of them are invented.
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Library } from "../core/library";
import { names, type Data } from "../sync/types";
import { about, chosenOf, known, suggest, textsFor, worthReading } from "./links";

const castle = { name: "Reed Castle", area: "Lower Lakes" }, mill = { name: "Old Mill", area: "" };

it("puts a single name into the field, and never over what stands there", () => {
  expect(suggest([castle], "", false)).toEqual({ fill: "Reed Castle", offer: [castle] }); expect(suggest([castle], "Reed Castle", false)).toEqual({ offer: [] });
  expect(suggest([castle], "Ten castles", false)).toEqual({ offer: [castle] });
  expect(suggest([castle], "", true)).toEqual({ offer: [castle] });      // The link has its place already.
});
it("offers several, until one of them is chosen", () => {
  expect(suggest([castle, mill], "", false)).toEqual({ offer: [castle, mill] }); expect(suggest([castle, mill], "old mill ", false)).toEqual({ offer: [] }); expect(suggest([], "", false)).toEqual({ offer: [] });
});
it("looks for a name with its area and then alone, and for the English one first", () => {
  const written = { name: "Замок Рид", area: "Озёра" };
  expect(textsFor(castle)).toEqual([["Reed Castle, Lower Lakes", "Reed Castle"]]); expect(textsFor(mill)).toEqual([["Old Mill"]]);
  expect(textsFor({ ...written, english: "Reed Castle", englishArea: "Lower Lakes" })).toEqual([["Reed Castle, Lower Lakes", "Reed Castle"], ["Замок Рид, Озёра", "Замок Рид"]]);
  expect(textsFor({ name: "Old Mill", area: "Озёра", english: "", englishArea: "Lower Lakes" })[0]).toEqual(["Old Mill, Lower Lakes", "Old Mill"]);
  expect(chosenOf([castle, mill], "reed castle ")).toBe(castle); expect(chosenOf([castle], "Reed")).toBeUndefined(); expect(chosenOf([castle], "")).toBeUndefined();
});
it("knows which ones are my places", () => {
  const lib = new Library({ ...Object.fromEntries(names.map((n) => [n, []])), ...JSON.parse(readFileSync("test/sample.json", "utf8")) } as Data, 30, 7);
  expect(known(lib, { name: "OLD MILL", area: "" })).toBe(true); expect(known(lib, castle)).toBe(false); expect(known(lib, { name: "Старая мельница", area: "", english: "Old Mill" })).toBe(true);
});
it("says why there is nothing to offer", () => {
  expect(about({ title: "A", places: [castle], why: null })).toBe(""); expect(about({ title: "", places: [], why: "x.org asks to sign in" })).toBe("The page wasn't read: x.org asks to sign in.");
  expect(about({ title: "", places: [], why: null })).toBe("The page names no place."); expect(about({ title: "Dreams ".repeat(30), places: [], why: null })).toMatch(/^The page names no place: “Dreams .{70,90}…”$/);
});
it("leaves links to maps alone", () => { expect(worthReading("https://maps.app.goo.gl/abc")).toBe(false); expect(worthReading("https://www.instagram.com/reel/abc")).toBe(true); });
