// Before a trip: what to know about its countries, and a checklist. What is known about a country stands on the country itself,
// so that the next trip there has it too. Both lists, of topics and of things to do, are settings.
import { ArrowRight, Check, CirclePlus, ListChecks, X } from "lucide-react";
import { useState } from "react";
import { replica } from "../app";
import { flag } from "../core/continents";
import { date, host } from "../core/format";
import type { Library } from "../core/library";
import { go } from "../core/nav";
import { sectionsOf } from "../core/trip";
import type { Place, TripItem } from "../model.gen";
import { setSetting } from "../sync/edits";
import { addTodos, editItem, removeItem } from "../sync/trips";
import { Box, useDraft } from "./fields/draft";
import { usePage } from "./fields/part";
import { FactField } from "./fields/place";
import { Lines } from "./fields/text";
import { Fold } from "./lists";
import { ReadByModel, Section, Text, useAction } from "./pieces";
import type { TripView } from "./trip-view";

const usual = ["Visa", "SIM card", "Money", "Getting around", "Taxi", "From the airport", "Avoiding smoke", "Phrases"];
const list = (lib: Library, key: string): string[] | undefined => { const v = lib.data.settings.find((s) => s.key === key && !s.deleted)?.value; return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined; };
const topicsOf = (lib: Library) => list(lib, "countryTopics") ?? usual, checklistOf = (lib: Library) => list(lib, "checklist") ?? [];

export function Before({ lib, view }: { lib: Library; view: TripView }) {
  const { trip, stops, root } = view, todos = lib.itemsOf(trip.id).filter((i) => i.kind === "todo"), open = todos.filter((i) => !i.done).length; if (lib.tripState(trip) === "done") return null;
  const fromStops = sectionsOf(lib, stops).flatMap((s) => s.country ?? []), countries = [...new Set([...fromStops, ...lib.placesIn(root).flatMap((p) => lib.country(p) ?? []), ...(trip.areaIds ?? []).flatMap((id) => { const p = lib.places.get(id), c = p && lib.country(p); return c ? [c] : []; })])];
  return <Fold id={`${trip.id}:before`} title="Before you go" count={todos.length ? (open ? `${open} to do` : "all done") : undefined}><div className="before">{countries.map((c) => <Country key={c.id} lib={lib} country={c} named={countries.length > 1} />)}<Todos lib={lib} view={view} todos={todos} /></div></Fold>;
}
/** Each topic is a practical detail of the country, or a longer text there with the same name. */
function Country({ lib, country, named }: { lib: Library; country: Place; named: boolean }) {
  const [opened, open] = useState<string>(), facts = country.facts ?? {}, pages = lib.pagesOf(country.id), same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase(), topics = topicsOf(lib).map((t) => ({ t, key: Object.keys(facts).find((k) => same(k, t)), page: pages.find((p) => same(p.title, t)) }));
  const known = topics.filter((x) => x.key || x.page), empty = topics.filter((x) => !x.key && !x.page), field = (name?: string, preset?: string) => <FactField lib={lib} place={country} name={name} preset={preset} close={() => open(undefined)} />;
  return <section className="of-country"><h4>{country.countryCode && <span className="flag">{flag(country.countryCode)} </span>}<button onClick={() => go({ area: country.id })}>{named ? country.name : `About ${country.name}`}</button></h4>
    {known.map(({ t, key, page }) => (opened === t ? <div key={t}>{field(key)}</div> : <Fold key={t} id={`${country.id}:${t}`} title={t}>{key && <><Text>{facts[key].text}</Text><small className="from">{facts[key].checkedAt && `${facts[key].byModel ? "looked up" : "checked"} ${date(facts[key].checkedAt)} `}{facts[key].source && (/^https?:/.test(facts[key].source!) ? <a href={facts[key].source!} target="_blank" rel="noreferrer">{host(facts[key].source!)}</a> : facts[key].source)}</small>{facts[key].byModel && <ReadByModel />}<button className="plain" onClick={() => open(t)}>Change</button></>}{page && <Text>{page.body ?? ""}</Text>}</Fold>))}
    {empty.some((x) => x.t === opened) ? field(undefined, opened) : empty.length > 0 && <p className="not-yet"><small>{known.length ? "Nothing yet about" : "Nothing is known yet. Add"}</small>{empty.map(({ t }) => <button key={t} className="chip" onClick={() => open(t)}>{t}</button>)}</p>}</section>;
}
function Todos({ lib, view, todos }: { lib: Library; view: TripView; todos: TripItem[] }) {
  const { on } = usePage(), { busy, run, problem } = useAction(), [text, set] = useState(""), mine = checklistOf(lib), missing = mine.filter((t) => !todos.some((i) => i.text === t)), add = (all: string[]) => run(() => addTodos(replica, lib, view.trip, all));
  return <section className="todos"><h4>Checklist</h4>{todos.map((i) => <div key={i.id} className={`t-item ${i.done ? "on" : ""}`}><button className="tick" role="checkbox" aria-checked={!!i.done} aria-label={i.text ?? ""} disabled={busy} onClick={() => void run(() => editItem(replica, lib, i, { done: !i.done }))}>{i.done && <Check size={16} strokeWidth={3} />}</button><div className="t-what t-text"><Text inline>{i.text ?? ""}</Text></div>{on && <button className="round small" aria-label={`Remove ${i.text}`} onClick={() => void run(() => removeItem(replica, lib, i))}><X size={17} /></button>}</div>)}
    {mine.length > 0 && missing.length > 0 && (!todos.length || on) && <button className="btn" disabled={busy} onClick={() => void add(missing)}><ListChecks size={17} />{todos.length ? `Add the other ${missing.length} of my list` : "Start with my list"}</button>}
    <form className="look-for" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void add([text.trim()]).then((ok) => { if (ok) set(""); }); }}><input aria-label="Something to do" placeholder="Something to do" value={text} onChange={(e) => set(e.target.value)} /><button className="round lined" aria-label="Add it to the checklist" disabled={busy || !text.trim()}><CirclePlus size={19} /></button></form>{problem}
    {!mine.length && <button className="quiet-btn" onClick={() => go({ view: "settings" })}><ArrowRight size={17} />Keep a list for every trip in Settings</button>}</section>;
}

// ---- in Settings
function ListField({ name, value, write, close }: { name: string; value: string[]; write: (all: string[]) => Promise<unknown>; close: () => void }) {
  const lines = (s: string) => [...new Set(s.split("\n").map((x) => x.replace(/^\s*[-*]\s*/, "").trim()).filter(Boolean))], draft = useDraft(value.join("\n"), (now) => write(lines(now)));
  return <Box label={name} draft={draft} close={close}><p className="quiet small">One on each line.</p><Lines label={name} rows={6} value={draft.value} set={draft.set} focus /></Box>;
}
export function TripSettings({ lib }: { lib: Library }) {
  const [open, set] = useState<string>(), parts = [{ key: "checklist", name: "Checklist for a trip", all: checklistOf(lib) }, { key: "countryTopics", name: "What to know about a country", all: topicsOf(lib) }];
  return <Section title="Before a trip"><p className="quiet">A trip that lies ahead shows both under “Before you go”. The same on every device.</p>{parts.map(({ key, name, all }) => (open === key ? <ListField key={key} name={name} value={all} close={() => set(undefined)} write={(now) => setSetting(replica, key, now, name)} /> : <div key={key} className="kept-list"><div><b>{name}</b><p className="quiet">{all.join(", ") || "Nothing in it yet."}</p></div><button className="btn" onClick={() => set(key)}>Change</button></div>))}</Section>;
}
