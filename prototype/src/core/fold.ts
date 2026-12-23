// Folding, after Org: one level of detail for the whole list, and single headings opened or closed on top of it.
export type Level = "areas" | "names" | "short" | "all";
export const levels: Level[] = ["areas", "names", "short", "all"];
export type Folds = ReadonlyMap<string, "open" | "shut">;

/** Is this heading (an area or a category group) open? */
export const headingOpen = (level: Level, folds: Folds, id: string) => { const f = folds.get(id); return f ? f === "open" : level !== "areas"; };
/** How much a place's row shows. A row opened by hand shows everything. */
export const rowDetail = (level: Level, folds: Folds, id: string): "names" | "short" | "all" => {
  const f = folds.get(id);
  return f === "open" ? "all" : f === "shut" ? "names" : level === "areas" ? "names" : level;
};
export const toggled = (folds: Folds, id: string, open: boolean): Folds => new Map(folds).set(id, open ? "shut" : "open");
