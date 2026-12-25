// Back and the two tabs, with a small stand-in for the browser's history.
import { expect, it, vi } from "vitest";

it("Back stays within its tab", async () => {
  const trail: { state: { depth?: number } | null; hash: string }[] = [{ state: null, hash: "" }]; let at = 0, heard = () => {};
  vi.stubGlobal("location", { get hash() { return trail[at].hash; } }); vi.stubGlobal("window", {}); vi.stubGlobal("addEventListener", (_: string, f: () => void) => (heard = f));
  vi.stubGlobal("history", { get state() { return trail[at].state; }, pushState(state: never, _: string, hash: string) { trail.splice(++at, Infinity, { state, hash }); }, replaceState(state: never, _: string, hash: string) { trail[at] = { state, hash }; }, back() { at--; heard(); } });
  const { back, go, goInstead, goTab, where } = await import("./nav");
  go({ area: "a" }); go({ area: "a", place: "p" }); goTab("trips"); expect(where().view).toBe("trips");
  goTab("places"); expect(where()).toMatchObject({ area: "a", place: "p" });
  back({ area: "a" }); expect(where()).toEqual({ view: "home", area: "a" }); // and not to the trips
  back({}); expect(where()).toEqual({ view: "home" });
  go({ area: "b" }); go({ area: "b", place: "q" }); back({}); expect(where()).toEqual({ view: "home", area: "b" }); // within a tab, as ever
  go({ area: "b" }); go({ view: "add", area: "b" }); go({ view: "add", area: "b", card: true }); back({}); expect(where()).toEqual({ view: "add", area: "b" }); // from the card to the search
  go({ view: "add", area: "b", card: true }); goInstead({ place: "new" }); expect(where()).toEqual({ view: "home", place: "new" }); back({}); expect(where()).toEqual({ view: "home", area: "b" }); // and after adding, past both
  vi.unstubAllGlobals();
});
