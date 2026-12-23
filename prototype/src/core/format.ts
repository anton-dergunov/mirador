import type { Place, Rating } from "./model";

const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const seasons: Record<string, string> = { 21: "Spring", 22: "Summer", 23: "Autumn", 24: "Winter" };

function one(d: string): string {
  const about = d.endsWith("~"); const [y, m, day] = d.replace("~", "").split("-");
  const text = !m ? y : seasons[m] ? `${seasons[m]} ${y}` : day ? `${+day} ${months[+m - 1]} ${y}` : `${months[+m - 1]} ${y}`;
  return about ? `about ${text[0].toLowerCase()}${text.slice(1)}`.replace(/about (\w+ \w+ \d{4}|\w+ \d{4})/, (_, x: string) => `about ${x[0].toUpperCase()}${x.slice(1)}`) : text;
}
export function date(d?: string): string {
  if (!d) return "";
  const [a, b] = d.split("/");
  if (!b) return one(a);
  const [ya, ma, da] = a.split("-"), [yb, mb, db] = b.split("-");
  if (da && db && ya === yb) return ma === mb ? `${+da} to ${+db} ${months[+mb - 1]} ${yb}` : `${+da} ${months[+ma - 1]} to ${+db} ${months[+mb - 1]} ${yb}`;
  return `${one(a)} to ${one(b)}`;
}
/** The date of a trip's day, when the trip starts on a known one. */
export function dayDate(start: string | undefined, day: number): string {
  const s = start?.split("/")[0];
  if (!s || !/^\d{4}-\d\d-\d\d$/.test(s)) return "";
  return new Date(Date.parse(s) + (day - 1) * 864e5).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
export const duration = (d: Place["duration"]) => {
  if (!d) return "";
  const n = d.max && d.max !== d.min ? `${d.min} to ${d.max}` : `${d.min}`;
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
export const ratingNames: Partial<Record<Rating, string>> = { 5: "Exceptional", 4: "Great", 3: "Good", [-1]: "Not for me" };
export const ratingHints: Partial<Record<Rating, string>> = { 5: "worth a journey", 4: "worth a detour", 3: "fine when I'm nearby", [-1]: "leave it out" };
export const count = (n: number, one = "place", many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
export const googleMaps = (at: [number, number]) => `https://www.google.com/maps/search/?api=1&query=${at[1]}%2C${at[0]}`;
export const googleSearch = (words: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(words)}`;
