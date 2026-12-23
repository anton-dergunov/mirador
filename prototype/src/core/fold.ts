// Folding: a list starts open or shut as a whole, and single headings are opened or closed on top of it.
export interface Folds { open: boolean; except: ReadonlySet<string> }
export const allOpen: Folds = { open: true, except: new Set() };
export const allShut: Folds = { open: false, except: new Set() };
export const isOpen = (f: Folds, id: string) => f.open !== f.except.has(id);
export function toggled(f: Folds, id: string): Folds {
  const except = new Set(f.except);
  if (!except.delete(id)) except.add(id);
  return { ...f, except };
}
