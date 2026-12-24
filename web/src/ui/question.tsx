// Two versions of one thing, and which to keep. One screen for every kind of field.
import { useState } from "react";
import { replica } from "../app";
import { count } from "../core/format";
import type { Library } from "../core/library";
import { back } from "../core/nav";
import type { Conflict, ConflictSide } from "../model.gen";
import { fieldName, insideCount } from "../sync/edits";
import { answer, inTheWay, isText } from "../sync/questions";
import type { Name, Rec } from "../sync/types";
import { useAction } from "./pieces";
import { by, differing, inWords, recordName, when } from "./words";

export function QuestionPage({ lib, id }: { lib: Library; id: string }) {
  const q = lib.questions.find((x) => x.id === id), done = () => back({ view: "settings" }), { busy, run, problem } = useAction();
  const [both, setBoth] = useState<{ text: string; q: Conflict; now?: Rec }>();
  if (!q) return <div className="page place"><h1>Answered</h1><p className="quiet">There is nothing left to choose here.</p><div className="actions end"><button className="btn main" onClick={done}>Back</button></div></div>;
  const name = recordName(lib, q.collection, q.recordId), record = lib.record(q.collection, q.recordId), deletion = q.kind === "delete";
  const keep = (value: unknown, from = q, now = record) => run(async () => { await answer(replica, from, value, name, now); done(); });
  const words = (s: ConflictSide) => inWords(lib, q, s.value), pair = [words(q.present), words(q.other)];
  const moves = (value: unknown) => { const other = q.field === "parentId" && record ? inTheWay(replica, q.collection as Name, record.id, value) : undefined; return other && <p className="quiet small">{recordName(lib, q.collection, other.id)} is inside {name} now, and would move out of it.</p>; };
  const held = deletion && q.collection === "places" ? insideCount(replica, q.recordId) : 0, up = held ? lib.places.get(q.recordId) : undefined;
  const side = (s: ConflictSide, i: 0 | 1) => {
    const mine = pair[i], other = pair[1 - i], text = isText(q) && mine && other;
    return <article key={i}><header><b>{by(s.by, replica.meta.device)}</b><small>{when(s.at)}</small></header>
      {deletion ? <p className="version">{s.value ? "Deleted it." : "Changed it, or added something to it."}{s.value === true && held > 0 && <small>{count(held)} in it {held === 1 ? "moves" : "move"} to {(up && lib.parent(up)?.name) ?? "the top level"}.</small>}</p>
        : <p className="version">{text ? differing(mine, other).map((p, k) => (p.differs ? <mark key={k}>{p.text}</mark> : p.text)) : mine ?? <span className="quiet">Nothing: it was cleared</span>}</p>}
      {moves(s.value)}
      <button className="btn main" disabled={busy} onClick={() => keep(s.value ?? null)}>{deletion ? (s.value ? "Delete it" : "Keep it") : "Keep this one"}</button></article>;
  };
  return <div className="page"><h1>{deletion ? "Delete or keep?" : "Two versions"}</h1>
    <div className="conflict"><p className="quiet"><b>{name}</b>{deletion ? " was deleted on one device and still used on another." : `: the ${fieldName(q.field)} was changed on two devices. Which one is right?`}</p>
      <div className="sides">{side(q.present, 0)}{side(q.other, 1)}</div>{problem}
      {both ? <form className="note-edit" onSubmit={(e) => { e.preventDefault(); void keep(both.text.trim() || null, both.q, both.now); }}><textarea rows={8} value={both.text} autoFocus onChange={(e) => setBoth({ ...both, text: e.target.value })} aria-label="Both versions together" />
          <div><button type="button" className="btn" onClick={() => setBoth(undefined)}>Cancel</button><button className="btn main" disabled={busy}>Keep the combination</button></div></form>
        : <div className="actions">{isText(q) && pair[0] && pair[1] && <button className="btn" onClick={() => setBoth({ text: pair.join("\n\n"), q, now: record })}>Combine them</button>}<button className="btn" onClick={done}>Later</button></div>}
      <p className="quiet small">Whatever you choose, both versions stay in the history.</p></div></div>;
}
