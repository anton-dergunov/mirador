// Adding a place: a name and an area are enough. Everything else is added on its page, which opens ready for editing.
import { useState } from "react";
import { replica } from "../app";
import type { Library } from "../core/library";
import { back, go } from "../core/nav";
import type { Place } from "../model.gen";
import { addPlace } from "../sync/edits";
import { AreaPicker } from "./fields/area";
import { edit } from "./fields/part";
import { useAction } from "./pieces";
import { pathOf } from "./words";

/** It starts with the area that was open. `from` is the place it was opened from, for putting the new one inside it. */
export function AddPage({ lib, area, from }: { lib: Library; area?: Place; from?: Place }) {
  const [name, setName] = useState(""), [parentId, setParent] = useState<string | undefined>(area?.id), [choosing, choose] = useState(false), { busy, run, problem } = useAction();
  const save = () => run(async () => { const id = await addPlace(replica, { name: name.trim(), ...(parentId && { parentId }) }); go({ place: id }, "replace"); edit(id); });
  return <form className="page place form" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save(); }}><h1>Add a place</h1>
    <label>Name<input value={name} onChange={(e) => setName(e.target.value)} autoFocus required /></label>
    <div><span className="label">Area</span><button type="button" className="btn choose" aria-expanded={choosing} onClick={() => choose(!choosing)}>{pathOf(lib, parentId)}</button>{choosing && <AreaPicker lib={lib} value={parentId} choose={(id) => { setParent(id ?? undefined); choose(false); }} />}
      {from && parentId !== from.id && !choosing && <button type="button" className="plain" onClick={() => setParent(from.id)}>Put it inside {from.name}</button>}</div>
    {problem}<div className="actions"><button className="btn main" disabled={busy || !name.trim()}>Add</button><button type="button" className="btn" onClick={() => back({ area: area?.id, place: from?.id })}>Cancel</button></div></form>;
}
