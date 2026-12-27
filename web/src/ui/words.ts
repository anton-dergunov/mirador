// Values, devices and records in words, for the question and the lists of changes.
import { date, duration, km, monthSpan } from "../core/format";
import type { Library } from "../core/library";
import type { Group } from "../core/trip";
import type { Arrival, Conflict, Fact, Location, Place, RoutePart, Season } from "../model.gen";
import type { Rec } from "../sync/types";
import { ways } from "./icons";

export const by = (author: string | null | undefined, me?: string) => {
  if (!author) return "Unknown";
  const [kind, name] = author.split(/:(.*)/s);
  return kind === "device" ? (name === me ? `${name} (this device)` : name) : kind === "agent" ? "An agent" : kind === "import" ? "An import" : author;
};
export function when(at?: string | null) {
  if (!at) return "";
  const minutes = Math.round((Date.now() - Date.parse(at)) / 60_000);
  if (minutes >= 0 && minutes < 1) return "just now";
  if (minutes >= 0 && minutes < 60) return `${minutes} min ago`;
  return new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", ...(minutes > 300 * 1440 ? { year: "numeric" } : {}) });
}
export const pathOf = (lib: Library, id: unknown) => {
  const p = typeof id === "string" ? lib.places.get(id) : undefined;
  return p ? [...lib.path(p), p].map((x) => x.name).join(" › ") : id ? "a place that isn't there any more" : "No area (top level)";
};
export function recordName(lib: Library, collection: string, id: string): string {
  const r = lib.record(collection, id) as (Rec & { name?: string; title?: string; text?: string; url?: string; key?: string; placeId?: string; day?: number }) | undefined;
  const place = r?.placeId ? lib.places.get(r.placeId)?.name : undefined;
  if (collection === "visits") return place ? `Visit to ${place}` : "A visit";
  if (collection === "routes") return [place, r?.name ?? "route"].filter(Boolean).join(", ");
  return r?.name ?? r?.title ?? r?.text ?? r?.key ?? place ?? r?.url ?? (r?.day ? `Day ${r.day}` : undefined) ?? "Something";
}
const short = (d: string, more: Intl.DateTimeFormatOptions = {}) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC", ...more });
/** A day of a trip: its date where that is known, and otherwise its number. */
export function dayName({ day = 1, dates, item }: Pick<Group, "day" | "dates" | "item">): string {
  if (dates) return dates.to ? `${short(dates.from)} to ${short(dates.to)}` : short(dates.from);
  return item?.days ? `Days ${day} to ${day + item.days - 1}` : `Day ${day}`;
}
/** "18 to 21 Jan": the dates of a stop, where the trip has already said the year. */
export function stopDates(from?: string, to?: string): string {
  const plain = { weekday: undefined }; if (!from) return ""; if (from.length !== 10) return date(from); if (!to || to === from) return short(from, plain);
  return from.slice(0, 7) === to.slice(0, 7) ? `${+from.slice(8)} to ${short(to, plain)}` : `${short(from, plain)} to ${short(to, plain)}`;
}
const place = (l: Location) => [l.label, l.address, l.lat != null && `${l.lat}, ${l.lon}`].filter(Boolean).join(", ");
/** A value as text; undefined for an empty one. */
export function inWords(lib: Library, q: Pick<Conflict, "collection" | "field">, value: unknown): string | undefined {
  if (value === null || value === undefined || value === "" || (Array.isArray(value) && !value.length)) return q.field === "parentId" && q.collection === "places" ? pathOf(lib, null) : undefined;
  const f = q.field;
  if (f === "parentId" && q.collection === "tripItems") return recordName(lib, "tripItems", String(value));
  if (f === "parentId" || f === "placeId") return pathOf(lib, value);
  if (f === "tripId") return recordName(lib, "trips", String(value));
  if (f === "rating") return `${"★".repeat(Number(value))} (${value} of 5)`;
  if (f === "date") return date(String(value));
  if (f === "duration") return duration(value as Place["duration"]);
  if (f === "season") { const s = value as Season; return [monthSpan(s.months), s.text].filter(Boolean).join(": "); }
  if (f === "parts") return (value as RoutePart[]).map((p, i) => `${i + 1}. ${[p.name, p.distanceKm != null && km(p.distanceKm), p.detour && "a detour"].filter(Boolean).join(", ")}`).join("\n");
  if (f === "arrival") { const a = value as Arrival; return [a.by && ways[a.by].name, a.text].filter(Boolean).join(": "); }
  if (f === "locations") return (value as Location[]).map(place).join("\n");
  if (f.startsWith("facts.")) { const x = value as Fact; return [x.text, x.source].filter(Boolean).join("\n"); }
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return typeof value === "object" ? JSON.stringify(value, null, 1) : String(value);
}

/** Cuts `text` into parts and says which of them `other` doesn't have, so that two long versions needn't be read twice. */
export function differing(text: string, other: string): { text: string; differs: boolean }[] {
  const a = text.split(/(\s+)/), b = other.split(/(\s+)/); let start = 0, end = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const x = a.slice(start, a.length - end), y = b.slice(start, b.length - end), out: { text: string; differs: boolean }[] = [];
  const add = (t: string, differs: boolean) => { const last = out.at(-1); if (last && last.differs === differs) last.text += t; else if (t) out.push({ text: t, differs }); };
  add(a.slice(0, start).join(""), false);
  if (x.length * y.length > 4_000_000) add(x.join(""), true); // too long to compare word by word
  else {
    const w = y.length + 1, t = new Uint16Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    for (let i = 0, j = 0; i < x.length;) {
      if (j < y.length && x[i] === y[j]) { add(x[i++], false); j++; } else if (j < y.length && t[i * w + j + 1] >= t[(i + 1) * w + j]) j++; else { add(x[i], !!x[i].trim()); i++; }
    }
  }
  add(a.slice(a.length - end).join(""), false);
  return out;
}
