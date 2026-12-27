// Small shared pieces.
import { CircleCheck, Lightbulb, Star, TriangleAlert, X } from "lucide-react";
import { Marked } from "marked";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { flag } from "../core/continents";
import type { Library, Rating } from "../core/library";
import { go } from "../core/nav";
import type { Place } from "../model.gen";
import { album, useAlbum } from "../offline/pictures";
import { fullPath, viewPath } from "../sync/server";
import { CategoryIcon, groupColour } from "./icons";

/** Pixels on the longer side of what devices keep: VIEW in files.py. */
const VIEW = 800;
/** Where the picture is: on this device while only it has the picture, otherwise from the cache that the service worker answers from. */
const address = (file: string) => album.local(file) ?? viewPath(file);
/** One that couldn't be shown is tried again once it has arrived. */
function usePicture(file?: string) { useAlbum(); const [failed, fail] = useState<string>(), state = file && `${file} ${album.has(file) || !!album.local(file)}`; return { shown: file && album.known && failed !== state ? file : undefined, fail: () => fail(state) }; }
/** The place's own picture, the flag of a country, or the icon of its category. The icon also stands in for a picture that
 *  isn't here. A country shows its picture only where that is large, with the flag on it. */
export function Pic({ lib, place, big }: { lib: Library; place: Place; big?: boolean }) {
  const c = lib.category(place), code = place.countryCode, { shown, fail } = usePicture(code && !big ? undefined : lib.cover(place)?.file), sign = code && flag(code);
  if (shown) return <span className="pic"><img src={address(shown)} alt="" loading="lazy" decoding="async" onError={fail} />{sign && <i className="flag on-pic">{sign}</i>}</span>;
  return <span className="pic none" style={{ "--c": `light-dark(${groupColour(c?.group)}, ${groupColour(c?.group, true)})` } as CSSProperties}>{sign ? <span className="flag">{sign}</span> : <CategoryIcon category={c} size={big ? 44 : 20} />}</span>;
}
/** The size at which it is shown, for leaving the room for it before it is there. Never larger than it is: many are small, and
 *  blurred when they are stretched. */
export function PictureShown({ file, alt = "" }: { file: string; alt?: string }) {
  const { shown, fail } = usePicture(file), size = album.size(file), k = size && Math.min(1, VIEW / Math.max(...size)), style = size && ({ "--w": Math.round(size[0] * k!), "--h": Math.round(size[1] * k!) } as CSSProperties);
  return shown ? <img className={`hero ${size ? "sized" : ""}`} style={style} src={address(shown)} alt={alt} decoding="async" onError={fail} /> : null;
}
/** The picture on top of a page. A tap opens it as large as the screen, in its full size when the server is there. */
export function Hero({ lib, place }: { lib: Library; place: Place }) {
  const picture = lib.cover(place), [full, open] = useState(false), { shown } = usePicture(picture?.file); if (!picture) return null;
  return <><button className="hero-open" aria-label="Show the picture large" disabled={!shown} onClick={() => open(true)}><PictureShown file={picture.file} alt={picture.caption ?? ""} /></button>{full && <Full file={picture.file} close={() => open(false)} />}</>;
}
function Full({ file, close }: { file: string; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null), size = album.size(file), larger = !album.local(file) && !!size && Math.max(...size) > VIEW, [whole, set] = useState(false);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  // The one that is here is shown at once, and the full one takes its place when it has come.
  useEffect(() => { if (!larger) return; const img = new Image(); let mine = true; img.onload = () => { if (mine) set(true); }; img.src = fullPath(file); return () => { mine = false; img.src = ""; }; }, [file, larger]);
  return <dialog ref={ref} className="full" aria-label="The picture" onCancel={(e) => { e.preventDefault(); close(); }} onClick={close}><img src={whole ? fullPath(file) : address(file)} alt="" /><button className="round" aria-label="Close" onClick={close}><X size={24} /></button></dialog>;
}
/** Filled stars only. A place that isn't rated shows nothing, because that says nothing about it. */
export const RatingMark = ({ rating, size = 13 }: { rating?: Rating; size?: number }) => rating ? <span className="rating" role="img" aria-label={`${rating} of 5 stars`}>
  {Array.from({ length: rating }, (_, i) => <Star key={i} size={size} fill="currentColor" strokeWidth={0} />)}</span> : null;
export const VisitedMark = ({ on }: { on: boolean }) => (on ? <span className="visited" role="img" aria-label="Visited"><CircleCheck size={16} strokeWidth={2.2} /></span> : null);
/** Suggested by an agent, and not in the collection yet. */
export const ProposedMark = ({ on }: { on: boolean }) => (on ? <span className="proposed" role="img" aria-label="Proposed"><Lightbulb size={16} strokeWidth={2.2} /></span> : null);
/** Five stars to tap. Tapping the present one again removes the rating. */
export const Stars = ({ value, set, size = 24 }: { value?: Rating; set: (r?: Rating) => void; size?: number }) => <div className="rate" role="group" aria-label="Rating">{([1, 2, 3, 4, 5] as Rating[]).map((r) =>
  <button type="button" key={r} aria-pressed={value === r} aria-label={`${r} of 5`} className={(value ?? 0) >= r ? "on" : ""} onClick={() => set(r === value ? undefined : r)}><Star size={size} strokeWidth={1.6} fill={(value ?? 0) >= r ? "currentColor" : "none"} /></button>)}</div>;

const escape = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const md = new Marked({ gfm: true, breaks: true, renderer: { html: ({ text }) => escape(text), image: ({ text }) => escape(text) } });
/** Formatted text. A link to place:ID opens that place; anything that isn't a web address is shown as text. */
export function Text({ children, inline }: { children: string; inline?: boolean }) {
  const click = (e: MouseEvent) => {
    const href = (e.target as Element).closest("a")?.getAttribute("href"); if (!href?.startsWith("place:")) return;
    e.preventDefault(); e.stopPropagation(); go({ place: href.slice(6) });
  };
  const safe = ((inline ? md.parseInline(children) : md.parse(children)) as string).replace(/<a href="(?!https?:|place:)[^"]*"/g, "<a").replaceAll('<a href="http', '<a target="_blank" rel="noreferrer" href="http');
  return inline ? <span className="text" onClick={click} dangerouslySetInnerHTML={{ __html: safe }} /> : <div className="text" onClick={click} dangerouslySetInnerHTML={{ __html: safe }} />;
}

/** The headings to jump to in a long text: those of the highest level that divides it, which is not a title on top alone.
 *  `find` looks for the same one where the text is shown. */
export function headingsOf(body: string): { name: string; find: (shown: Element) => Element | undefined }[] {
  const all = md.lexer(body).flatMap((t) => (t.type === "heading" ? [t as { depth: number; text: string }] : []));
  for (let depth = 1; depth <= 6; depth++) { const some = all.filter((h) => h.depth === depth); if (some.length > 2) return some.map((h, i) => ({ name: unformatted(h.text), find: (shown) => shown.querySelectorAll(`.text > h${depth}`)[i] })); }
  return [];
}
/** A text in one line, without its marks. */
export const unformatted = (s: string) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[#*_`]/g, "");

/** Stands beside a value that a model read on a page, until somebody edits or confirms it (D87). */
export const ReadByModel = () => <span className="read-by-model"><TriangleAlert size={13} aria-hidden />read by a model, not checked</span>;
/** Runs something that is stored on the device. While it runs the buttons rest; if it fails, the reason is shown and nothing is lost. */
export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError(undefined);
    try { await work(); return true; } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; } finally { setBusy(false); }
  };
  return { busy, run, problem: error && <p className="problem" role="alert">{error}</p> };
}
export const Section = ({ title, children }: { title: string; children: ReactNode }) => <section className="set"><h2>{title}</h2>{children}</section>;
