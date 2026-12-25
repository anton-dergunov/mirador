// Choosing the picture of a place: from what the server found, by an address, from this device, or none (R47).
import { Ban, Check, Images, ImageUp, Link2, Search } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { replica, useStatus } from "../../app";
import { Library } from "../../core/library";
import { forget, look, previewPath, take, wordsFor, type FoundPicture } from "../../lookup/pictures";
import type { Place } from "../../model.gen";
import { album } from "../../offline/pictures";
import { choosePicture, noPicture } from "../../sync/edits";
import { ServerError } from "../../sync/server";
import type { Waiting } from "../../sync/types";
import { useAction } from "../pieces";
import { Choices } from "./draft";
import type { FieldProps } from "./place";

const KINDS = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"], MOST = 40 * 1024 * 1024;
/** A picture from this device, ready to be stored: its bytes as they are, with what they are called and how large it is. */
async function prepare(file: File): Promise<Waiting> {
  if (!KINDS.includes(file.type)) throw new Error("Only JPEG, PNG, WebP, AVIF and GIF pictures can be used.");
  if (file.size > MOST) throw new Error("This picture is larger than 40 MB.");
  const data = await file.arrayBuffer(), seen = await createImageBitmap(new Blob([data], { type: file.type })).catch(() => { throw new Error("This picture can't be read."); });
  const checksum = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (n) => n.toString(16).padStart(2, "0")).join(""), { width, height } = seen; seen.close();
  return { checksum, data, type: file.type, width, height, at: Date.now() };
}
/** Lets the server fetch what was chosen, then gives it to the place, as the records are by then. */
export async function takeFor(p: Place, which: { id: string } | { url: string }) {
  const got = await take(which).catch((e) => { if (e instanceof ServerError && e.status === 404) forget(p); throw e; });
  album.learn(got.checksum, [got.width, got.height]);
  const lib = new Library(replica.data()), now = lib.places.get(p.id); if (!now) throw new Error("This place isn't there any more.");
  await choosePicture(replica, lib, now, { file: got.checksum, source: got.source, credit: got.credit });
}

/** `choose` is told what was tapped: a page waits for it, and a round goes on at once. `like` is the picture that is there,
 *  when a larger one of the same is wanted. `done` comes after anything that is stored here. */
export function Chooser({ lib, place, like, choose, done, none = true, extra }: { lib: Library; place: Place; like?: string; choose: (f: FoundPicture) => Promise<unknown>; done: () => void; none?: boolean; extra?: ReactNode }) {
  const first = wordsFor(lib, place), [text, type] = useState(first), [asked, ask] = useState({ text: first, rounds: 1 }), [found, setFound] = useState<FoundPicture[]>([]), [state, setState] = useState<{ looking: boolean; failed: string[]; more: boolean; problem?: string }>({ looking: true, failed: [], more: false });
  const [gone, drop] = useState<string[]>([]), [taken, mark] = useState<string>(), [typing, setTyping] = useState(false), [url, setUrl] = useState(""), { busy, run, problem } = useAction(), pick = useRef<HTMLInputElement>(null), offline = ["offline", "signedOut"].includes(useStatus().state);
  useEffect(() => {
    let mine = true; const round = asked.rounds - 1; if (!round) setFound([]); setState((s) => ({ ...s, looking: true, problem: undefined }));
    look(lib, place, asked.text, round, like).then((r) => { if (!mine) return; setFound((all) => (round ? [...all, ...r.found] : r.found)); setState({ looking: false, failed: r.failed, more: r.more }); },
      (e: Error) => { if (mine) setState({ looking: false, failed: [], more: false, problem: e instanceof ServerError ? e.message : "The server can't be reached, so nothing can be looked for. Your own picture works." }); });
    return () => { mine = false; };
  }, [asked, place.id]);
  const search = () => { const t = text.trim(); if (t) { drop([]); ask({ text: t, rounds: 1 }); } };
  const tap = (f: FoundPicture) => { mark(f.id); void run(() => choose(f)).then((ok) => { if (!ok) mark(undefined); }); };
  const own = (file?: File) => file && run(async () => { const w = await prepare(file); await choosePicture(replica, lib, place, { file: w.checksum }, w); album.added(w); void album.goOn(); }).then((ok) => ok && done());
  const shown = found.filter((f) => !gone.includes(f.id));
  return <div className="chooser">
    <form className="inline look-for" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); search(); }}><label className="search"><Search size={19} /><input type="search" enterKeyHint="search" aria-label="Look for" autoComplete="off" value={text} onChange={(e) => type(e.target.value)} /></label>{text.trim() !== asked.text && <button className="btn main">Look</button>}</form>
    {shown.length > 0 && <ul className="shots" aria-busy={busy}>{shown.map((f) => <li key={f.id}><button type="button" className={taken === f.id ? "taken" : ""} disabled={busy} aria-label={`${f.title || "A picture"}, ${f.source}`} title={f.title} onClick={() => tap(f)}><span className="pic"><img src={previewPath(f.id)} alt="" decoding="async" onError={() => drop((all) => [...all, f.id])} />{f.same && <i className="same"><Check size={14} />Same photo</i>}</span><small>{f.source}{f.width > 0 && Math.max(f.width, f.height) < 500 && ", small"}</small></button></li>)}</ul>}
    <p className="quiet small" role="status">{busy && taken ? "Fetching it…" : state.looking ? "Looking…" : state.problem ?? [!shown.length && "Nothing was found. Other words may help.", state.failed.length > 0 && `No answer from ${state.failed.join(" and ")}.`].filter(Boolean).join(" ")}</p>{problem}
    <div className="chips">{state.more && !state.looking && <button type="button" className="chip" onClick={() => ask((a) => ({ ...a, rounds: a.rounds + 1 }))}><Images size={16} />More</button>}
      <button type="button" className="chip" aria-pressed={typing} disabled={offline} onClick={() => setTyping(!typing)}><Link2 size={16} />Paste an address</button>
      <button type="button" className="chip" disabled={busy} onClick={() => pick.current?.click()}><ImageUp size={16} />My own</button><input ref={pick} type="file" hidden accept={KINDS.join(",")} aria-label="My own picture" onChange={(e) => { void own(e.target.files?.[0]); e.target.value = ""; }} />
      {none && <button type="button" className="chip" disabled={busy} onClick={() => run(() => noPicture(replica, lib, place)).then((ok) => ok && done())}><Ban size={16} />No picture</button>}{extra}</div>
    {typing && <form className="inline look-for" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (url.trim()) void run(() => takeFor(place, { url: url.trim() })).then((ok) => ok && done()); }}><input type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" autoFocus aria-label="Address of a picture or a page" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} /><button className="btn main" disabled={busy || !url.trim()}>Use it</button></form>}
  </div>;
}

/** On the page of a place. */
export function PictureField({ lib, place, close }: FieldProps) {
  return <Choices label="Picture" close={close}><Chooser lib={lib} place={place} done={close} choose={(f) => takeFor(place, { id: f.id }).then(close)} /></Choices>;
}
