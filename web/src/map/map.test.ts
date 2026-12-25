import { afterEach, describe, expect, it, vi } from "vitest";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { serviceIds, usable } from "../core/online-map";
import { base, chooseBase, chooseStored, sourceOf } from "./base";
import { openfreemapStyle } from "./styles/openfreemap";
import { protomapsStyle, protomapsTile } from "./styles/protomaps";

// A small stand-in for OpenFreeMap's style: a raster, its vector source, land, a path, signs and names.
const ofm = (): StyleSpecification => ({ version: 8, glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  sources: { ne2_shaded: { type: "raster", tiles: ["https://x/{z}/{x}/{y}.png"] }, openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  layers: [
    { id: "background", type: "background" }, { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water" },
    { id: "road_path_pedestrian", type: "line", source: "openmaptiles", "source-layer": "transportation" },
    { id: "road_minor", type: "line", source: "openmaptiles", "source-layer": "transportation" },
    { id: "poi_r1", type: "symbol", source: "openmaptiles", "source-layer": "poi" },
    { id: "label_city", type: "symbol", source: "openmaptiles", "source-layer": "place" },
  ] as LayerSpecification[] });
const ids = (s: StyleSpecification) => s.layers.map((l) => l.id);

describe("the two online maps", () => {
  for (const [name, make] of [["Protomaps", (look: "light" | "dark" | "contrast") => protomapsStyle(look)], ["OpenFreeMap", (look: "light" | "dark" | "contrast") => openfreemapStyle(look, ofm())]] as const) {
    it(`${name}: hills under the roads, paths for walking, no signs, no glyphs`, () => {
      const s = make("light"), all = ids(s);
      expect(s.glyphs).toBeUndefined();
      expect(all).toContain("walking");
      expect(all.indexOf("shading")).toBeLessThan(all.findIndex((id) => /^(roads_tunnels|roads_minor|road_|tunnel_)/.test(id)));
      expect(all).toContain("height-labels");
      expect(s.layers.some((l) => "source-layer" in l && l["source-layer"] === "poi") || all.includes("pois")).toBe(false);
      expect(s.sources.heights).toMatchObject({ type: "raster-dem", encoding: "terrarium" });
      expect(JSON.stringify(s.layers)).not.toContain("pgf:");
    });
    it(`${name}: no hills on E-ink`, () => expect(ids(make("contrast"))).not.toContain("shading"));
  }
  it("asks Protomaps with the key, which isn't in the style", () => { expect(protomapsTile(3, 4, 2, "k-123")).toBe("https://api.protomaps.com/tiles/v4/3/4/2.mvt?key=k-123"); expect(JSON.stringify(protomapsStyle("light"))).not.toContain("key="); });
  it("reaches everything by addresses that are looked for on the device first", () => {
    for (const s of [openfreemapStyle("light", { ...ofm(), sprite: "https://tiles.openfreemap.org/sprites/x/ofm" }), protomapsStyle("light")]) expect(JSON.stringify([s.sprite, Object.values(s.sources).map((x) => ("tiles" in x ? x.tiles : "url" in x ? x.url : ""))])).not.toContain("https://");
    expect(openfreemapStyle("light", ofm()).sources.openmaptiles).toMatchObject({ sparse: true, maxzoom: 14, attribution: expect.stringContaining("OpenStreetMap") });
  });
  it("keeps height labels below the names of towns", () => { const all = ids(openfreemapStyle("light", ofm())); expect(all.indexOf("height-labels")).toBeLessThan(all.indexOf("label_city")); });
});

describe("choosing the service", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answering = (up: (url: string) => boolean) => vi.stubGlobal("fetch", vi.fn(async (url: string) => up(url) ? new Response(JSON.stringify(ofm()), { status: 200 }) : new Response("", { status: 503 })));

  it("starts with OpenFreeMap, also while Protomaps has no key", () => {
    expect(serviceIds[0]).toBe("openfreemap");
    expect(usable("protomaps")).toBe("openfreemap");
    expect(usable("protomaps", "k0")).toBe("protomaps");
  });
  it("names a source that is in the map, for every service", async () => {
    answering(() => true);
    for (const s of serviceIds) expect((await base("light", s, "k4"))?.sources).toHaveProperty(sourceOf(s));
  });
  it("takes the chosen one when it answers", async () => {
    answering(() => true);
    expect((await chooseBase("light", "protomaps", "k1"))?.used).toBe("protomaps");
  });
  it("takes the other one when the chosen one doesn't answer", async () => {
    answering((url) => !url.includes("protomaps"));
    expect((await chooseBase("dark", "protomaps", "k2"))?.used).toBe("openfreemap");
  });
  it("never offers Protomaps without a key", async () => {
    answering(() => true);
    expect(await base("contrast", "protomaps")).toBeUndefined();
  });
  it("gives nothing when neither answers, so the pins stay on plain ground", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect(await chooseBase("contrast", "openfreemap", "k3")).toBeUndefined();
  });
  it("without internet asks nobody, and draws the one that has something here", async () => {
    const get = vi.fn(); vi.stubGlobal("fetch", get); const only = (s: string) => async (x: string) => x === s;
    expect((await chooseStored("dark", "openfreemap", only("protomaps"), undefined, "k5"))?.used).toBe("protomaps"); expect((await chooseStored("dark", "protomaps", async () => false, undefined, "k5"))?.used).toBe("protomaps"); expect((await chooseStored("dark", "openfreemap", async () => false, "protomaps", "k5"))?.used).toBe("protomaps");
    expect(await chooseStored("dark", "openfreemap", only("openfreemap"))).toBeUndefined(); expect(get).not.toHaveBeenCalled();          // No style was ever kept here, and no key either.
  });
});
