// The fields of a place that aren't plain text: categories, areas, links, locations, season, numbers, practical details.
import { ArrowDown, ArrowUp, Check, LocateFixed, MapPin, Trash2, X } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { replica } from "../../app";
import { searchNear } from "../../core/guess";
import { myPosition, usePosition } from "../../core/position";
import { date, parseDate } from "../../core/format";
import type { Library } from "../../core/library";
import { parseSpot } from "../../core/spot";
import { SOURCE, type Found } from "../../lookup";
import type { Category, Fact, Link, Location, Page, Place, Season } from "../../model.gen";
import { atEnd, editRecord, moveOps, removeRecord } from "../../sync/edits";
import type { Name } from "../../sync/types";
import { FinderField, FoundList, Status, useFinder } from "../finder";
import { CategoryIcon, linkIcon, linkKind } from "../icons";
import { Sheet } from "../lists";
import { atOf, spotOf, startPlacing, usePicking, type At } from "../picking";
import { useAction } from "../pieces";
import { AreaPicker } from "./area";
import { Box, Choices, useDraft, useRecord } from "./draft";
import { Formatted, LargeEnd, Lines } from "./text";

export interface FieldProps { lib: Library; place: Place; close: () => void }
/** Writes one field of a place, against the value that its field started from. */
export const put = (p: Place, field: keyof Place, now: unknown, was: unknown) => editRecord(replica, "places", p.id, { [field]: now }, p.name, { [field]: was });
const nothing = (s: string) => s.trim() || null;
const Remove = ({ what, act }: { what: string; act: () => void }) => <button type="button" className="round small" aria-label={`Remove ${what}`} title={`Remove ${what}`} onClick={act}><Trash2 size={17} /></button>;
const Label = ({ name, children }: { name: string; children: ReactNode }) => <label><span>{name}</span>{children}</label>;
/** One of a few, as buttons. */
export const Seg = <T extends string>({ label, value, all, set }: { label: string; value: T; all: [T, string][]; set: (v: T) => void }) => <div className="seg" role="group" aria-label={label}>{all.map(([id, name]) => <button type="button" key={id} aria-pressed={value === id} onClick={() => set(id)}>{name}</button>)}</div>;

// ---- what it is
/** Every category as a button, by broad group. */
export const CategoryChips = ({ lib, on, tap, not = () => false }: { lib: Library; on: (id: string) => boolean; tap: (id: string) => void; not?: (c: Category) => boolean }) => { const all = [...lib.categories.values()].filter((c) => !not(c)); return <>{[...new Set(all.map((c) => c.group))].map((g) => <div key={g} className="of-group"><small>{g}</small><div className="chips">{all.filter((c) => c.group === g).map((c) => <button type="button" key={c.id} className="chip" aria-pressed={on(c.id)} onClick={() => tap(c.id)}><CategoryIcon category={c} size={16} />{c.name}</button>)}</div></div>)}</>; };
export function CategoriesField({ lib, place, close }: FieldProps) {
  const { run, problem } = useAction(), chosen = (place.categoryIds ?? []).filter((id) => lib.categories.has(id)), set = (ids: string[]) => run(() => editRecord(replica, "places", place.id, { categoryIds: ids }, place.name));
  return <Choices label="Categories" close={close}>
    {chosen.length > 0 && <ul className="chosen">{chosen.map((id, i) => { const c = lib.categories.get(id)!; return <li key={id}><CategoryIcon category={c} size={17} /><b>{c.name}</b>{i === 0 ? <small>main</small> : <button type="button" className="plain" onClick={() => set([id, ...chosen.filter((x) => x !== id)])}>Make it the main one</button>}
      <button type="button" className="round small" aria-label={`Remove ${c.name}`} onClick={() => set(chosen.filter((x) => x !== id))}><X size={17} /></button></li>; })}</ul>}
    <CategoryChips lib={lib} on={(id) => chosen.includes(id)} tap={(id) => set(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id])} />{problem}</Choices>;
}

// ---- where it is listed
const inside = (lib: Library, p: Place) => (x: Place) => x === p || lib.path(x).includes(p);
/** Moves a place to another area: opened from beside the path that says where it is. */
export function MoveSheet({ lib, place, close }: FieldProps) {
  const { run, problem } = useAction();
  return <Sheet title={`Move ${place.name} to`} close={close}><AreaPicker lib={lib} value={place.parentId} not={inside(lib, place)} choose={(id) => id === (place.parentId ?? null) ? close() : void run(() => editRecord(replica, "places", place.id, { parentId: id, alsoIn: (place.alsoIn ?? []).filter((x) => x !== id), position: (id !== null && place.alsoPositions?.[id]) || null }, place.name)).then((ok) => ok && close())} />{problem}</Sheet>;
}
export function AlsoInField({ lib, place, close }: FieldProps) {
  const { run, problem } = useAction(), also = (place.alsoIn ?? []).flatMap((id) => lib.places.get(id) ?? []), set = (ids: string[]) => run(() => editRecord(replica, "places", place.id, { alsoIn: ids }, place.name)), within = inside(lib, place);
  return <Choices label="Also shown in" close={close}>{also.length > 0 && <ul className="chosen">{also.map((p) => <li key={p.id}><b>{p.name}</b><button type="button" className="round small" aria-label={`Remove ${p.name}`} onClick={() => set(also.filter((x) => x !== p).map((x) => x.id))}><X size={17} /></button></li>)}</ul>}
    <AreaPicker lib={lib} top={false} not={(x) => within(x) || x.id === place.parentId || also.includes(x)} choose={(id) => id && set([...also.map((x) => x.id), id])} />{problem}</Choices>;
}

// ---- links
type Kind = NonNullable<Link["kind"]>;
const known: [RegExp, Kind][] = [[/(^|\.)(instagram|tiktok|facebook|threads|pinterest)\./, "social"], [/(^|\.)(youtube|vimeo)\.|^youtu\.be$/, "video"], [/^maps\.|^goo\.gl$|\.goo\.gl$|openstreetmap\.org$/, "map"], [/(^|\.)(booking|getyourguide|viator|eventbrite|ticketmaster)\./, "booking"], [/wikipedia\.org$|(^|\.)(guardian|nytimes|bbc|timeout|atlasobscura|medium|substack)\./, "article"]];
/** What a link most likely is, from its address. */
export function kindOf(url: string): Kind { try { const u = new URL(url), host = u.hostname.replace(/^www\./, ""); return /^google\./.test(host) && u.pathname.startsWith("/maps") ? "map" : (known.find(([r]) => r.test(host))?.[1] ?? "other"); } catch { return "other"; } }
export const asAddress = (s: string) => { const text = s.trim(), url = /^https?:\/\//i.test(text) ? text.replace(/^https?/i, (x) => x.toLowerCase()) : `https://${text}`; try { return new URL(url).hostname.includes(".") && !/\s/.test(text) ? url : undefined; } catch { return undefined; } };
/** Moves something within its list, one step at a time. `peers` are those of the list that stand together with it. */
function Order({ collection, list, peers = list, id, message }: { collection: Name; list: { id: string; position?: number }[]; peers?: { id: string }[]; id: string; message: string }) {
  const at = peers.findIndex((x) => x.id === id), where = (x: string) => list.findIndex((y) => y.id === x), move = (by: number) => void replica.commit(message, moveOps(collection, list, id, where(peers[at + by].id) - where(id)));
  return peers.length > 1 ? <><button type="button" className="round small" aria-label="Move up" disabled={at <= 0} onClick={() => move(-1)}><ArrowUp size={17} /></button><button type="button" className="round small" aria-label="Move down" disabled={at === peers.length - 1} onClick={() => move(1)}><ArrowDown size={17} /></button></> : null;
}
export function LinkField({ lib, place, close, link }: FieldProps & { link?: Link }) {
  const start = { url: link?.url ?? "", title: link?.title ?? "", kind: (link?.kind ?? "other") as Kind, note: link?.note ?? "", categoryId: link?.categoryId ?? "" }, [sure, setSure] = useState(!!link?.kind), all = lib.linksOf(place.id), save = useRecord("links", link?.id), left = lib.linksLeft(place.id), peers = link && (left.includes(link) ? left : lib.linksAbout(place.id, link.categoryId ?? undefined));
  const values = (v: typeof start) => ({ url: v.url, title: nothing(v.title), kind: v.kind === "other" ? null : v.kind, note: nothing(v.note), categoryId: v.categoryId || null });
  const draft = useDraft(start, (now, was) => {
    const url = asAddress(now.url); if (!url) throw new Error("This isn't a web address."); const next = values({ ...now, url });
    return save(next, values(was), { placeId: place.id, position: atEnd(all) }, `${place.name}: link added`, `${place.name}, link`);
  }), { value: v, set } = draft, name = `${place.name}, link: order`;
  return <Box label={link ? "Link" : "New link"} draft={draft} close={close} extra={link && <><Order collection="links" list={all} peers={peers} id={link.id} message={name} /><Remove what="link" act={() => { draft.drop(); close(); void removeRecord(replica, "links", link.id, `${place.name}: link removed`); }} /></>}>
    <Label name="Address"><input type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" autoFocus={!link} value={v.url} onChange={(e) => set({ ...v, url: e.target.value, kind: sure ? v.kind : kindOf(asAddress(e.target.value) ?? "") })} /></Label>
    <Label name="Title"><input value={v.title} onChange={(e) => set({ ...v, title: e.target.value })} /></Label>
    <div className="chips" role="group" aria-label="Kind">{(Object.keys(linkKind) as Kind[]).map((k) => { const I = linkIcon[k]; return <button type="button" key={k} className="chip" aria-pressed={v.kind === k} onClick={() => { setSure(true); set({ ...v, kind: k }); }}><I size={16} />{linkKind[k]}</button>; })}</div>
    <Label name="A word about it"><input value={v.note} onChange={(e) => set({ ...v, note: e.target.value })} /></Label>
    {(lib.holds(place) || v.categoryId) && <Label name="About one category"><select value={v.categoryId} onChange={(e) => set({ ...v, categoryId: e.target.value })}><option value="">The whole area</option>{[...lib.categories.values()].filter((c) => !c.builtIn).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Label>}</Box>;
}

// ---- longer texts
export function PageField({ lib, place, close, page }: FieldProps & { page?: Page }) {
  const all = lib.pagesOf(place.id), save = useRecord("pages", page?.id), draft = useDraft({ title: page?.title ?? "", body: page?.body ?? "" }, (now, was) => {
    const title = now.title.trim() || now.body.trim().split("\n")[0].replace(/^#+\s*/, "").slice(0, 60); if (!title) throw new Error("It needs a title or a text.");
    return save({ title, body: now.body.trim() }, { ...was }, { placeId: place.id, position: atEnd(all) }, `${place.name}: ${title} added`, `${place.name}, ${title}`);
  }), { value: v, set } = draft;
  return <Box label={page ? "Text" : "New text"} draft={draft} close={close} extra={page && <><Order collection="pages" list={all} id={page.id} message={`${place.name}, texts: order`} /><Remove what="text" act={() => { draft.drop(); close(); void removeRecord(replica, "pages", page.id, `${place.name}: ${page.title} removed`); }} /></>}>
    <Label name="Title"><input value={v.title} autoFocus={!page} onChange={(e) => set({ ...v, title: e.target.value })} /></Label><Formatted lib={lib} label="Text" value={v.body} focus={!!page} set={(body) => set({ ...draft.value, body })} hint="A timetable, a plan, anything longer" end={<LargeEnd draft={draft} close={close} />} /></Box>;
}

// ---- where it is
const shown = (l?: Location) => (l?.lat != null && l.lon != null ? spotOf([l.lon, l.lat]) : "");
/** A location: found by its name, picked on the map, taken from the device, or read from what is pasted. Numbers are never shown.
 *  Without a position yet, it starts looking for the place itself. */
export function LocationField({ lib, place, close, index }: FieldProps & { index?: number }) {
  const all = place.locations ?? [], present = index === undefined ? undefined : all[index], { busy, run, problem } = useAction(), kept = useRef({ all, index: index ?? all.length }), me = usePosition()?.at;
  const draft = useDraft({ at: shown(present), label: present?.label ?? "", address: present?.address ?? "", rough: present?.precision === "approximate", source: present?.source ?? "" }, (now) => {
    const at = atOf(now.at), next: Location = { ...(nothing(now.label) && { label: now.label.trim() }), ...(nothing(now.address) && { address: now.address.trim() }), ...(at && { lat: at[1], lon: at[0], precision: now.rough ? "approximate" : "exact", ...(now.source && { source: now.source }) }) };
    if (!Object.keys(next).length) throw new Error("It has no position yet. Choose what was found, or pick it on the map.");
    const { all: was, index: i } = kept.current; kept.current = { all: [...was.slice(0, i), next, ...was.slice(i + 1)], index: i };
    return put(place, "locations", kept.current.all, was);
  }), { value: v, set } = draft, change = (list: Location[], what: string) => { draft.drop(); close(); void replica.commit(`${place.name}: ${what}`, [{ op: "update", collection: "places", id: place.id, fields: { locations: { old: all, new: list.length ? list : null } } }]); };

  const start = present?.lat != null ? "" : lib.named(place), [text, type] = useState(start), near = useMemo(() => searchNear(lib, place.parentId ? lib.places.get(place.parentId) : undefined, me), [lib, place, me]);
  const looked = useFinder(text, { near, or: text === start ? place.name : undefined }), results = useMemo(() => looked.found.slice(0, 5), [looked.found]), [said, say] = useState(present?.lat != null ? "as it was" : ""), [chosen, mark] = useState<Found>(), [onView, view] = useState<{ at: At; of: Found[] }>(), at = atOf(v.at);
  const move = (to: At, words: string, more: Partial<typeof v> = {}, byMap = false) => { say(words); mark(undefined); if (!byMap) view({ at: to, of: results }); set({ ...draft.value, at: spotOf(to), source: "", ...more }); };
  const take = (f: Found) => { move(f.at, f.name, { source: SOURCE, rough: false, ...(!draft.value.address.trim() && f.address && { address: f.address }) }); mark(f); };
  const write = (t: string) => { type(t); const spot = parseSpot(t); if (spot) move([spot.lon, spot.lat], spot.name ?? "as pasted", { rough: false }); };
  usePicking({ results, at, shown: onView, set: (to) => move(to, "a spot on the map", { rough: false }, true), choose: take });
  return <Box label={index === undefined ? "New location" : "Location"} draft={draft} close={close} extra={present && <>{index! > 0 && <button type="button" className="plain" onClick={() => change([present, ...all.filter((l) => l !== present)], "main location")}>Make it the main one</button>}<Remove what="location" act={() => change(all.filter((l) => l !== present), "location removed")} /></>}>
    <FinderField label="Find it" hint="Name, address, or a link from a map" text={text} set={write} focus={!present} /><FoundList lib={lib} found={results} chosen={chosen?.id} choose={take} /><Status looked={looked} text={text} />
    <div className="chips"><button type="button" className="chip" onClick={() => startPlacing(at)}><MapPin size={16} />Pick on the map</button><button type="button" className="chip" disabled={busy} onClick={() => run(async () => { const p = await myPosition(); move([p.lon, p.lat], "where you are", { rough: false }); })}><LocateFixed size={16} />{busy ? "Looking…" : "Where I am now"}</button>
      {at && <button type="button" className="chip" aria-pressed={v.rough} onClick={() => set({ ...v, rough: !v.rough })}>{v.rough && <Check size={15} />}Only approximate</button>}</div>{problem}
    {at && <p className="spot-is"><MapPin size={17} /><span>On the map: {said}</span><button type="button" className="round small" aria-label="Take the position away" title="Take the position away" onClick={() => { mark(undefined); set({ ...v, at: "", source: "" }); }}><X size={17} /></button></p>}
    <Label name="Which one, if there are several"><input value={v.label} placeholder="Old Town" onChange={(e) => set({ ...v, label: e.target.value })} /></Label><Label name="Address"><input value={v.address} onChange={(e) => set({ ...v, address: e.target.value })} /></Label></Box>;
}

// ---- when, how long, how far
const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function SeasonField({ lib, place, close }: FieldProps) {
  const from = !place.season ? lib.season(place)?.from : undefined, draft = useDraft({ months: place.season?.months ?? [], text: place.season?.text ?? "" }, (now, was) => {
    const make = (v: typeof was): Season | null => (v.months.length || v.text.trim() ? { ...(v.months.length && { months: v.months }), ...(v.text.trim() && { text: v.text.trim() }) } : null); return put(place, "season", make(now), make(was));
  }), { value: v, set } = draft;
  return <Box label="Season" draft={draft} close={close}>{from && <p className="quiet small">Without one of its own it has the season of {from.name}.</p>}<div className="months" role="group" aria-label="Months">{monthNames.map((m, i) => { const on = v.months.includes(i + 1); return <button type="button" key={m} className="chip" aria-pressed={on} onClick={() => set({ ...v, months: on ? v.months.filter((x) => x !== i + 1) : [...v.months, i + 1].sort((a, b) => a - b) })}>{m}</button>; })}</div>
    <Label name="In words"><input value={v.text} placeholder="peak in early July" onChange={(e) => set({ ...v, text: e.target.value })} /></Label></Box>;
}
const number = (s: string, what: string) => { if (!s.trim()) return null; const n = Number(s.trim().replace(",", ".")); if (!Number.isFinite(n) || n < 0) throw new Error(`${what} is a number.`); return n; };
const Num = ({ label, value, set, focus }: { label: string; value: string; set: (s: string) => void; focus?: boolean }) => <input className="num" inputMode="decimal" aria-label={label} value={value} autoFocus={focus} onChange={(e) => set(e.target.value)} />;
export function DurationField({ place, close }: FieldProps) {
  // `read`: a model filled it in. Whatever is saved here was looked at, so the mark goes; the value it started from still has it.
  const d = place.duration, kept = useRef<Place["duration"]>(d), draft = useDraft({ min: d ? String(d.min) : "", max: d?.max != null ? String(d.max) : "", unit: (d?.unit ?? "h") as "h" | "d", read: !!d?.byModel }, async (now, was) => {
    const make = (v: typeof was) => {
      const a = number(v.min, "How long it takes"), b = number(v.max, "How long it takes"), min = a ?? b, max = a === null || b === a ? null : b;
      if (min !== null && max !== null && max < min) throw new Error("The second number is the larger one."); return min === null ? null : { min, ...(max !== null && { max }), unit: v.unit };
    };
    const next = make(now); await put(place, "duration", next, kept.current ?? null); kept.current = next;
  }), { value: v, set } = draft;
  return <Box label="How long it takes" draft={draft} close={close}><div className="inline"><Num label="From" value={v.min} set={(min) => set({ ...v, min })} focus /><span>to</span><Num label="To" value={v.max} set={(max) => set({ ...v, max })} /><Seg label="Unit" value={v.unit} all={[["h", "hours"], ["d", "days"]]} set={(unit) => set({ ...v, unit })} /></div>
    {v.read && <button type="button" className="plain" onClick={() => set({ ...v, read: false })}>Checked now</button>}</Box>;
}
export function NumberField({ place, close, field, label, unit }: FieldProps & { field: "distanceKm" | "ascentM"; label: string; unit: string }) {
  const draft = useDraft(place[field] != null ? String(place[field]) : "", (now, was) => put(place, field, number(now, label), number(was, label)));
  return <Box label={label} draft={draft} close={close}><div className="inline"><Num label={label} value={draft.value} set={draft.set} focus /><span>{unit}</span></div></Box>;
}
export function CountryField({ place, close }: FieldProps) {
  const draft = useDraft(place.countryCode ?? "", (now, was) => { const code = now.trim().toUpperCase(); if (code && !/^[A-Z]{2}$/.test(code)) throw new Error("Two letters, such as NO. They give the flag and the continent."); return put(place, "countryCode", code || null, was.trim().toUpperCase() || null); });
  return <Box label="Country code" draft={draft} close={close}><input className="num" aria-label="Country code" autoFocus autoCapitalize="characters" autoCorrect="off" maxLength={2} value={draft.value} onChange={(e) => draft.set(e.target.value)} /></Box>;
}

// ---- practical details
export const factNames: Record<string, string> = { opening: "Open", price: "Price", booking: "Booking", access: "Access", transport: "Getting there", facilities: "Facilities" };
export function FactField({ place, close, name }: FieldProps & { name?: string }) {
  const facts = place.facts ?? {}, fact = name ? facts[name] : undefined, kept = useRef({ facts, name }), draft = useDraft({ name: name ?? "", text: fact?.text ?? "", source: fact?.source ?? "", checked: date(fact?.checkedAt), read: !!fact?.byModel }, (now) => {
    // A dot would divide the name where sync names a field.
    const key = (Object.entries(factNames).find(([, n]) => n.toLowerCase() === now.name.trim().toLowerCase())?.[0] ?? now.name.trim()).replaceAll(".", " ").trim(), checked = now.checked.trim() ? parseDate(now.checked) : null;
    const { facts: was, name: old } = kept.current;
    if (!key) throw new Error("What is it about? For example: toilets."); if (key !== old && was[key]) throw new Error("There is one with this name already."); if (checked === undefined) throw new Error("When it was checked isn't understood. For example: December 2026.");
    const next: Fact | undefined = now.text.trim() ? { text: now.text.trim(), ...(now.source.trim() && { source: now.source.trim() }), ...(checked && { checkedAt: checked }) } : undefined, all = { ...was };
    if (!next && !old) throw new Error("There is nothing in it yet.");
    if (old && old !== key) delete all[old]; if (next) all[key] = next; else delete all[key];
    kept.current = { facts: all, name: next && key }; return put(place, "facts", all, was);
  }), { value: v, set } = draft, label = name ? (factNames[name] ?? name) : "New detail";
  const today = date(new Date().toLocaleDateString("sv").slice(0, 7));
  return <Box label={label} draft={draft} close={close} extra={name && <Remove what={label} act={() => { const { [name]: _, ...rest } = facts; draft.drop(); close(); void put(place, "facts", rest, facts); }} />}>
    {!(name && factNames[name]) && !name && <Label name="What it is about"><input value={v.name} autoFocus onChange={(e) => set({ ...v, name: e.target.value })} /></Label>}
    <Lines label={label} value={v.text} set={(text) => set({ ...v, text })} focus={!!name} /><Label name="Where it is from"><input value={v.source} autoCapitalize="off" placeholder="https://…" onChange={(e) => set({ ...v, source: e.target.value })} /></Label>
    <Label name="Checked"><input value={v.checked} placeholder={today} onChange={(e) => set({ ...v, checked: e.target.value })} /></Label>{(v.checked !== today || v.read) && <button type="button" className="plain" onClick={() => set({ ...v, checked: today, read: false })}>Checked now</button>}</Box>;
}
