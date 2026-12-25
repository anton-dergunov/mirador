// What the map shows of an area (D77), and which border it highlights. One rule: its places; without any, its own border; then its
// own location; then the same for the area above it.
import type { Place } from "../model.gen";
import type { Library } from "./library";
import type { Frame } from "./mainland";

type At = [lon: number, lat: number];
/** Places to show with a margin, a box to show whole, or a spot to be in the middle. */
export type View = { places: At[] } | { box: Frame } | { at: At };
/** The highlighted area: a country by its code, or one with a border of its own. */
export type Land = { code: string } | { place: Place };

const boxOf = (polygons: number[][][][]): Frame => polygons.flatMap((p) => p[0]).reduce<Frame>((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
/** The box of an area's border; that of a country is its main part. */
export const borderBox = (p: Place, frames: Record<string, number[]>): Frame | undefined => (p.border?.polygons.length ? boxOf(p.border.polygons) : p.countryCode ? (frames[p.countryCode] as Frame | undefined) : undefined);
const upwards = (lib: Library, area: Place) => [area, ...lib.path(area).toReversed()];

/** `shown` are the places of the page: a filter may leave none of them. */
export function viewOf(lib: Library, area: Place | undefined, shown: Place[], frames: Record<string, number[]>): View | undefined {
  const located = (list: Place[]) => { const all = list.flatMap((p) => { const at = lib.at(p); return at ? [at] : []; }); return all.length ? all : undefined; }, own = located(shown); if (own) return { places: own };
  for (const x of area ? upwards(lib, area) : []) {
    const places = x === area ? undefined : located(lib.below(x.id)); if (places) return { places };
    const box = borderBox(x, frames); if (box) return { box }; const at = lib.at(x); if (at) return { at };
  }
}
/** The nearest area with a border, from the open one upwards. A town or a single spot without one has no highlight: the whole
 *  country in light would say nothing about it. Regions and groups pass on to what they lie in. */
export function landOf(lib: Library, area: Place | undefined): Land | undefined {
  for (const x of area ? upwards(lib, area) : []) {
    if (x.border?.polygons.length) return { place: x }; if (x.countryCode) return { code: x.countryCode };
    const kind = lib.category(x)?.builtIn; if (kind === "city" || (!kind && lib.at(x))) return;
  }
}
