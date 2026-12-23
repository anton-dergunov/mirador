// Not part of the design: the note button, the switches and the list of notes. ?bar=0 hides them.
import { FlaskConical, MessageSquarePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { go } from "../core/nav";
import { reset } from "../core/store";
import { options, setSwitch, switches, useSwitches, type Switches } from "../core/switches";
import { Sheet } from "./pieces";

interface Note { id: string; at: string; text: string; screen?: string; handled?: boolean; answer?: string }
const WAITING = "mirador-mockup-notes-waiting";
const waiting = (): object[] => { try { return JSON.parse(localStorage.getItem(WAITING) ?? "[]"); } catch { return []; } };
const post = async (n: object) => { const r = await fetch("api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(n) }); if (!r.ok) throw new Error(String(r.status)); };
/** Notes that couldn't be sent stay on the device and go with the next one. */
async function send(n?: object) {
  const all = [...waiting(), ...(n ? [n] : [])]; localStorage.setItem(WAITING, JSON.stringify(all));
  while (all.length) { await post(all[0]); all.shift(); localStorage.setItem(WAITING, JSON.stringify(all)); }
}
const labels: Record<string, string> = { light: "Light", dark: "Dark", contrast: "High contrast", real: "Mine", filled: "Filled in, invented", off: "Never" };
const titles: Record<keyof Switches, string> = { theme: "Colours", ratings: "Ratings and visits shown", group: "Group lists longer than" };

export function Bench() {
  const now = useSwitches(); const [open, setOpen] = useState<"note" | "switch">(); const [text, setText] = useState(""), [said, setSaid] = useState(""), [notes, setNotes] = useState<Note[]>([]);
  const refresh = () => fetch("api/notes").then((r) => r.json()).then(setNotes).catch(() => undefined);
  useEffect(() => { void send().catch(() => undefined); }, []);
  useEffect(() => { if (open === "note") void refresh(); }, [open]);
  if (new URLSearchParams(location.search).get("bar") === "0") return null;
  const save = async () => {
    const title = document.querySelector("[data-title]")?.textContent ?? "";
    try { await send({ text, screen: `${title} ${location.hash}`.trim(), switches: switches(), device: navigator.userAgent, window: `${innerWidth}x${innerHeight}` }); setSaid("Saved. Thank you."); }
    catch { setSaid("The Mac can't be reached. The note is kept here and sent later."); }
    setText(""); void refresh();
  };
  return <><div className="bench"><button aria-label="Leave a note about this screen" onClick={() => { setSaid(""); setOpen("note"); }}><MessageSquarePlus size={19} /></button><button aria-label="Switch the mockup" onClick={() => setOpen("switch")}><FlaskConical size={19} /></button></div>{now.ratings === "filled" && <div className="invented">Most ratings and visits here are invented</div>}
    {open === "note" && <Sheet title="Note about this screen" close={() => setOpen(undefined)} className="bench-sheet"><textarea autoFocus rows={5} value={text} placeholder="What works, what doesn't, what is missing" aria-label="Note" onChange={(e) => setText(e.target.value)} />
      <div className="quick-end"><span className="hint" role="status">{said}</span><button className="btn main" disabled={!text.trim()} onClick={() => void save()}>Save the note</button></div>
      {notes.length > 0 && <div className="note-list"><h4>Notes so far</h4>{notes.toReversed().map((n) => <div key={n.id} className={n.handled ? "handled" : ""}><small>{n.at} · {n.handled ? "handled" : "open"}</small><p>{n.text}</p>{n.answer && <p className="answer">{n.answer}</p>}</div>)}</div>}</Sheet>}
    {open === "switch" && <Sheet title="Switch the mockup" close={() => setOpen(undefined)} className="bench-sheet">{(Object.keys(options) as (keyof Switches)[]).map((k) => <div className="switch" key={k}><h4>{titles[k]}</h4><div className="seg">{options[k].map((v) => <button key={v} aria-pressed={now[k] === v} onClick={() => setSwitch(k, v as never)}>{labels[v] ?? v}</button>)}</div></div>)}
      <div className="quick-row"><button className="btn" onClick={() => { setOpen(undefined); go({ view: "icons" }); }}>Icon proposals</button><button className="btn" onClick={() => { reset(); setOpen(undefined); }}>Forget my changes on this device</button></div></Sheet>}</>;
}
