// The fields of a trip: when it is, its stops, days, plans and lines.
import { MapPin, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { replica } from "../../app";
import { date, parseDate } from "../../core/format";
import type { Library } from "../../core/library";
import { go } from "../../core/nav";
import { daysIn, groupsOf, type Group } from "../../core/trip";
import type { Arrival, Trip, TripItem } from "../../model.gen";
import { editRecord } from "../../sync/edits";
import { addPlan, editItem, makePlace, moveItem, removeItem, type Spot } from "../../sync/trips";
import { carry } from "../carrying";
import { ways, type Way } from "../icons";
import { aim, type TripView } from "../trip-view";
import { dayName } from "../words";
import { PlacePicker } from "./area";
import { Box, useDraft } from "./draft";
import { Lines } from "./text";
import { DateInput } from "./visits";

const nothing = (s: string) => s.trim() || null;
const Label = ({ name, children }: { name: string; children: ReactNode }) => <label><span>{name}</span>{children}</label>;
const Remove = ({ what, act }: { what: string; act: () => void }) => <button type="button" className="round small" aria-label={what} title={what} onClick={act}><Trash2 size={17} /></button>;
const readDate = (s: string) => { const d = s.trim() ? parseDate(s) : null; if (d === undefined) throw new Error("The date isn't understood. For example: 13 to 27 January 2027, June 2027, 2027."); return d; };
interface Props { lib: Library; trip: Trip; close: () => void }
interface LineProps extends Props { item: TripItem }
export const putTrip = (trip: Trip, values: Partial<Record<keyof Trip, unknown>>, was: object) => editRecord(replica, "trips", trip.id, values, trip.name, was);

export function WhenField({ trip, close, stops }: Props & { stops: boolean }) {
  const draft = useDraft({ when: date(trip.date), outcome: trip.outcome ?? "" }, (now, was) => putTrip(trip, { date: readDate(now.when), outcome: now.outcome || null }, { date: readDate(was.when), outcome: was.outcome || null })), { value: v, set } = draft;
  const Outcome = ({ id, children }: { id: string; children: ReactNode }) => <button type="button" className="chip" aria-pressed={v.outcome === id} onClick={() => set({ ...v, outcome: v.outcome === id ? "" : id })}>{children}</button>;
  return <Box label="When" draft={draft} close={close}><DateInput value={v.when} set={(when) => set({ ...v, when })} focus hint="13 to 27 January 2027, June 2027, 2027" />
    {stops && <p className="quiet small">The first day is enough: the nights of the stops say the rest.</p>}<div className="chips"><Outcome id="done">It is over</Outcome><Outcome id="dropped">It didn't happen</Outcome></div></Box>;
}

/** A stop: its name is its place's, or words. */
export function StopField({ lib, trip, item, close }: LineProps) {
  const of = (a?: Arrival | null) => ({ by: (a?.by ?? "") as Way | "", way: a?.text ?? "" }), arrival = (v: ReturnType<typeof of>) => (v.by || v.way.trim() ? { ...(v.by && { by: v.by }), ...(v.way.trim() && { text: v.way.trim() }) } : null), nights = (s: string) => { if (!s.trim()) return null; if (!/^\d{1,3}$/.test(s.trim())) throw new Error("Nights are a number."); return +s; };
  const [place, setPlace] = useState(false), draft = useDraft({ text: item.text ?? "", nights: item.nights != null ? String(item.nights) : "", date: date(item.date), note: item.note ?? "", skipped: !!item.skipped, ...of(item.arrival) }, (now, was) => {
    if (!item.placeId && !now.text.trim()) throw new Error("Where is it?"); const values = (v: typeof was) => ({ text: nothing(v.text), nights: nights(v.nights), date: readDate(v.date), note: nothing(v.note), skipped: v.skipped || null, arrival: arrival(v) });
    return editItem(replica, lib, item, values(now), values(was));
  }), { value: v, set } = draft, name = (item.placeId && lib.places.get(item.placeId)?.name) || item.text || "Stop";
  return <Box label={name} draft={draft} close={close} extra={<Remove what={`Remove ${name}`} act={() => { draft.drop(); close(); void removeItem(replica, lib, item); }} />}>
    {!item.placeId && <Label name="Where"><input value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} /></Label>}
    {!item.placeId && (place ? <PlacePicker lib={lib} hint="Which of my places is it?" choose={(p) => { draft.drop(); close(); void editItem(replica, lib, item, { placeId: p.id, text: null }); }} /> : <div className="chips"><button type="button" className="chip" onClick={() => setPlace(true)}><MapPin size={16} />One of my places</button><button type="button" className="chip" onClick={() => { carry(item.text); aim({ trip: trip.id, to: {}, stop: true, item: item.id }); go({ view: "add" }); }}>Add it to my places</button></div>)}
    <Label name="Nights"><input className="num" inputMode="numeric" value={v.nights} onChange={(e) => set({ ...v, nights: e.target.value })} /></Label>
    <h4>The way there</h4><div className="chips" role="group" aria-label="The way there">{(Object.keys(ways) as Way[]).map((w) => { const { I, name } = ways[w]; return <button type="button" key={w} className="chip" aria-pressed={v.by === w} onClick={() => set({ ...v, by: v.by === w ? "" : w })}><I size={16} />{name}</button>; })}</div>
    <input aria-label="More about the way there" placeholder="night train, 18:10" value={v.way} onChange={(e) => set({ ...v, way: e.target.value })} />
    <Label name="Fixed date, if the nights before don't say it"><input value={v.date} placeholder="21 January 2027" onChange={(e) => set({ ...v, date: e.target.value })} /></Label>
    <Lines label="Note" hint="Note: where to stay, what it is good for" value={v.note} set={(note) => set({ ...draft.value, note })} />
    <div className="chips"><button type="button" className="chip" aria-pressed={v.skipped} onClick={() => set({ ...v, skipped: !v.skipped })}>Planned, but not made</button></div></Box>;
}

const clock = /^(\d\d?)[:.](\d\d)$/, oneTime = (s: string) => { const m = clock.exec(s.trim()); if (!m || +m[1] > 23 || +m[2] > 59) throw new Error("A time looks like 9:30, or 9:30 to 11:00."); return `${m[1].padStart(2, "0")}:${m[2]}`; };
const readTime = (s: string) => { const [a, b, more] = s.trim() ? s.split(/\s*(?:–|-|to|until)\s*/) : []; if (more !== undefined) oneTime(s); return { time: a ? oneTime(a) : null, timeEnd: b ? oneTime(b) : null }; };
export const timeText = (i: TripItem) => [i.time, i.timeEnd].filter(Boolean).join(" to ");

/** Where the lines of a group stand. */
export const spotOf = (g: Group, holder: string, trip: Trip): Spot => { const parent = holder === trip.id ? undefined : holder; return g.item ? { parent: g.item.id } : { parent, ...(g.day && { day: g.day }), ...(g.kind === "ifTime" && { ifTime: true }) }; };
export const groupName = (g: Group) => (g.kind === "plain" ? "Any day" : g.kind === "ifTime" ? "If there is time" : g.kind === "choice" ? "One of these" : [g.day && dayName(g), g.item?.text ?? (g.item && timeText(g.item))].filter(Boolean).join(" · ") || "A heading");
/** Everywhere that a line can go to: each stop with its days, and the trip itself. */
function goals(lib: Library, { trip, root, stops }: TripView): { name: string; spots: { key: string; name: string; to: Spot; lines: TripItem[] }[] }[] {
  const last = stops.findLast((s) => !s.item.skipped), all = [...stops.map((s) => ({ name: s.name, holder: s.item.id, days: daysIn(trip, s, s === last) })), { name: stops.length ? "Not in a stop" : "", holder: root, days: stops.length ? 0 : daysIn(trip) }];
  return all.map(({ name, holder, days }) => { const groups = groupsOf(lib, trip, holder, days ?? 0).filter((g) => g.kind !== "choice"), bare = groups.length < 3; return { name, spots: groups.map((g) => ({ key: g.key, name: bare && g.kind === "plain" ? "The list" : groupName(g), to: spotOf(g, holder, trip), lines: g.lines })) }; });
}
export function LineItemField({ lib, view, item, close }: { lib: Library; view: TripView; item: TripItem; close: () => void }) {
  const { trip } = view, all = goals(lib, view), here = all.flatMap((g) => g.spots).find((s) => s.lines.includes(item))?.key ?? "", place = item.placeId ? lib.places.get(item.placeId) : undefined, name = place?.name ?? item.text ?? "A line";
  const draft = useDraft({ text: item.text ?? "", time: timeText(item), note: item.note ?? "", to: here }, async (now, was) => {
    if (!item.placeId && !now.text.trim()) throw new Error("There is nothing in it."); const values = (v: typeof was) => ({ text: nothing(v.text), note: nothing(v.note), ...readTime(v.time) }), a = values(now), b = values(was);
    if (JSON.stringify(a) !== JSON.stringify(b)) await editItem(replica, lib, item, a, b); const to = all.flatMap((g) => g.spots).find((s) => s.key === now.to); if (now.to !== was.to && to) await moveItem(replica, lib, trip, item, to.to, "end");
  }), { value: v, set } = draft, [picking, pick] = useState(false);
  const become = () => { draft.drop(); carry(item.text); aim({ trip: trip.id, to: {}, item: item.id }); go({ view: "add" }); };
  return <Box label={name} draft={draft} close={close} extra={<Remove what={`Remove ${name} from the trip`} act={() => { draft.drop(); close(); void removeItem(replica, lib, item); }} />}>
    {all.flatMap((g) => g.spots).length > 1 && <Label name="Move to"><select value={v.to} onChange={(e) => set({ ...v, to: e.target.value })}>{!here && <option value="">Where it is</option>}{all.map((g, i) => (g.name ? <optgroup key={i} label={g.name}>{g.spots.map((s) => <option key={s.key} value={s.key}>{s.name === "The list" ? g.name : s.name}</option>)}</optgroup> : g.spots.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)))}</select></Label>}
    <Label name={place ? "A word about it" : "What it is"}><input value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} /></Label><Label name="Time"><input value={v.time} placeholder="9:30 to 11:00" onChange={(e) => set({ ...v, time: e.target.value })} /></Label>
    <Lines label="Note" hint="Note" value={v.note} set={(note) => set({ ...draft.value, note })} />
    {!place && (picking ? <PlacePicker lib={lib} hint="Which of my places is it?" choose={(p) => { draft.drop(); close(); void makePlace(replica, lib, item, p.id); }} /> : <div className="chips"><button type="button" className="chip" onClick={() => pick(true)}><MapPin size={16} />One of my places</button><button type="button" className="chip" onClick={become}>Add it to my places</button></div>)}</Box>;
}
/** The words of a day or of a heading. Without them its lines stay. */
export function DayField({ lib, item, close }: LineProps) {
  const draft = useDraft({ text: item.text ?? "", note: item.note ?? "", days: String(item.days ?? 1) }, (now, was) => {
    const values = (v: typeof was) => { if (!/^\d{1,2}$/.test(v.days) || +v.days < 1) throw new Error("How many days is a number."); return { text: nothing(v.text), note: nothing(v.note), ...(item.day && { days: +v.days > 1 ? +v.days : null }) }; };
    if (!item.day && !now.text.trim() && !item.time) throw new Error("A heading needs a text."); return editItem(replica, lib, item, values(now), values(was));
  }), { value: v, set } = draft, name = item.day ? `Day ${item.day}` : "Heading";
  return <Box label={name} draft={draft} close={close} extra={<Remove what={`Remove ${name}, and keep its lines`} act={() => { draft.drop(); close(); void removeItem(replica, lib, item); }} />}>
    <Label name={item.day ? "A word about the day" : "Text"}><input value={v.text} onChange={(e) => set({ ...v, text: e.target.value })} /></Label>{item.day && <Label name="How many days"><input className="num" inputMode="numeric" value={v.days} onChange={(e) => set({ ...v, days: e.target.value })} /></Label>}<Lines label="Note" hint="Note" value={v.note} set={(note) => set({ ...draft.value, note })} /></Box>;
}
/** One of several plans: its name and a note. Without one it makes a new plan, beside what is there. */
export function PlanField({ lib, trip, close, plan, made }: Props & { plan?: TripItem; made?: (id: string) => void }) {
  const draft = useDraft({ text: plan ? (plan.text ?? "") : "", note: plan?.note ?? "" }, async (now, was) => {
    if (!now.text.trim()) throw new Error("It needs a name. For example: by train."); if (plan) return editItem(replica, lib, plan, { text: nothing(now.text), note: nothing(now.note) }, { text: nothing(was.text), note: nothing(was.note) }); made?.(await addPlan(replica, lib, trip, now.text.trim()));
  }), { value: v, set } = draft;
  return <Box label={plan ? "This plan" : "Another plan"} draft={draft} close={close} save={plan ? "Save" : "Add"}><Label name="Name"><input value={v.text} autoFocus={!plan} placeholder="Five days, by car" onChange={(e) => set({ ...v, text: e.target.value })} /></Label>{plan && <Lines label="Note" hint="Note" value={v.note} set={(note) => set({ ...draft.value, note })} />}</Box>;
}
