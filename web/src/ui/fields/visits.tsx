// Been there: one tap makes a visit, and its date and a note can be added at once. Always there, without the Edit button.
import { CalendarDays, CircleCheck, Pencil, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { replica } from "../../app";
import { date, parseDate } from "../../core/format";
import type { Library } from "../../core/library";
import { go } from "../../core/nav";
import type { Place, Visit } from "../../model.gen";
import { onlyVisited, removeRecord, setVisited } from "../../sync/edits";
import { Text, useAction } from "../pieces";
import { Box, useDraft, useRecord } from "./draft";
import { Lines } from "./text";

const iso = (d?: string) => (d && /^\d{4}-\d\d-\d\d$/.test(d) ? d : "");
/** A date as it is said, and how it was understood. */
export function DateInput({ value, set, focus, hint }: { value: string; set: (s: string) => void; focus?: boolean; /** For what lies ahead: then "Today" and "Yesterday" aren't offered. */ hint?: string }) {
  const read = parseDate(value);
  return <div className="date-input"><label><span>When</span><input value={value} autoFocus={focus} placeholder={hint ?? "summer 2015, about 2015, 14 July 2015"} autoCapitalize="off" autoCorrect="off" onChange={(e) => set(e.target.value)} /></label>
    <div className="chips">{!hint && <><button type="button" className="chip" onClick={() => set(date(parseDate("today")))}>Today</button><button type="button" className="chip" onClick={() => set(date(parseDate("yesterday")))}>Yesterday</button></>}<span className="chip calendar"><CalendarDays size={16} />Calendar<input type="date" aria-label="Calendar" value={iso(read)} onChange={(e) => set(date(e.target.value))} onClick={(e) => { try { e.currentTarget.showPicker(); } catch { /* opens by itself */ } }} /></span></div>
    {value.trim() && <p className="quiet small" role="status">{read ? (date(read).toLowerCase() === value.trim().toLowerCase() ? "" : date(read)) : "Not understood yet"}</p>}</div>;
}
export function VisitField({ place, visit, focus, close }: { place: Place; visit?: Visit; focus: boolean; close: () => void }) {
  const save = useRecord("visits", visit?.id), draft = useDraft({ when: date(visit?.date), note: visit?.note ?? "" }, (now, was) => {
    const values = (v: typeof was) => { const d = v.when.trim() ? parseDate(v.when) : null; if (d === undefined) throw new Error("The date isn't understood. For example: 2015, summer 2015, about 2015, 14 July 2015."); return { date: d, note: v.note.trim() || null }; };
    return save(values(now), values(was), { placeId: place.id }, `${place.name}: another visit`, `Visit to ${place.name}`);
  }), { value: v, set } = draft;
  return <Box label={visit ? "The visit" : "Another visit"} draft={draft} close={close} extra={visit && <button type="button" className="round small" aria-label="Remove this visit" title="Remove this visit" onClick={() => { draft.drop(); close(); void removeRecord(replica, "visits", visit.id, `${place.name}: visit removed`); }}><Trash2 size={17} /></button>}>
    <DateInput value={v.when} set={(when) => set({ ...v, when })} focus={focus} /><Lines label="A word about it" hint="A word about it" value={v.note} set={(note) => set({ ...draft.value, note })} /></Box>;
}

/** `end` stands at the other end of the first line. */
export function Visits({ lib, place, end }: { lib: Library; place: Place; end?: ReactNode }) {
  const list = lib.visitsOf(place), { busy, run, problem } = useAction(), [open, setOpen] = useState<string>(), [focus, setFocus] = useState(false), bare = onlyVisited(list), close = () => setOpen(undefined), show = (id: string) => { setFocus(true); setOpen(id); };
  const mark = () => run(async () => { const made = await setVisited(replica, lib, place, !bare); setFocus(false); setOpen(bare ? undefined : made?.ops[0].id); });      // No keyboard yet: the tap alone is enough.
  return <section className="visits"><div className="first-line"><div className="visit-head">{list.length === 0 || bare ? <button className="btn" aria-pressed={bare} disabled={busy} onClick={mark}>{bare && <CircleCheck size={16} strokeWidth={2.2} aria-hidden />}{bare ? "Visited" : "Mark as visited"}</button>
      : <span className="been"><CircleCheck size={17} strokeWidth={2.2} aria-hidden />{list.length === 1 ? "Visited" : list.length === 2 ? "Visited twice" : `Visited ${list.length} times`}</span>}
      {bare && !open && <button className="plain" onClick={() => show(list[0].id)}>When?</button>}{list.length > 0 && !open && <button className="plain" onClick={() => show("new")}>Another visit</button>}</div>{end}</div>{problem}
    {open === "new" && <VisitField place={place} focus={focus} close={close} />}
    {list.map((v) => { const trip = v.tripId ? lib.trip(v.tripId) : undefined; return open === v.id ? <VisitField key={v.id} place={place} visit={v} focus={focus} close={close} /> : !bare && <div className="visit" key={v.id}><div><b>{date(v.date) || "Some time ago"}</b>{trip && <button className="plain" onClick={() => go({ view: "trips", trip: trip.id })}>{trip.name}</button>}{v.note && <Text>{v.note}</Text>}</div>
      <button className="round small" aria-label={`Edit the visit, ${date(v.date) || "some time ago"}`} onClick={() => show(v.id)}><Pencil size={15} /></button></div>; })}</section>;
}
