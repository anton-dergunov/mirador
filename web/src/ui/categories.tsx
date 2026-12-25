// The list of categories, by broad group: in my order, each with its name, group and icon, and two that can become one.
import { Merge, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { replica } from "../app";
import { count } from "../core/format";
import type { Library } from "../core/library";
import type { Category } from "../model.gen";
import { behind, mergeCategory, orderOps, removeRecord, saveCategory, usedBy } from "../sync/edits";
import { Box, useDraft } from "./fields/draft";
import { CategoryChips } from "./fields/place";
import { broadGroups, CategoryIcon, iconName, icons } from "./icons";
import { Ordered } from "./order";
import { useAction } from "./pieces";

const says = (id: string) => { const { places, links } = usedBy(replica, id); return { none: !places && !links, one: places + links === 1, words: [places > 0 && count(places), links > 0 && count(links, "link")].filter(Boolean).join(" and ") }; };

/** One category in its field. The built-in ones mean something to the app, so only their name can change. */
function CategoryField({ lib, category: c, close }: { lib: Library; category?: Category; close: () => void }) {
  const all = [...lib.categories.values()], made = useRef(c?.id), [picking, pick] = useState(false), [into, setInto] = useState<Category>(), { busy, run, problem } = useAction();
  const draft = useDraft({ name: c?.name ?? "", group: c?.group ?? "", icon: c?.icon ?? "" }, async (now, was) => {
    const name = now.name.trim(), values = (v: typeof now) => ({ ...v, icon: v.icon || null });
    if (!name) throw new Error("It needs a name."); if (!now.group) throw new Error("Which group does it belong to?");
    if (all.some((x) => x.id !== made.current && x.name.toLowerCase() === name.toLowerCase())) throw new Error("There is one with this name already. Two can be merged.");
    made.current = await saveCategory(replica, all, made.current, values({ ...now, name }), values(was), iconName({ ...was }));
  }), { value: v, set } = draft, uses = c && says(c.id), end = (work: () => Promise<unknown>) => { draft.drop(); void run(work).then((ok) => ok && close()); };
  return <Box label={c ? "Category" : "New category"} draft={draft} close={close} extra={c && !c.builtIn && <><button type="button" className="btn" aria-expanded={picking} onClick={() => { pick(!picking); setInto(undefined); }}><Merge size={17} />Merge into another</button>
      {uses!.none && <button type="button" className="round small" aria-label={`Remove ${c.name}`} title={`Remove ${c.name}`} onClick={() => end(() => removeRecord(replica, "categories", c.id, `${c.name}: removed`))}><Trash2 size={17} /></button>}</>}>
    <label><span>Name</span><input value={v.name} autoFocus={!c} onChange={(e) => set({ ...v, name: e.target.value })} /></label>
    {!c?.builtIn && <><div className="chips" role="group" aria-label="Group">{broadGroups.map((g) => <button type="button" key={g} className="chip" aria-pressed={v.group === g} onClick={() => set({ ...v, group: g })}>{g}</button>)}</div>
      <div className="icon-grid" role="group" aria-label="Icon">{Object.entries(icons).map(([name, I]) => <button type="button" key={name} aria-label={name.replaceAll("-", " ")} title={name.replaceAll("-", " ")} aria-pressed={(v.icon || iconName({ name: c?.name ?? v.name })) === name} onClick={() => set({ ...v, icon: name })}><I size={21} strokeWidth={1.8} /></button>)}</div></>}
    {picking && c && (into ? <div className="sure"><p><b>Merge {c.name} into {into.name}?</b> {uses!.none ? "Nothing has it yet." : `${uses!.words} ${uses!.one ? "moves" : "move"} to ${into.name}.`} {c.name} goes. It can be brought back with Undo.</p>
        <div className="actions"><button type="button" className="btn main" disabled={busy} onClick={() => end(() => mergeCategory(replica, c, into))}>Merge</button><button type="button" className="btn" onClick={() => setInto(undefined)}>Another one</button></div></div>
      : <div className="merge-into"><h4>Into which one?</h4><CategoryChips lib={lib} not={(x) => x === c || !!x.builtIn} on={() => false} tap={(id) => setInto(lib.categories.get(id))} /></div>)}{problem}</Box>;
}

export function CategoriesPage({ lib }: { lib: Library }) {
  const [open, setOpen] = useState<string>(), all = [...lib.categories.values()], close = () => setOpen(undefined);
  const line = (c: Category) => (open === c.id ? <CategoryField lib={lib} category={c} close={close} /> : <button className="category" onClick={() => setOpen(c.id)}><CategoryIcon category={c} size={20} /><span className="name">{c.name}</span><small>{says(c.id).words}</small></button>);
  return <div className="page place categories"><h1>Categories</h1><p className="under">A list is grouped by them in this order. Tap one to change it.</p>
    {[...new Set(all.map((c) => c.group))].map((g) => { const some = all.filter((c) => c.group === g), items = some.map((c) => ({ id: c.id, name: c.name, node: line(c) })); return <section key={g} aria-label={g}><h4>{g}</h4>
      {some.some((c) => c.builtIn) ? <div>{items.map((x) => <div key={x.id}>{x.node}</div>)}</div> : <Ordered items={items} move={(id, after, before) => replica.commit(`${lib.categories.get(id)?.name}: order`, orderOps("categories", all, id, after ?? behind(all, id, before)))} />}</section>; })}
    {open === "new" ? <CategoryField lib={lib} close={close} /> : <div className="more"><button className="chip" onClick={() => setOpen("new")}><Plus size={16} />Category</button></div>}</div>;
}
