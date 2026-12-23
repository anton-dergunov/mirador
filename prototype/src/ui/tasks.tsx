// The question on a conflict, and search.
import { useEffect, useState, useSyncExternalStore } from "react";
import type { Library } from "../core/library";
import type { Version } from "../core/model";
import { back, go } from "../core/nav";
import { change } from "../core/store";
import { SearchField } from "./pieces";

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

let searched = ""; const searchers = new Set<() => void>();
/** What is being searched for stays while a result is open, so that Back returns to the results. */
export function useSearch() {
  const text = useSyncExternalStore((f) => (searchers.add(f), () => void searchers.delete(f)), () => searched);
  return { text, field: <SearchField value={text} set={(s) => { searched = s; searchers.forEach((f) => f()); }} /> };
}
