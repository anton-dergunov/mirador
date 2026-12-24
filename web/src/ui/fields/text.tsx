// Fields for words: one line, some plain lines, and formatted text in place or large.
import { Bold, Heading, Link2, List, MapPin, Maximize2, Minimize2 } from "lucide-react";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Library } from "../../core/library";
import { PlacePicker } from "./area";
import { Box, useDraft, type Draft } from "./draft";
import type { Handle, MarkdownProps } from "./markdown";

/** If the editor can't be loaded, for example while the app is updating, plain typing still works. */
const Plain = ({ value, onChange, label, hint, focus }: MarkdownProps) => <textarea rows={6} aria-label={label} placeholder={hint} value={value} autoFocus={focus} onChange={(e) => onChange(e.target.value)} />;
const Markdown = lazy(() => import("./markdown").catch(() => ({ default: Plain })));

/** A text area that is as high as its text. */
export function Lines({ value, set, label, rows = 2, hint, focus }: { value: string; set: (s: string) => void; label: string; rows?: number; hint?: string; focus?: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const t = ref.current!; t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; }, [value]);
  return <textarea ref={ref} rows={rows} aria-label={label} placeholder={hint} value={value} autoFocus={focus} onChange={(e) => set(e.target.value)} />;
}

/** The editor with its buttons. It can be made large, and is then the same editor in a dialog, with the caret where it was. */
export function Formatted({ lib, value, set, label, hint, focus = true, end }: { lib: Library; value: string; set: (s: string) => void; label: string; hint?: string; focus?: boolean; end?: ReactNode }) {
  const handle = useRef<Handle | null>(null), box = useRef<HTMLDialogElement>(null), [large, setLarge] = useState(false), [picking, setPicking] = useState(false);
  // In place it is opened by its attribute, because show() would take the focus.
  useLayoutEffect(() => { const d = box.current!; if (d.open) d.close(); if (large) d.showModal(); else d.setAttribute("open", ""); handle.current?.focus(); }, [large]);
  useEffect(() => () => box.current?.close(), []);
  const act = (name: string, icon: ReactNode, on: () => void, pressed?: boolean) => <button type="button" className="tool" aria-label={name} title={name} aria-pressed={pressed} onMouseDown={(e) => e.preventDefault()} onClick={on}>{icon}</button>;
  return <dialog ref={box} className={`editor ${large ? "large" : ""}`} aria-label={label} onCancel={(e) => { e.preventDefault(); setLarge(false); }} onKeyDown={(e) => { if (large && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setLarge(false); } }}>
    <div className="tools">{act("Bold", <Bold size={18} />, () => handle.current?.format("bold"))}{act("List", <List size={18} />, () => handle.current?.format("list"))}{act("Heading", <Heading size={18} />, () => handle.current?.format("heading"))}{act("Link", <Link2 size={18} />, () => handle.current?.format("link"))}
      {act("Link to a place", <MapPin size={18} />, () => setPicking(!picking), picking)}<span className="gap" />{act(large ? "Small again" : "Larger", large ? <Minimize2 size={18} /> : <Maximize2 size={18} />, () => setLarge(!large))}</div>
    {picking && <PlacePicker lib={lib} choose={(p) => { handle.current?.insert(`[${p.name.replace(/[[\]]/g, "")}](place:${p.id})`); setPicking(false); }} />}
    <Suspense fallback={<div className="cm loading" />}><Markdown value={value} onChange={set} label={label} hint={hint} focus={focus} handle={handle} /></Suspense>{large && end}</dialog>;
}

export function TextField({ lib, label, start, hint, close, write }: { lib: Library; label: string; start: string; hint?: string; close: () => void; write: (now: string | null, was: string | null) => Promise<unknown> | undefined }) {
  const draft = useDraft(start, (now, was) => write(now.trim() || null, was || null));
  return <Box label={label} draft={draft} close={close}><Formatted lib={lib} value={draft.value} set={draft.set} label={label} hint={hint} end={<LargeEnd draft={draft} close={close} />} /></Box>;
}
/** The dialog covers the field's own buttons, so it has them too. */
export const LargeEnd = <T,>({ draft, close }: { draft: Draft<T>; close: () => void }) => <div className="field-end"><span className="gap" /><button type="button" className="btn" onClick={() => { draft.drop(); close(); }}>Cancel</button><button type="button" className="btn main" disabled={draft.busy} onClick={async () => { if (await draft.keep()) close(); }}>Save</button></div>;

export function LineField({ label, start, close, write, required, hint }: { label: string; start: string; close: () => void; required?: string; hint?: string; write: (now: string | null, was: string | null) => Promise<unknown> | undefined }) {
  const draft = useDraft(start, (now, was) => { const text = now.trim(); if (!text && required) throw new Error(required); return write(text || null, was || null); });
  return <Box label={label} draft={draft} close={close}><input aria-label={label} value={draft.value} placeholder={hint} autoFocus onChange={(e) => draft.set(e.target.value)} /></Box>;
}
