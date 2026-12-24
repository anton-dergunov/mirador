// One plain form for a place or an area. Session 07 replaces it with the real editing screens.
import { useState } from "react";
import { replica } from "../app";
import { count } from "../core/format";
import type { Library, Rating } from "../core/library";
import { back, go } from "../core/nav";
import type { Place } from "../model.gen";
import { addPlace, editRecord, insideCount, removePlace } from "../sync/edits";
import { Stars, useAction } from "./pieces";
import { pathOf } from "./words";

export function EditPage({ lib, place: present, area }: { lib: Library; place?: Place; area?: Place }) {
  // The place as it was when the form opened. If another device changes it meanwhile, saving leads to a question.
  const [place] = useState(present), [name, setName] = useState(place?.name ?? ""), [note, setNote] = useState(place?.note ?? ""), [summary, setSummary] = useState(place?.summary ?? "");
  const [rating, setRating] = useState<Rating | undefined>(place?.rating ?? undefined), [parentId, setParent] = useState(place ? place.parentId ?? "" : area?.id ?? ""), [sure, setSure] = useState(false);
  const { busy, run, problem } = useAction(), up = place ? (lib.holds(place) ? { area: place.id } : { place: place.id }) : { area: area?.id };
  const areas = [...lib.places.values()].filter((p) => p !== present && (lib.holds(p) || p.id === parentId) && !(present && lib.path(p).includes(present))).map((p) => ({ id: p.id, path: pathOf(lib, p.id) })).sort((a, b) => a.path.localeCompare(b.path));
  const values = { name: name.trim(), note: note.trim() || null, summary: summary.trim() || null, rating: rating ?? null, parentId: parentId || null };
  const save = () => run(async () => {
    if (place) { await editRecord(replica, "places", place.id, values, place.name, place); back(up); }
    else { const id = await addPlace(replica, Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null)) as { name: string }); go({ place: id }, "replace"); }
  });
  const held = place ? insideCount(replica, place.id) : 0, to = present && lib.parent(present)?.name;
  return <form className="page place form" onSubmit={(e) => { e.preventDefault(); if (values.name) void save(); }}><h1>{place ? `Edit ${place.name}` : "Add a place"}</h1>
    <label>Name<input value={name} onChange={(e) => setName(e.target.value)} autoFocus={!place} required /></label>
    <label>My note<textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} /></label>
    <label>Description<textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} /></label>
    <label>Area<select value={parentId} onChange={(e) => setParent(e.target.value)}><option value="">No area (top level)</option>{areas.map((a) => <option key={a.id} value={a.id}>{a.path}</option>)}</select></label>
    <div><span className="label">Rating</span><Stars value={rating} set={setRating} /></div>
    {problem}
    <div className="actions"><button className="btn main" disabled={busy || !values.name}>Save</button><button type="button" className="btn" onClick={() => back(up)}>Cancel</button></div>
    {place && (sure ? <div className="sure"><p><b>Delete {place.name}?</b> {held > 0 && `${count(held)} in it ${held === 1 ? "moves" : "move"} to ${to ?? "the top level"}. `}It can be brought back later.</p>
      <div className="actions"><button type="button" className="btn main" disabled={busy} onClick={() => run(async () => { await removePlace(replica, present ?? place); go(place.parentId ? { area: place.parentId } : {}, "replace"); })}>Delete</button><button type="button" className="btn" onClick={() => setSure(false)}>Keep it</button></div></div>
      : <button type="button" className="plain" onClick={() => setSure(true)}>Delete…</button>)}
  </form>;
}
