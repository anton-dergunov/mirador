// Looking up a place's details: what the server found, to be ticked and taken. Nothing is saved before "Take these".
import { Check, MapPin, RotateCcw, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { replica, useStatus } from "../../app";
import { duration, host, km } from "../../core/format";
import { askFor, lookUp, offers, tick, type Details, type FoundDetail, type Offer } from "../../lookup/details";
import type { Place } from "../../model.gen";
import { takeDetails } from "../../sync/edits";
import { ServerError } from "../../sync/server";
import { useAction } from "../pieces";
import { useOneMoreField, usePage } from "./part";
import { factNames, type FieldProps } from "./place";

const names: Record<string, string> = { ...factNames, site: "Site", location: "Location", summary: "Description", duration: "How long it takes" };
const upper = (s: string) => s[0].toUpperCase() + s.slice(1);
const inWords = (x: FoundDetail) => (x.kind === "location" ? (x.value.address ?? "An exact spot") : x.kind === "duration" ? duration(x.value) : x.kind === "site" ? x.value.replace(/^https?:\/\/(www\.)?|\/$/g, "") : x.value);
const present = (p: Place, kind: FoundDetail["kind"]) => (kind === "duration" ? duration(p.duration) : kind === "location" ? "an approximate spot" : p.facts?.[kind]?.text);

function Line({ place, offer: { row, now }, on, toggle }: { place: Place; offer: Offer; on: boolean; toggle: () => void }) {
  const [quoted, quote] = useState(false), name = names[row.kind], from = upper(row.source) + (row.also.length ? `, also ${row.also.join(" and ")}` : "");
  return <li><button type="button" role="checkbox" aria-checked={on} className="to-take" onClick={toggle}><i>{on && <Check size={16} strokeWidth={3} />}</i><span><small>{name}</small>{inWords(row)}</span></button>
    <div className="of-it">{now && <p>Now: {present(place, row.kind)}</p>}<p>{row.url ? <a href={row.url} target="_blank" rel="noreferrer" title={host(row.url)}>{from}</a> : from}
      {row.byModel && <button type="button" className="by-model" aria-expanded={quoted} aria-label={`${name}: read by a model. Show the words on the page`} title="Read by a model" onClick={() => quote(!quoted)}><Sparkles size={16} /></button>}</p>
      {quoted && row.quotes.map((q) => <blockquote key={q}>{q}</blockquote>)}</div></li>;
}

export function LookupField({ lib, place, close }: FieldProps) {
  const away = ["offline", "signedOut", "outdated"].includes(useStatus().state), { open } = usePage(), at = askFor(lib, place).at?.join(), [again, retry] = useState(0), [said, say] = useState<{ answer?: Details; problem?: string }>({}), [chosen, choose] = useState<string[]>(), { busy, run, problem } = useAction(), answered = useRef<string>(undefined);
  useOneMoreField();
  // Only a new position makes it look again by itself: that is what a place is told by.
  useEffect(() => {
    const about = `${place.id} ${at}`; if (away || answered.current === about) return;      // A moment offline takes nothing away that is here.
    let mine = true; say({}); choose(undefined);
    lookUp(lib, place).then((answer) => { if (mine) { answered.current = about; say({ answer }); } }, (e: Error) => mine && say({ problem: e instanceof ServerError ? upper(e.message) : "The server can't be reached, so nothing can be looked up." }));
    return () => { mine = false; };
  }, [place.id, at, away, again]);
  const { answer } = said, { list, away: far } = answer ? offers(lib, place, answer) : { list: [] }, on = chosen ?? list.filter((x) => x.ticked).map((x) => x.id), taken = list.filter((x) => on.includes(x.id));
  const spot = place.locations?.findIndex((l) => l.lat != null) ?? -1;
  return <section className="field lookup" aria-label="Look up details" aria-busy={!answer && !away && !said.problem} onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) close(); }}><h4>Look up details</h4>
    {answer?.closed && <p className="closed"><b>Google says that this place is closed {answer.closed}.</b></p>}
    {list.length > 0 && <ul>{list.map((x) => <Line key={x.id} place={place} offer={x} on={on.includes(x.id)} toggle={() => choose(tick(list, on, x))} />)}</ul>}
    {list.some((x) => x.row.byModel) && <p className="quiet small"><Sparkles size={14} aria-hidden /> A model read this on the place's own site. A tap shows the words there.</p>}
    <div className="quiet small" role="status">{!answer ? <p>{away ? "The server can't be reached, so nothing can be looked up." : (said.problem ?? "Looking it up…")}</p>
      : <>{far ? <p>What was found is {km(far)} from the approximate location here, so it is probably another place.</p> : !list.length && <p>{answer.found.length ? "Nothing new was found." : "Nothing was found."}</p>}{answer.failed.length > 0 && <p>{answer.failed.map((f) => `${upper(f.source)}: ${f.why}.`).join(" ")}</p>}
        {!list.length && !at && <p>{spot < 0 ? "Without a location, another place of the same name could be meant." : "The location here is only approximate. With an exact one, more can be found."}</p>}</>}</div>{problem}
    <div className="field-end">{!answer && said.problem && !away && <button type="button" className="chip" onClick={() => retry(again + 1)}><RotateCcw size={16} />Try again</button>}
      {answer && !list.length && !at && <button type="button" className="chip" onClick={() => open(spot < 0 ? (place.locations?.length ? "location:0" : "new:location") : `location:${spot}`)}><MapPin size={16} />Set the exact location</button>}
      <span className="gap" /><button type="button" className={`btn ${list.length ? "" : "main"}`} onClick={close}>Close</button>{list.length > 0 && <button type="button" className="btn main" disabled={busy || !taken.length} onClick={() => void run(() => takeDetails(replica, place.id, taken.map((x) => x.row))).then((ok) => ok && close())}>Take these</button>}</div></section>;
}
