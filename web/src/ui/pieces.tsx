// Small shared pieces.
import { CircleCheck, Star } from "lucide-react";
import { Marked } from "marked";
import { useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { flag } from "../core/continents";
import type { Library, Rating } from "../core/library";
import { go } from "../core/nav";
import type { Place } from "../model.gen";
import { CategoryIcon, groupColour } from "./icons";

/** The flag of a country, or the icon of a place's category. Pictures come in session 10. */
export function Pic({ lib, place, big }: { lib: Library; place: Place; big?: boolean }) {
  const c = lib.category(place), code = place.countryCode;
  return <span className="pic none" style={{ "--c": `light-dark(${groupColour(c?.group)}, ${groupColour(c?.group, true)})` } as CSSProperties}>{code && flag(code) ? <span className="flag">{flag(code)}</span> : <CategoryIcon category={c} size={big ? 44 : 20} />}</span>;
}
/** Filled stars only. A place that isn't rated shows nothing, because that says nothing about it. */
export const RatingMark = ({ rating, size = 13 }: { rating?: Rating; size?: number }) => rating ? <span className="rating" role="img" aria-label={`${rating} of 5 stars`}>
  {Array.from({ length: rating }, (_, i) => <Star key={i} size={size} fill="currentColor" strokeWidth={0} />)}</span> : null;
export const VisitedMark = ({ on }: { on: boolean }) => (on ? <span className="visited" role="img" aria-label="Visited"><CircleCheck size={16} strokeWidth={2.2} /></span> : null);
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

/** A text in one line, without its marks. */
export const unformatted = (s: string) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[#*_`]/g, "");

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
