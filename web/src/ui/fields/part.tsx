// Editing in place. A page is made of parts. The Edit button marks them and lists what is still empty, and a tapped part
// turns into its field where it stands.
import { Check, CirclePlus, Pencil, Search } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { lasting } from "../lists";

/** The place whose page is being edited. */
const now = lasting<string | undefined>(undefined);
export const edit = now.set, useEdited = now.use;
/** How many fields are open: on a narrow screen they need the map's room. */
const count = lasting(0); let fields = 0;
export const useFields = count.use;
/** A part that something outside the page asks for, such as "Set the location" on the map. */
const wanted = lasting<{ place: string; part: string } | undefined>(undefined);
export const openPart = (place: string, part: string) => wanted.set({ place, part });

interface Page { on: boolean; opened: string[]; open: (id: string) => void; close: (id: string) => void }
const Context = createContext<Page>({ on: false, opened: [], open: () => {}, close: () => {} });
export const usePage = () => useContext(Context);

/** Holds what is open on one page. Give it the place's id as `key`. */
export function Editable({ id, children }: { id: string; children: ReactNode }) {
  const on = useEdited() === id, [opened, set] = useState<string[]>([]);
  useEffect(() => { if (!on) set((all) => all.filter((x) => x.startsWith("own:"))); }, [on]);      // Done closes the fields, and each keeps what was typed.
  const ask = wanted.use(); useEffect(() => { if (ask?.place !== id) return; set((all) => (all.includes(ask.part) ? all : [...all, ask.part])); wanted.set(undefined); }, [ask, id]);
  return <Context value={{ on, opened, open: (x) => set((all) => (all.includes(x) ? all : [...all, x])), close: (x) => set((all) => all.filter((y) => y !== x)) }}>{children}</Context>;
}
/** Both states have the same size, so that the title beside it stays as it is. */
export function EditButton({ id }: { id: string }) {
  const { on } = usePage(), name = on ? "Done" : "Edit";
  return <button className={`round lined ${on ? "main" : ""}`} aria-label={name} title={name} onClick={() => edit(on ? undefined : id)}>{on ? <Check size={20} /> : <Pencil size={18} />}</button>;
}

interface Props { id: string; label: string; empty?: boolean; className?: string; field: (close: () => void) => ReactNode; children?: ReactNode }
/** One part: as it reads, or as its field. An empty one shows nothing here; `More` offers it.
 *  The mark is a button that lies over the part, so that marking it never moves the text. */
export function Part({ id, label, empty, className = "", field, children }: Props) {
  const { on, opened, open, close } = usePage(), [here, setHere] = useState(false), box = useRef<HTMLDivElement>(null), shown = opened.includes(id);
  useLayoutEffect(() => { if (shown) box.current?.scrollIntoView({ block: "nearest" }); setHere(shown); }, [shown]);
  if (shown) return <div className="field-of" ref={box}>{field(() => close(id))}</div>;
  if (empty) return null;
  if (on) return <div className={`part ${className}`}>{children}<button className="part-open" aria-label={`Edit ${label}`} onClick={() => open(id)} autoFocus={here} /></div>;
  return className ? <div className={className}>{children}</div> : <>{children}</>;
}
/** What is still empty, or can be added once more; and looking it up. */
export function More({ items }: { items: [id: string, label: string][] }) {
  const { on, opened, open } = usePage(), left = items.filter(([id]) => !opened.includes(id));
  return on && left.length ? <div className="more">{left.map(([id, label]) => <button key={id} className="chip" onClick={() => open(id)}>{id === "lookup" ? <Search size={16} /> : <CirclePlus size={16} />}{label}</button>)}</div> : null;
}
export function useOneMoreField() { useEffect(() => { count.set(++fields); return () => count.set(--fields); }, []); }
