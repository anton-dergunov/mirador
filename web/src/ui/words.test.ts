import { expect, test } from "vitest";
import { Library } from "../core/library";
import { names, type Data } from "../sync/types";
import { by, differing, inWords } from "./words";

const lib = new Library({ ...Object.fromEntries(names.map((n) => [n, []])), places: [{ id: "n", name: "Norland" }, { id: "l", name: "Lower Lakes", parentId: "n" }] } as unknown as Data);
const say = (field: string, value: unknown) => inWords(lib, { collection: "places", field }, value);

test("values in words", () => {
  expect(say("parentId", "l")).toBe("Norland › Lower Lakes"); expect(say("parentId", null)).toBe("No area (top level)");
  expect(say("rating", 3)).toBe("★★★ (3 of 5)"); expect(say("duration", { min: 2, max: 3, unit: "h" })).toBe("2 to 3 hours");
  expect(say("season", { months: [6, 7], text: "early July" })).toBe("Jun to Jul: early July"); expect(say("facts.price", { text: "12 EUR" })).toBe("12 EUR");
  expect(say("locations", [{ label: "Old Town", lat: 1, lon: 2 }, { address: "Main St" }])).toBe("Old Town, 1, 2\nMain St"); expect(say("note", null)).toBeUndefined();
});
test("who", () => { expect(by("device:iPad", "iPad")).toBe("iPad (this device)"); expect(by("device:Phone: old", "iPad")).toBe("Phone: old"); expect(by("agent")).toBe("An agent"); });
test("the differing words", () => {
  const marks = (a: string, b: string) => differing(a, b).filter((p) => p.differs).map((p) => p.text);
  expect(marks("Go for the garden, not the rooms.", "Go for the tower, not the rooms.")).toEqual(["garden,"]);
  expect(marks("same", "same")).toEqual([]); expect(marks("a b c", "")).toEqual(["a", "b", "c"]);
  for (const [a, b] of [["one  two\nthree", "one two three"], ["", "x"], ["x y x y", "y x"]]) expect(differing(a, b).map((p) => p.text).join("")).toBe(a);
});
test("two very long texts don't fill the memory", () => { const a = "word ".repeat(30_000); expect(differing(`x ${a}`, `${a}y`).map((p) => p.text).join("")).toBe(`x ${a}`); });
