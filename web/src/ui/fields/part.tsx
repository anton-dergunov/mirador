// Editing in place. A page is made of parts, and a part turns into its field where it stands.
//
// Two ways to get there, to be compared: the Edit button, which marks the parts and lists what is still empty, or a tap on
// any part at any time (Settings). The fields are the same.
import { Check, CirclePlus, Pencil } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { usePrefs } from "../../core/prefs";
import { lasting } from "../lists";

/** The place whose page is being edited. */
const now = lasting<string | undefined>(undefined);
export const edit = now.set, useEdited = now.use;
/** How many fields are open: on a narrow screen they need the map's room. */
const count = lasting(0); let fields = 0;
export const useFields = count.use;

interface Page { on: boolean; tap: boolean; opened: string[]; open: (id: string) => void; close: (id: string) => void }
const Context = createContext<Page>({ on: false, tap: false, opened: [], open: () => {}, close: () => {} });
export const usePage = () => useContext(Context);

/** Holds what is open on one page. Give it the place's id as `key`. */
export function Editable({ id, children }: { id: string; children: ReactNode }) {
  const tap = usePrefs().editing === "tap", on = useEdited() === id && !tap, [opened, set] = useState<string[]>([]);
  useEffect(() => { if (!on && !tap) set((all) => all.filter((x) => x.startsWith("own:"))); }, [on, tap]);      // Done closes the fields, and each keeps what was typed.
  return <Context value={{ on, tap, opened, open: (x) => set((all) => (all.includes(x) ? all : [...all, x])), close: (x) => set((all) => all.filter((y) => y !== x)) }}>{children}</Context>;
}
export function EditButton({ id }: { id: string }) {
  const { on, tap } = usePage();
  return tap ? null : <button className={`btn ${on ? "main" : ""}`} aria-pressed={on} onClick={() => edit(on ? undefined : id)}>{on ? <Check size={17} /> : <Pencil size={17} />}{on ? "Done" : "Edit"}</button>;
}

interface Props { id: string; label: string; empty?: boolean; className?: string; field: (close: () => void) => ReactNode; children?: ReactNode }
/** One part: as it reads, or as its field. An empty one shows nothing here; `More` offers it. */
export function Part({ id, label, empty, className = "", field, children }: Props) {
  const { on, tap, opened, open, close } = usePage(), [here, setHere] = useState(false), box = useRef<HTMLDivElement>(null), shown = opened.includes(id);
  useLayoutEffect(() => { if (shown) box.current?.scrollIntoView({ block: "nearest" }); setHere(shown); }, [shown]);
  if (shown) return <div className="field-of" ref={box}>{field(() => close(id))}</div>;
  if (empty) return null;
  if (on) return <div className={`part ${className}`}>{children}<button className="part-open" aria-label={`Edit ${label}`} onClick={() => open(id)} autoFocus={here} /></div>;
  if (!tap) return className ? <div className={className}>{children}</div> : <>{children}</>;
  const tapped = (e: MouseEvent) => { if (!(e.target as Element).closest("a, button, input, textarea") && getSelection()?.isCollapsed !== false) open(id); };
  return <div className={`part tap ${className}`} onClick={tapped}>{children}<button className="part-key" aria-label={`Edit ${label}`} onClick={() => open(id)}><Pencil size={14} /></button></div>;
}
/** What is still empty, or can be added once more. */
export function More({ items }: { items: [id: string, label: string][] }) {
  const { on, tap, opened, open } = usePage(), left = items.filter(([id]) => !opened.includes(id));
  return (on || tap) && left.length ? <div className={`more ${tap ? "quiet" : ""}`}>{left.map(([id, label]) => <button key={id} className="chip" onClick={() => open(id)}><CirclePlus size={16} />{label}</button>)}</div> : null;
}
export function useOneMoreField() { useEffect(() => { count.set(++fields); return () => count.set(--fields); }, []); }
