// Adding a route from files, and editing a variant: its name, its stages and their order.
import { FileUp, Signpost, Trash2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { engine, replica, useStatus } from "../../app";
import { called, lengthOf, measures, stages } from "../../core/route";
import { routes } from "../../offline/routes";
import type { Place, Route, RoutePart } from "../../model.gen";
import { addRoutes, editRecord, removeRecord } from "../../sync/edits";
import { ServerError, type Arranged, type Variant } from "../../sync/server";
import { Ordered } from "../order";
import { useAction } from "../pieces";
import { Box, Choices, useDraft } from "./draft";
import { Seg } from "./place";

const nothing = (s: string) => s.trim() || null;
type Parts = Route["parts"];
/** The stages of a variant: named, ordered, and turned into a detour or back. `keys` stay with each one while it moves. */
function Stages({ parts, set }: { parts: Parts; set: (p: Parts) => void }) {
  const keys = useRef(new WeakMap<RoutePart, string>()), n = useRef(0), key = (p: RoutePart) => keys.current.get(p) ?? keys.current.set(p, `part${++n.current}`).get(p)!;
  const change = (p: RoutePart, to: Partial<RoutePart>) => { const next = { ...p, ...to }; keys.current.set(next, key(p)); set(parts.map((x) => (x === p ? next : x)) as Parts); }, main = stages({ parts });
  const move = async (id: string, after?: string) => { const it = parts.find((p) => key(p) === id)!, rest = parts.filter((p) => p !== it), at = after === undefined ? 0 : rest.findIndex((p) => key(p) === after) + 1; set([...rest.slice(0, at), it, ...rest.slice(at)] as Parts); };
  const what = (p: RoutePart) => (p.detour ? "Detour" : main.length > 1 ? `Stage ${main.indexOf(p) + 1}` : "The line");
  return <Ordered className="stage-list" move={move} items={parts.map((p) => ({ id: key(p), name: p.name ?? what(p), node: <div className="stage-edit"><label><span>{[what(p), measures(p.distanceKm)].filter(Boolean).join(", ")}</span><input value={p.name ?? ""} placeholder="No name" onChange={(e) => change(p, { name: e.target.value || null })} /></label>
    {parts.length > 1 && <><button type="button" className="round small" aria-pressed={!!p.detour} aria-label={`${p.name ?? what(p)}: a detour`} title="A detour doesn't count in the length" disabled={!p.detour && main.length < 2} onClick={() => change(p, { detour: p.detour ? null : true })}><Signpost size={17} /></button>
      <button type="button" className="round small" aria-label={`Remove ${p.name ?? what(p)}`} title="Remove it" disabled={!p.detour && main.length < 2} onClick={() => set(parts.filter((x) => x !== p) as Parts)}><Trash2 size={17} /></button></>}</div> }))} />;
}
const clean = (parts: Parts) => parts.map(({ name, detour, ...p }) => ({ ...p, ...(name?.trim() && { name: name.trim() }), ...(detour && { detour }) })) as Parts;

export function RouteField({ place, route, close, extra }: { place: Place; route: Route; close: () => void; extra: ReactNode }) {
  const values = (v: { name: string; note: string; source: string; parts: Parts }) => ({ name: nothing(v.name), note: nothing(v.note), source: nothing(v.source), parts: clean(v.parts) });
  const draft = useDraft({ name: route.name ?? "", note: route.note ?? "", source: route.source ?? "", parts: route.parts }, (now, was) => editRecord(replica, "routes", route.id, values(now), `${place.name}, route`, values(was))), { value: v, set } = draft;
  return <Box label="Route" draft={draft} close={close} extra={<>{extra}<button type="button" className="round small" aria-label="Remove this route" title="Remove this route" onClick={() => { draft.drop(); close(); void removeRecord(replica, "routes", route.id, `${place.name}: route removed`); }}><Trash2 size={17} /></button></>}>
    <label><span>Name of this variant</span><input value={v.name} placeholder={called({ parts: v.parts, name: null })} onChange={(e) => set({ ...draft.value, name: e.target.value })} /></label>
    <label><span>A word about it</span><input value={v.note} placeholder="Who it is for, or how it differs" onChange={(e) => set({ ...draft.value, note: e.target.value })} /></label>
    <label><span>Where it is from</span><input value={v.source} inputMode="url" autoCapitalize="off" autoCorrect="off" onChange={(e) => set({ ...draft.value, source: e.target.value })} /></label>
    <Stages parts={v.parts} set={(parts) => set({ ...draft.value, parts })} /></Box>;
}

const MOST = 40 * 1024 * 1024;
type Sent = { checksum: string; name: string }[];
/** From files of this device. The server reads them and says what they are together, which can be changed before it is kept. */
export function RouteAdd({ place, close }: { place: Place; close: () => void }) {
  const [sent, setSent] = useState<Sent>([]), [found, setFound] = useState<Arranged>(), [how, setHow] = useState<"stages" | "variants">(), [doing, say] = useState(""), { busy, run, problem } = useAction(), pick = useRef<HTMLInputElement>(null), offline = ["offline", "signedOut"].includes(useStatus().state);
  const token = () => replica.meta.token ?? "", reached = (name?: string) => (e: unknown): never => { throw new Error(e instanceof ServerError ? `${name ? `${name}: ` : ""}${e.message}.` : "The server can't be reached. It is needed to read route files."); };
  const arrange = async (files: Sent, as?: typeof how) => { const got = await engine.server.arrange(token(), files, as).catch(reached()); setFound(got); setHow(as ?? (got.variants.length > 1 ? "variants" : "stages")); };
  const take = (list: FileList | null) => { const files = [...(list ?? [])]; if (!files.length) return; void run(async () => {
    const all = [...sent];
    try {
      for (const [i, f] of files.entries()) {
        say(files.length > 1 ? `Reading ${i + 1} of ${files.length}…` : "Reading it…"); if (f.size > MOST) throw new Error(`${f.name} is larger than 40 MB.`);
        const data = await f.arrayBuffer(), checksum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (n) => n.toString(16).padStart(2, "0")).join("");
        await engine.server.sendFile(token(), checksum, data).catch(reached(f.name)); if (!all.some((x) => x.checksum === checksum)) all.push({ checksum, name: f.name });
      }
      await arrange(all); setSent(all);
    } finally { say(""); }
  }); };
  const change = (i: number, to: Partial<Variant>) => setFound((f) => f && { ...f, variants: f.variants.map((v, k) => (k === i ? { ...v, ...to } : v)) });
  const keep = () => run(async () => { await addRoutes(replica, place.id, found!.variants.map((v) => ({ ...v, name: v.name?.trim() || null, parts: clean(v.parts) }))); void routes.goOn(); }).then((ok) => { if (ok) close(); });
  return <Choices label="New route" close={close} done={found ? "Cancel" : "Close"} extra={found && <button type="button" className="btn main" disabled={busy} onClick={keep}>{found.variants.length > 1 ? `Add these ${found.variants.length}` : "Add it"}</button>}>
    {!found && <p className="quiet small">GPX, KML or KMZ files. Several at once can be the stages of one route.</p>}
    {/* No `accept`: phones don't know these types, and would leave the files grey. The server says what can't be read. */}
    <div><button type="button" className={`btn ${found ? "" : "main"}`} disabled={busy || offline} onClick={() => pick.current?.click()}><FileUp size={17} />{found ? "More files" : "Choose files"}</button><input ref={pick} type="file" hidden multiple aria-label="Route files" onChange={(e) => { take(e.target.files); e.target.value = ""; }} /></div>
    {offline && <p className="quiet small">The server can't be reached. It is needed to read route files.</p>}{doing && <p className="quiet small" role="status">{doing}</p>}{problem}
    {found && sent.length > 1 && <Seg label="What these files are" value={how ?? "stages"} all={[["stages", "Stages of one route"], ["variants", "Routes of their own"]]} set={(v) => void run(() => arrange(sent, v))} />}
    {found && found.twice.length > 0 && <p className="quiet small">Left out, because another file has the same line: {found.twice.join(", ")}.</p>}
    {found?.variants.map((v, i) => <fieldset className="variant" key={v.parts.map((p) => `${p.file}${p.line}`).sort().join()}><label><span>{["Name of this variant", measures(lengthOf(v))].filter(Boolean).join(", ")}</span><input value={v.name ?? ""} placeholder={called({ ...v, name: null })} onChange={(e) => change(i, { name: e.target.value })} /></label>{v.parts.length > 1 && <Stages parts={v.parts} set={(parts) => change(i, { parts })} />}</fieldset>)}</Choices>;
}
