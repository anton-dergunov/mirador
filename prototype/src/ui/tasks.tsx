// Screens that are the same task in every direction: quick add, the inbox, the question on a conflict, search.
import { Check, ChevronRight, LocateFixed, Link2, MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { host } from "../core/format";
import type { Library } from "../core/library";
import type { Place, Version } from "../core/model";
import { back, go, where } from "../core/nav";
import { change, newId } from "../core/store";
import { FilterNote, Pic, RatingMark, SearchField, Sheet, Text, VisitedMark, useFilter } from "./pieces";

export function QuickAdd({ lib, close }: { lib: Library; close: () => void }) {
  const [text, setText] = useState(""), [note, setNote] = useState(""), [area, setArea] = useState(where().area ?? ""), [at, setAt] = useState<[number, number]>(), [state, setState] = useState(""), [added, setAdded] = useState<string[]>([]);
  const url = text.match(/https?:\/\/\S+/)?.[0], name = text.replace(url ?? "", "").trim() || (url ? `From ${host(url)}` : "");
  const known = name.length > 2 && !url ? lib.search(name).filter((p) => p.name.toLowerCase().startsWith(name.toLowerCase())).slice(0, 2) : [];
  const save = (again: boolean) => {
    const id = newId(); const home = area ? lib.places.get(area) : undefined;
    change(`Added ${name}`, [["places", id, { name, state: "inbox", parentId: home?.id, note: note.trim() || undefined, locations: at && [{ lat: at[0], lon: at[1], precision: "approximate" }], position: -Date.now() }],
      ...(url ? [["links", newId(), { url, placeId: id }] as ["links", string, object]] : [])]);
    if (!again) return close();
    setAdded([...added, name]); setText(""); setNote(""); setAt(undefined); setState("");
  };
  const locate = () => { setState("Looking for your position"); navigator.geolocation?.getCurrentPosition((p) => { setAt([p.coords.latitude, p.coords.longitude]); setState(`Here, exact to ${Math.round(p.coords.accuracy)} m`); }, () => setState("No position. The place is saved without it."), { enableHighAccuracy: true, timeout: 15000 }); };
  const areas = [...lib.places.values()].filter((p) => lib.isArea(p) && !p.state);
  return <Sheet title="Add a place" close={close} className="quick"><form onSubmit={(e) => { e.preventDefault(); if (name) save(false); }}>
    <input className="big" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, or paste a link" aria-label="Name, or a link" enterKeyHint="done" />
    {url && <p className="found"><Link2 size={16} />{host(url)} is kept as a link</p>}
    {known.map((p) => <button type="button" key={p.id} className="found" onClick={() => { close(); go({ place: p.id }); }}><MapPin size={16} /><span>You already have <b>{p.name}</b></span><ChevronRight size={16} /></button>)}
    <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why it's interesting" aria-label="My note" />
    <div className="quick-row"><button type="button" className="btn" aria-pressed={!!at} onClick={locate}><LocateFixed size={17} />I'm here now</button>
      <select aria-label="Area" value={area} onChange={(e) => setArea(e.target.value)}><option value="">Area: later</option>{areas.map((p) => <option key={p.id} value={p.id}>{[...lib.path(p), p].map((x) => x.name).join(" › ")}</option>)}</select></div>
    {state && <p className="hint">{state}</p>}
    {added.length > 0 && <p className="found"><Check size={16} />In the inbox: {added.join(", ")}</p>}
    <div className="quick-end"><button type="button" className="btn" disabled={!name} onClick={() => save(true)}>Save, add another</button><button className="btn main" disabled={!name}>Save</button></div>
  </form></Sheet>;
}

export function Inbox({ lib, open }: { lib: Library; open: (p: Place) => void }) {
  const Section = ({ title, list, keep }: { title: string; list: Place[]; keep?: string }) => list.length ? <section><h4>{title}</h4>{list.map((p) => <div className="in-row" key={p.id}>
    <button className="main" onClick={() => open(p)}><Pic lib={lib} place={p} /><span><b>{p.name}</b><small>{p.stateReason ?? p.summary ?? p.note ?? lib.path(p).map((x) => x.name).join(" › ")}</small></span></button>
    <button className="btn" onClick={() => change(`${p.name} is in the collection`, [["places", p.id, { state: undefined }]])}>{keep}</button></div>)}</section> : null;
  return <div className="inbox"><Section title="Added quickly, to sort later" list={lib.inbox} keep="Keep" /><Section title="Proposed" list={lib.proposed} keep="Accept" /><Section title="Rejected" list={lib.rejected} keep="Bring back" />
    {!lib.inbox.length && !lib.proposed.length && !lib.rejected.length && <p className="quiet">Nothing is waiting. What you add on the go appears here.</p>}</div>;
}

/** The words that differ are marked, so that two long versions needn't be read twice. */
function marked(mine: string, other: string) {
  const a = mine.split(/(\s+)/), b = other.split(/(\s+)/), n = a.length, m = b.length, t = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: { text: string; new: boolean }[] = []; let i = 0, j = 0;
  while (i < n) { const same = j < m && a[i] === b[j]; if (same) { out.push({ text: a[i++], new: false }); j++; } else if (j < m && t[i][j + 1] >= t[i + 1][j]) j++; else out.push({ text: a[i++], new: true }); }
  return out.map((x, k) => (x.new && x.text.trim() ? <mark key={k}>{x.text}</mark> : x.text));
}
export function ConflictPage({ lib, id }: { lib: Library; id: string }) {
  const c = lib.conflict(id), p = lib.places.get(id); const [both, setBoth] = useState<string>();
  useEffect(() => { if (!c) go({ place: id }, "replace"); }, [c]);
  if (!c || !p) return null;
  const answer = (note: string) => { change("Answered", [["places", id, { note }], ["conflicts", c.id, { answered: true }]]); };
  const Side = ({ v, other, name }: { v: Version; other: Version; name: string }) => <article><header><b>{v.device}</b><small>{v.at}</small></header><p className="version">{marked(v.text, other.text)}</p><button className="btn main" onClick={() => answer(v.text)}>{name}</button></article>;
  return <div className="conflict"><p className="quiet"><b>{p.name}</b>: your note was changed on two devices before they could sync. Which one is right?</p>
    <div className="sides"><Side v={c.mine} other={c.theirs} name="Keep this one" /><Side v={c.theirs} other={c.mine} name="Keep this one" /></div>
    {both === undefined ? <div className="other"><button className="btn" onClick={() => setBoth(`${c.mine.text}\n\n${c.theirs.text}`)}>Combine them</button><button className="plain" onClick={() => back({ place: id })}>Later</button></div>
      : <form className="note-edit" onSubmit={(e) => { e.preventDefault(); answer(both); }}><textarea rows={8} value={both} autoFocus onChange={(e) => setBoth(e.target.value)} aria-label="The combined note" /><div><button type="button" className="btn" onClick={() => setBoth(undefined)}>Cancel</button><button className="btn main">Keep the combination</button></div></form>}
    <p className="quiet small">Whatever you choose, both versions stay in the history.</p></div>;
}

export function Found({ lib, text, open }: { lib: Library; text: string; open: (p: Place) => void }) {
  const f = useFilter(), list = lib.search(text).filter((p) => lib.matches(p, f)).slice(0, 80);
  return <div className="rows found-list"><FilterNote shown={list.length} />{list.map((p) => <div className="row names" key={p.id}><button className="main" onClick={() => open(p)}><Pic lib={lib} place={p} /><span className="what"><span className="name">{p.name}<span className="marks"><RatingMark rating={lib.rating(p)} /><VisitedMark on={lib.visited(p)} /></span></span><span className="line">{lib.path(p).map((x) => x.name).join(" › ") || lib.category(p)?.name}</span></span></button></div>)}
    {!list.length && <p className="quiet">Nothing found for “{text}”.</p>}</div>;
}
export function useSearch() { const [text, set] = useState(""); return { text, set, field: <SearchField value={text} set={set} /> }; }
export const Quiet = ({ children }: { children: string }) => <div className="quiet"><Text>{children}</Text></div>;
