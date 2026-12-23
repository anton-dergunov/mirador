import type { FeatureCollection, Point } from "geojson";
import { catalog } from "../storage/catalog";

const kinds = ["Cafe", "Museum", "Garden", "Viewpoint", "Walk", "Market", "Restaurant"];

/** 500 invented places: always the same ones, spread over the three areas and around the world. */
export function inventedPlaces(): FeatureCollection<Point, { name: string; kind: string }> {
  let seed = 20261223;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const boxes = catalog.filter((file) => file.kind === "detail").map((file) => file.bbox!);
  return {
    type: "FeatureCollection",
    features: Array.from({ length: 500 }, (_, i) => {
      const [west, south, east, north] = i < 450 ? boxes[i % boxes.length] : [-120, -35, 145, 60];
      const kind = kinds[Math.floor(random() * kinds.length)];
      return {
        type: "Feature", id: i,
        geometry: { type: "Point", coordinates: [west + random() * (east - west), south + random() * (north - south)] },
        properties: { name: `Test ${kind.toLowerCase()} ${i + 1}`, kind },
      };
    }),
  };
}
