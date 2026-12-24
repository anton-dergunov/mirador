// The border between text and map. What is kept is the share of the screen for the first of the two:
// the text's width when they are side by side, the map's height when the map is above. Each has its own.
export type Way = "wide" | "narrow";
export type Split = Partial<Record<Way, number>>;

/** Room that each side keeps, in pixels. On a phone the header is above the map, so the text's part includes it. */
const LEAST: Record<Way, { first: number; second: number }> = { wide: { first: 300, second: 200 }, narrow: { first: 120, second: 280 } };
/** Where the border is until it is moved, roughly; the exact sizes are in app.css. Only for screen readers and the arrow keys. */
export const START: Record<Way, number> = { wide: 0.44, narrow: 0.34 };

/** The share for a border dragged to `at` pixels, on a screen of `size` pixels, with room left on both sides. */
export function shareAt(way: Way, at: number, size: number): number {
  const { first, second } = LEAST[way];
  if (size <= first + second) return START[way];
  return Math.min(size - second, Math.max(first, at)) / size;
}
/** A remembered share as a size for the grid. A window made smaller later still leaves both sides their room. */
export const track = (way: Way, share: number | undefined) => typeof share === "number" && share > 0 && share < 1
  ? `clamp(${LEAST[way].first}px, ${+(share * 100).toFixed(2)}%, 100% - ${LEAST[way].second}px)` : undefined;
