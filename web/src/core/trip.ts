// What follows from a trip's outline: when each stop is, in which countries, and which date a tick gets. Nothing of it is stored.
import { distance, type Library } from "./library";
import type { Place, Trip, TripItem } from "../model.gen";

const DAY = 864e5, exact = (d?: string | null): d is string => !!d && /^\d{4}-\d\d-\d\d$/.test(d);
export const plus = (d: string, days: number) => new Date(Date.parse(d) + days * DAY).toISOString().slice(0, 10);
const between = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const span = (from: string, to?: string) => (to && to !== from ? `${from}/${to}` : from);
export const todayIs = () => new Date().toLocaleDateString("sv");

/** One stop with what is known about it. `from` and `to` are days, or `from` is as rough as it was entered. `day` is its first
 *  day, counted from the start of the trip. `nights` may follow from the next stop's date. */
export interface Stop { item: TripItem; place?: Place; name: string; n: number; from?: string; to?: string; nights?: number; day?: number }
export interface Section { country?: Place; stops: Stop[]; from?: string; to?: string; nights: number }

/** Alternatives that hold something: whole plans. A single place as an option is only a line. */
export const plansOf = (lib: Library, trip: Trip) => lib.itemsOf(trip.id).filter((i) => i.kind === "option" && lib.itemsOf(i.id).length > 0);
/** Where the outline starts: the chosen plan, the first one until another is chosen, or the trip itself. */
export function rootOf(lib: Library, trip: Trip, chosen?: string): string { const plans = plansOf(lib, trip); return (plans.find((o) => o.id === chosen) ?? plans[0])?.id ?? trip.id; }

const start = (trip: Trip) => { const d = trip.date?.split("/")[0]; return exact(d) ? d : undefined; };
/** The stops in order with their dates: the nights of one say when the next begins, unless that one has a date of its own. */
export function stopsOf(lib: Library, trip: Trip, chosen?: string): Stop[] {
  const items = lib.itemsOf(rootOf(lib, trip, chosen)).filter((i) => i.kind === "stop"), made = items.filter((i) => !i.skipped), begins = start(trip) ?? (exact(made[0]?.date?.split("/")[0]) ? made[0].date!.split("/")[0] : undefined);
  let at = begins, day: number | undefined = 1, n = 0;
  return items.map((item) => {
    const place = item.placeId ? lib.places.get(item.placeId) : undefined, stop: Stop = { item, place, name: place?.name ?? item.text ?? "", n: 0, nights: item.nights ?? undefined }; if (item.skipped) return stop;
    const next = made[n + 1]?.date?.split("/")[0], [own, end] = item.date?.split("/") ?? []; stop.n = ++n;
    if (own) { at = exact(own) ? own : undefined; day = at && begins ? between(begins, at) + 1 : undefined; }
    stop.from = at ?? own; stop.day = day;
    if (at && stop.nights === undefined) { const until = exact(end) ? end : exact(next) ? next : undefined; if (until && until >= at) stop.nights = between(at, until); }
    if (stop.nights === undefined) { at = undefined; day = undefined; return stop; }
    if (at) at = stop.to = plus(at, stop.nights); if (day) day += stop.nights;
    return stop;
  });
}
/** Stops that follow each other in one country. One that is only a word belongs to the country before it. */
export function sectionsOf(lib: Library, stops: Stop[]): Section[] {
  const out: Section[] = [];
  for (const s of stops) {
    const country = s.place && lib.country(s.place); let last = out.at(-1);
    if (!last || (country && last.country && country !== last.country)) out.push(last = { country, stops: [], nights: 0 });
    last.country ??= country; last.stops.push(s); if (s.item.skipped) continue;
    if (!last.nights && !last.from) last.from = s.from; last.to = s.to; last.nights += s.nights ?? 0;
  }
  return out;
}
export const nightsOf = (stops: Stop[]) => stops.reduce((n, s) => n + (s.item.skipped ? 0 : s.nights ?? 0), 0);
/** The nights that the trip's own dates have, when both are known. */
export function nightsPlanned(trip: Trip): number | undefined { const [a, b] = trip.date?.split("/") ?? []; return exact(a) && exact(b) ? between(a, b) : undefined; }

/** When a trip is: as it was entered, and otherwise as its stops say. */
export function tripDate(lib: Library, trip: Trip): string | undefined {
  if (trip.date && !exact(trip.date)) return trip.date;
  const made = stopsOf(lib, trip).filter((s) => !s.item.skipped), from = trip.date ?? made[0]?.from; if (!from) return undefined;
  const to = made.at(-1)?.to; return exact(from) && to && to > from ? span(from, to) : from;
}
/** When a trip was in an area, each time it came there; undefined when its stops don't say. */
export function timesIn(lib: Library, trip: Trip, area: Place): string[] | undefined {
  const stops = stopsOf(lib, trip).filter((s) => !s.item.skipped), here = (p?: Place) => !!p && (p === area || lib.path(p).includes(area)), out: { from: string; to?: string }[] = []; let was = false;
  if (!stops.some((s) => here(s.place)) || stops.every((s) => here(s.place))) return undefined;
  for (const s of stops) { const now = here(s.place); if (now && s.from) { if (was && out.length) out.at(-1)!.to = s.to; else out.push({ from: s.from, to: s.to }); } was = now; }
  return out.length ? out.map((x) => span(x.from, x.to)) : undefined;
}

/** The line, and what it stands in, from the inside out. */
export function around(lib: Library, item: TripItem): TripItem[] { const out: TripItem[] = []; for (let x: TripItem | undefined = item; x && !out.includes(x); x = x.parentId ? lib.item(x.parentId) : undefined) out.push(x); return out; }
/** The first and last day of a day's heading: counted from the start of its stop, or else of the trip. */
export function dayOf(lib: Library, trip: Trip, item: TripItem): { from: string; to?: string } | undefined {
  if (!item.day) return undefined;
  const all = around(lib, item), stop = all.find((x) => x.kind === "stop"), option = all.find((x) => x.kind === "option"), begins = stop ? stopsOf(lib, trip, option?.id).find((s) => s.item === stop)?.from : start(trip);
  return exact(begins) ? { from: plus(begins, item.day - 1), ...((item.days ?? 1) > 1 && { to: plus(begins, item.day - 2 + item.days!) }) } : undefined;
}
/** The date that a tick gives its visit: today, unless the day, the stop or the trip is already over. */
export function tickDate(lib: Library, item: TripItem, today = todayIs()): string | undefined {
  const trip = lib.trip(item.tripId); if (!trip) return today;
  const all = around(lib, item), day = all.find((x) => x.day), stop = all.find((x) => x.kind === "stop"), option = all.find((x) => x.kind === "option");
  const over = (d?: string) => { const to = d?.replaceAll("~", "").split("/").at(-1); return !!to && today.slice(0, to.length) > to; };
  const on = day && dayOf(lib, trip, day); if (on) { const d = span(on.from, on.to); return over(d) ? d : today; }
  const at = stop && stopsOf(lib, trip, option?.id).find((s) => s.item === stop); if (at?.from) { const d = span(at.from, at.to); if (over(d)) return d; if (lib.tripState(trip, today) !== "done") return today; }
  return lib.tripState(trip, today) === "done" ? tripDate(lib, trip) : today;
}

// ---- the lists on a trip's page
/** Lines that stand together: those without a day, a day, a heading, and at the end what is only for "if there is time". `depth`
 *  is 1 for a heading inside a day. A day that holds nothing yet has no `item`. */
export interface Group { key: string; kind: "plain" | "day" | "heading" | "choice" | "ifTime"; item?: TripItem; day?: number; dates?: { from: string; to?: string }; lines: TripItem[]; depth: number }
/** `days`: so many days are shown even when nothing is planned for them. */
export function groupsOf(lib: Library, trip: Trip, holder: string, days = 0): Group[] {
  const stop = lib.item(holder)?.kind === "stop" ? lib.item(holder) : undefined, plan = stop && around(lib, stop).find((x) => x.kind === "option"), begins = stop ? stopsOf(lib, trip, plan?.id).find((s) => s.item === stop)?.from : start(trip);
  const walk = (id: string, depth: number): Group[] => {
    const all = lib.itemsOf(id), lines = all.filter((i) => i.kind === "item" && !(i.ifTime && !depth)), choice = all.filter((i) => i.kind === "option" && !lib.itemsOf(i.id).length);
    const parts = all.filter((i) => i.kind === "day" || i.kind === "heading").flatMap((item): Group[] => { const [own, ...inner] = walk(item.id, depth + 1); return [{ ...own, key: item.id, kind: item.kind as "day" | "heading", item, depth: Math.min(depth, 1), ...(item.day && { day: item.day, dates: dayOf(lib, trip, item) }) }, ...inner]; });
    return [{ key: `${id}:plain`, kind: "plain", lines, depth }, ...(choice.length ? [{ key: `${id}:choice`, kind: "choice" as const, lines: choice, depth }] : []), ...parts];
  };
  const [plain, ...rest] = walk(holder, 0), later = lib.itemsOf(holder).filter((i) => i.kind === "item" && i.ifTime), taken = new Set(rest.flatMap((g) => (g.item?.day ? Array.from({ length: g.item.days ?? 1 }, (_, n) => g.item!.day! + n) : [])));
  const empty = Array.from({ length: days }, (_, n) => n + 1).filter((d) => !taken.has(d)).map((day): Group => ({ key: `${holder}:day${day}`, kind: "day", day, lines: [], depth: 0, ...(exact(begins) && { dates: { from: plus(begins, day - 1) } }) }));
  // The days in their order, whatever else stands between them.
  for (const g of empty) { const at = rest.findIndex((x) => !x.depth && x.day && x.day > g.day!), last = rest.findLastIndex((x) => !x.depth && x.day && x.day < g.day!); let end = last + 1; while (last >= 0 && rest[end]?.depth) end++; rest.splice(at >= 0 ? at : last >= 0 ? end : rest.length, 0, g); }
  return [plain, ...rest, { key: `${holder}:ifTime`, kind: "ifTime", lines: later, depth: 0 }];
}
/** How many days a list has: those of the stop, with the last one only where nothing follows, or those of the trip's dates. */
export function daysIn(trip: Trip, stop?: Stop, last = false): number | undefined {
  if (stop) return stop.nights === undefined ? undefined : Math.max(1, stop.nights + +last);
  const n = nightsPlanned(trip); return n === undefined ? (exact(trip.date) ? 1 : undefined) : n + 1;
}
/** Every line below something, whatever it stands in. */
export const linesIn = (lib: Library, id: string): TripItem[] => lib.itemsOf(id).flatMap((i) => (i.kind === "todo" ? [] : i.kind === "item" || (i.kind === "option" && !lib.itemsOf(i.id).length) ? [i] : linesIn(lib, i.id)));

// ---- the map
export interface Halt { id: string; name: string; at: [number, number]; n: number; on: boolean }
/** Where a stop is: its town, or the middle of what is seen from there. */
export const haltAt = (lib: Library, s: Stop): [number, number] | undefined => (s.place && lib.at(s.place)) ?? lib.middle(lib.placesIn(s.item.id)) ?? (s.place && lib.middle(lib.below(s.place.id)));
/** A way between two stops: the shortest over the globe, so that a long flight looks like one. Going on beyond 180 degrees keeps it whole. */
export function legTo([x1, y1]: [number, number], [x2, y2]: [number, number]): [number, number][] {
  const r = Math.PI / 180, unit = (x: number, y: number) => [Math.cos(y * r) * Math.cos(x * r), Math.cos(y * r) * Math.sin(x * r), Math.sin(y * r)], a = unit(x1, y1), b = unit(x2, y2), w = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  const steps = w < 0.05 || w > 3.1 ? 1 : Math.ceil(12 + w * 24), out: [number, number][] = [[x1, y1]];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, p = steps === 1 ? b : a.map((v, k) => (Math.sin((1 - t) * w) * v + Math.sin(t * w) * b[k]) / Math.sin(w)); let x = i === steps ? x2 : Math.atan2(p[1], p[0]) / r; const y = i === steps ? y2 : Math.asin(p[2]) / r;
    while (x - out.at(-1)![0] > 180) x -= 360; while (x - out.at(-1)![0] < -180) x += 360; out.push([x, y]);
  }
  return out;
}

// ---- finding what to add, and where it goes
const NEARBY = 30;
/** What could be seen from a stop, or on a trip without stops: my places in it, and those near it. */
export function toAdd(lib: Library, trip: Trip, stop?: Stop): { place: Place; km?: number }[] {
  const areas = stop ? (stop.place && lib.holds(stop.place) ? [stop.place] : []) : (trip.areaIds ?? []).flatMap((id) => lib.places.get(id) ?? []), here = lib.placesIn(stop?.item.id ?? trip.id), at = stop ? haltAt(lib, stop) : lib.middle(here);
  const inside = new Set(areas.flatMap((a) => lib.below(a.id))), near = at ? lib.nearTo(at, { count: 200, exclude: stop?.place?.id }).filter((x) => x.km <= NEARBY && !inside.has(x.place)) : [];
  // Without a place that says where the trip goes, the towns of what is in it already do.
  if (!areas.length && !at) for (const p of here) { const up = lib.parent(p); if (up) lib.below(up.id).forEach((x) => inside.add(x)); }
  const best = (p: Place) => -(lib.rating(p) ?? 0);
  return [...[...inside].sort((a, b) => best(a) - best(b) || a.name.localeCompare(b.name)).map((place) => ({ place })), ...near];
}
/** The stop from which a place is seen: the one whose town holds it, or the nearest. */
export function stopFor(lib: Library, trip: Trip, place: Place): Stop | undefined {
  const stops = stopsOf(lib, trip).filter((s) => !s.item.skipped), up = lib.path(place), at = lib.at(place);
  const holding = stops.filter((s) => s.place && (s.place === place || up.includes(s.place))).sort((a, b) => up.indexOf(b.place!) - up.indexOf(a.place!))[0]; if (holding) return holding;
  const near = at ? stops.flatMap((s) => { const to = haltAt(lib, s); return to ? [{ s, km: distance(at, to) }] : []; }).sort((a, b) => a.km - b.km)[0] : undefined;
  return near && near.km < 100 ? near.s : undefined;
}
