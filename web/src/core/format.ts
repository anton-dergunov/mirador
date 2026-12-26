import type { Place } from "../model.gen";

const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const seasons: Record<string, string> = { 21: "Spring", 22: "Summer", 23: "Autumn", 24: "Winter" };

function one(d: string): string {
  const about = d.endsWith("~"); const [y, m, day] = d.replace("~", "").split("-");
  const text = !m ? y : seasons[m] ? `${seasons[m]} ${y}` : day ? `${+day} ${months[+m - 1]} ${y}` : `${months[+m - 1]} ${y}`;
  return about ? `about ${text[0].toLowerCase()}${text.slice(1)}`.replace(/about (\w+ \w+ \d{4}|\w+ \d{4})/, (_, x: string) => `about ${x[0].toUpperCase()}${x.slice(1)}`) : text;
}
export function date(d?: string | null): string {
  if (!d) return "";
  const [a, b] = d.split("/");
  if (!b) return one(a);
  if (a.endsWith("~") && b.endsWith("~")) return `about ${date(d.replaceAll("~", ""))}`;
  const [ya, ma, da] = a.split("-"), [yb, mb, db] = b.split("-");
  if (da && db && ya === yb) return ma === mb ? `${+da} to ${+db} ${months[+mb - 1]} ${yb}` : `${+da} ${months[+ma - 1]} to ${+db} ${months[+mb - 1]} ${yb}`;
  return `${one(a)} to ${one(b)}`;
}

// ---- a date as somebody writes it, into the few forms of EDTF that are stored
type Bit = { y?: number; m?: number; d?: number };
const pad = (n: number) => String(n).padStart(2, "0"), seasonOf: Record<string, number> = { spring: 21, summer: 22, autumn: 23, fall: 23, winter: 24 };
const monthOf = (w: string) => (seasonOf[w] ?? (w.length > 2 ? months.findIndex((m) => m.toLowerCase().startsWith(w === "sept" ? "sep" : w)) + 1 : 0)) || undefined;
function bit(text: string): Bit | undefined {
  let m = /^(\d{4})(?:-(\d\d?)(?:-(\d\d?))?)?$/.exec(text);
  if (m) return { y: +m[1], m: m[2] ? +m[2] : undefined, d: m[3] ? +m[3] : undefined };
  if ((m = /^(?:(\d\d?)[./])?(\d\d?)[./](\d{4})$/.exec(text))) return { y: +m[3], m: +m[2], d: m[1] ? +m[1] : undefined };      // The day comes first.
  if ((m = /^(\d\d?)$/.exec(text))) return { d: +m[1] };
  const words = text.replace(/(\d)(st|nd|rd|th)\b/g, "$1").split(/[\s,.]+/).filter((w) => w && w !== "of"), out: Bit = {};
  for (const w of words) {
    if (/^\d{4}$/.test(w) && out.y === undefined) out.y = +w; else if (/^\d\d?$/.test(w) && out.d === undefined) out.d = +w;
    else { const month = monthOf(w); if (!month || out.m) return undefined; out.m = month; }
  }
  return out.m || out.y ? out : undefined;
}
function stored({ y, m, d }: Bit): string | undefined {
  if (!y || (d && !m) || (m && m > 12 && (d || m < 21 || m > 24)) || m === 0 || d === 0) return undefined;
  if (d && new Date(Date.UTC(y, m! - 1, d)).getUTCDate() !== d) return undefined;
  return [y, m && pad(m), d && pad(d)].filter(Boolean).join("-");
}
const local = (t: Date) => `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
/** "summer 2015", "about 2015", "14 to 26 July 2015", "3 May" (the last one) as it is stored. Undefined when it isn't understood. */
export function parseDate(input: string, today = new Date()): string | undefined {
  let text = input.trim().toLowerCase(); if (!text) return undefined;
  if (text === "today") return local(today);
  if (text === "yesterday") return local(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1));
  const about = /^(about|around|circa|ca\.?|c\.|~)\s*|~$/.test(text); text = text.replace(/^(about|around|circa|ca\.?|c\.|~)\s*|~/g, "").trim();
  const parts = text.split(/\s*\/\s*(?=\d{4}-)|\s*[–—]\s*|\s+(?:to|until|till|-)\s+|(?<=^\d{4})-(?=\d{4}$)|(?<=^\d\d?)-(?=\d\d?\s)/); if (parts.length > 2) return undefined;
  const bits = parts.map(bit); if (bits.some((b) => !b)) return undefined;
  const [a, b] = bits as [Bit, Bit | undefined];
  if (b) { if (a.d && b.d) a.m ??= b.m; a.y ??= b.y && a.m && b.m && a.m > b.m && a.m <= 12 ? b.y - 1 : b.y; }      // "14 to 26 July 2015": the end says the rest.
  const last = b ?? a;
  if (!last.y && last.m) {
    // Without a year it is the last time this happened.
    const now = today.getFullYear(), month = last.m > 12 ? (last.m - 20) * 3 : last.m, past = month < today.getMonth() + 1 || (month === today.getMonth() + 1 && (last.d ?? 1) <= today.getDate());
    last.y = past ? now : now - 1; a.y ??= a.m && a.m > last.m ? last.y - 1 : last.y;
  }
  const from = stored(a), to = b && stored(b), mark = about ? "~" : "";
  if (!from || (b && (!to || to.slice(0, from.length) < from.slice(0, to.length)))) return undefined;
  return to && to !== from ? `${from}${mark}/${to}${mark}` : from + mark;
}
/** The date of a trip's day, when the trip starts on a known one. */
export function dayDate(start: string | null | undefined, day: number): string {
  const s = start?.split("/")[0];
  if (!s || !/^\d{4}-\d\d-\d\d$/.test(s)) return "";
  return new Date(Date.parse(s) + (day - 1) * 864e5).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
export const duration = (d: Place["duration"]) => {
  if (!d) return "";
  const long = !!d.max && d.max !== d.min, minutes = (h: number) => Math.round(h * 60);
  if (d.unit === "h" && d.min > 0 && d.min < 1) return !long ? `${minutes(d.min)} minutes` : d.max! < 1 ? `${minutes(d.min)} to ${minutes(d.max!)} minutes` : `${minutes(d.min)} minutes to ${d.max} ${d.max === 1 ? "hour" : "hours"}`;
  const n = long ? `${d.min} to ${d.max}` : `${d.min}`;
  return `${n} ${d.unit === "h" ? (n === "1" ? "hour" : "hours") : n === "1" ? "day" : "days"}`;
};
/** "Jun to Aug", or separate months. */
export function monthSpan(list: number[] = []): string {
  const short = (m: number) => months[m - 1].slice(0, 3); const runs: number[][] = [];
  for (const m of list) { const run = runs.at(-1); if (run && run.at(-1) === m - 1) run.push(m); else runs.push([m]); }
  if (runs.length > 1 && runs[0][0] === 1 && runs.at(-1)!.at(-1) === 12) runs[0] = [...runs.pop()!, ...runs[0]];
  return runs.map((r) => (r.length > 1 ? `${short(r[0])} to ${short(r.at(-1)!)}` : short(r[0]))).join(", ");
}
export const km = (n: number) => (n < 1 ? `${Math.round(n * 100) * 10} m` : n < 10 ? `${n.toFixed(1)} km` : `${Math.round(n)} km`);
export const count = (n: number, one = "place", many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
export const googleMaps = (at: [number, number]) => `https://www.google.com/maps/search/?api=1&query=${at[1]}%2C${at[0]}`;
/** Directions there, from wherever the phone is; Google chooses how to travel. */
export const googleDirections = (at: [number, number]) => `https://www.google.com/maps/dir/?api=1&destination=${at[1]}%2C${at[0]}`;
export const googleSearch = (words: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(words)}`;
/** "58 MB", "1.2 GB": as the devices' own settings count. */
export const megabytes = (bytes: number) => bytes >= 995e6 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes > 0 && bytes < 1e6 ? "under 1 MB" : `${Math.round(bytes / 1e6)} MB`;
