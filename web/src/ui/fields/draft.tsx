// What is being typed. It is kept when the field goes away, whichever way that happens: only Cancel gives it up.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { replica } from "../../app";
import { addRecord, editRecord } from "../../sync/edits";
import { same, type Name } from "../../sync/types";
import { useAction } from "../pieces";
import { useOneMoreField } from "./part";

export interface Draft<T> { value: T; set: (v: T) => void; keep: () => Promise<boolean>; drop: () => void; busy: boolean; problem: ReactNode }
/** `write` gets the new value and the one the field started from. If another device changed it meanwhile, saving leads to a
 *  question and not to an overwrite. It throws, with a sentence, when the value makes no sense. */
export function useDraft<T>(start: T, write: (now: T, was: T) => Promise<unknown> | undefined): Draft<T> {
  const [value, put] = useState(start), kept = useRef(start), live = useRef({ value, write }), { busy, run, problem } = useAction(); live.current.write = write;
  const keep = async () => {
    const now = live.current.value, was = kept.current; if (same(now, was)) return true;
    kept.current = now;
    const ok = await run(async () => { await live.current.write(now, was); }); if (!ok && kept.current === now) kept.current = was;
    return ok;
  };
  useEffect(() => {
    // An app in the background may be ended without a word.
    const hidden = () => { if (document.visibilityState === "hidden") void keep(); };
    document.addEventListener("visibilitychange", hidden); return () => { document.removeEventListener("visibilitychange", hidden); void keep(); };
  }, []);
  return { value, set: (v) => { live.current.value = v; put(v); }, keep, drop: () => { live.current.value = kept.current; }, busy, problem };
}

type Values = Record<string, unknown>;
/** Saves a record of its own, such as a link. A new one is made with the first save and changed by the next: a field can
 *  save more than once, because it does so whenever the app goes into the background. */
export function useRecord(collection: Name, id: string | undefined) {
  const made = useRef(id);
  return async (now: Values, was: Values, fixed: Values, added: string, name: string) => {
    if (made.current) await editRecord(replica, collection, made.current, now, name, was); else made.current = await addRecord(replica, collection, { ...fixed, ...now }, added);
  };
}

/** The frame of a field with its buttons. Escape cancels, Command or Control with Enter saves. */
export function Box<T>({ label, draft, close, children, extra, save = "Save" }: { label: string; draft: Draft<T>; close: () => void; children: ReactNode; extra?: ReactNode; save?: string }) {
  useOneMoreField();
  const done = async () => { if (await draft.keep()) close(); }, cancel = () => { draft.drop(); close(); };
  const key = (e: KeyboardEvent) => { if (e.defaultPrevented) return; if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void done(); } };
  return <form className="field" noValidate aria-label={label} onKeyDown={key} onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void done(); }}><h4>{label}</h4>{children}{draft.problem}
    <div className="field-end">{extra}<span className="gap" /><button type="button" className="btn" onClick={cancel}>Cancel</button><button className="btn main" disabled={draft.busy}>{save}</button></div></form>;
}
/** A field whose choices count at once, or that has a button of its own to keep them (`extra`). */
export function Choices({ label, close, children, extra, done = "Done" }: { label: string; close: () => void; children: ReactNode; extra?: ReactNode; done?: string }) {
  useOneMoreField();
  return <section className="field" aria-label={label} onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) close(); }}><h4>{label}</h4>{children}<div className="field-end"><span className="gap" /><button type="button" className={`btn ${extra ? "" : "main"}`} onClick={close}>{done}</button>{extra}</div></section>;
}
