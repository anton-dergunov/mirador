// Everything that is worked out from the records and never stored: the tree, counts, what is visited, seasons.
import { continentOf, continents } from "./continents";
import type { Category, Conflict, Link, Page, Picture, Place, Route, Trip, TripItem, Visit } from "../model.gen";
import type { Data, Name, Rec } from "../sync/types";
import { lengthOf } from "./route";
import { tripDate } from "./trip";

export type Rating = NonNullable<Place["rating"]>;

const by = <T,>(list: T[], key: (x: T) => string | null | undefined) => {
  const map = new Map<string, T[]>();
  for (const x of list) { const k = key(x); if (k) (map.get(k) ?? map.set(k, []).get(k)!).push(x); }
  return map;
};
const live = <T extends { id: string; deleted?: boolean }>(list: T[]) => list.filter((x) => !x.deleted);
/** By position, then as they were made: a list keeps its order on every device. */
const inOrder = <T extends { position?: number; createdAt?: string | null; id: string; deleted?: boolean }>(list: T[]) =>
  live(list).sort((a, b) => (a.position ?? 0) - (b.position ?? 0) || (a.createdAt ?? "9").localeCompare(b.createdAt ?? "9") || a.id.localeCompare(b.id));
const none: never[] = [];
/** Pixels on the longer side: a smaller picture looks lost on a page. */
const SMALL = 400;
/** Where a place stands in an area's list: each area that shows it has an order of its own. Without one it comes last. */
export const positionIn = (p: Place, area: string) => (!p.alsoIn?.includes(area) || (p.parentId || "top") === area ? p.position : p.alsoPositions?.[area]) || undefined;

/** `groups` are broad types; `categories` narrow the groups they belong to. `season`: only what is in season now. `proposals`:
 *  what agents suggested is shown among the places, or alone; otherwise it is left out (D53). */
export interface Filter { proposals?: "with" | "only"; visited?: "yes" | "no"; rating?: Rating; groups?: string[]; categories?: string[]; season?: boolean }
export const isFiltering = (f: Filter) => !!(f.proposals === "only" || f.visited || f.rating || f.groups?.length || f.season);

const letters: Record<string, string> = { ø: "o", ł: "l", đ: "d", ð: "d", ß: "ss", æ: "ae", œ: "oe", ı: "i", þ: "th" };
/** For comparing: without accents and capitals, also for the letters that Unicode doesn't take apart. */
export const plain = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[øłđðßæœıþ]/g, (c) => letters[c]);

export interface Group { category?: Category; places: Place[] }
/** A place that was found. When it wasn't by its name, `where` and `text` say what matched. */
export interface Hit { place: Place; where?: string; text?: string }
export interface Programmes { area?: Place; places: { place: Place; links: Link[] }[] }

export const GROUP_ABOVE = 30;
/** The number above which a list groups itself, shared by all devices. 0 stands for never. */
export function groupNumber(data: Data): number {
  const n = data.settings.find((s) => s.key === "groupAbove" && !s.deleted)?.value;
  return typeof n === "number" && n >= 0 ? n : GROUP_ABOVE;
}

/** What can be searched, by where it stands. Kept for as long as the record is the same, so an edit doesn't prepare everything again. */
interface Part { where: string; text: string; plain: string }
const prepared = new WeakMap<object, Part[]>();
function parts(record: object, make: () => [string, string | null | undefined][]): Part[] {
  const known = prepared.get(record); if (known) return known;
  const list = make().flatMap(([where, text]) => (text ? [{ where, text, plain: plain(text) }] : []));
  prepared.set(record, list);
  return list;
}
/** The words around the one that was found. */
function around(text: string, word: string): string {
  const line = text.split("\n").find((l) => plain(l).includes(word)) ?? text, words = line.trim().split(/\s+/), at = words.findIndex((w) => plain(w).includes(word));
  return at > 5 ? `… ${words.slice(at - 3).join(" ")}` : words.join(" ");
}

export class Library {
  readonly places = new Map<string, Place>();
  readonly categories: Map<string, Category>;
  readonly trips: Trip[];
  /** Open questions about records that are still there. */
  readonly questions: Conflict[];
  private kids: Map<string, Place[]>; private visits: Map<string, Visit[]>; private links: Map<string, Link[]>;
  private pages: Map<string, Page[]>; private pictures: Map<string, Picture[]>; private routesOf: Map<string, Route[]>;
  private items: Map<string, TripItem[]>; private byId = new Map<string, Trip>(); private itemById = new Map<string, TripItem>();
  private belowCache = new Map<string, Place[]>(); private sibling?: Library;
  /** The collection alone, also seen from the library that shows proposals. */
  readonly own: Library;

  constructor(readonly data: Data, readonly groupAbove = groupNumber(data), readonly month = new Date().getMonth() + 1, readonly grouped: Record<string, boolean> = {}, own?: Library) {
    this.own = own ?? this;
    this.categories = new Map(inOrder(data.categories).map((c) => [c.id, c]));
    const all = inOrder(data.places);
    for (const p of all) this.places.set(p.id, p);
    const shown = all.filter((p) => !this.hidden(p));
    this.kids = by(shown, (p) => p.parentId || "top");
    for (const p of shown) for (const area of p.alsoIn ?? none) {
      const list = this.kids.get(area) ?? this.kids.set(area, []).get(area)!;
      if (!list.includes(p)) list.push(p);
    }
    for (const [area, list] of this.kids) { const at = (p: Place) => positionIn(p, area) ?? Number.MAX_VALUE; list.sort((a, b) => at(a) - at(b)); }
    this.visits = by(live(data.visits), (v) => v.placeId);
    const owner = (x: { placeId?: string | null; tripId?: string | null }) => x.placeId ?? x.tripId;
    this.links = by(inOrder(data.links), owner); this.pages = by(inOrder(data.pages), owner);
    this.pictures = by(inOrder(data.pictures), (x) => x.placeId); this.routesOf = by(inOrder(data.routes), (x) => x.placeId);
    this.trips = live(data.trips); for (const t of this.trips) this.byId.set(t.id, t);
    const items = inOrder(data.tripItems); for (const i of items) this.itemById.set(i.id, i);
    this.items = by(items, (i) => i.parentId ?? i.tripId);
    this.questions = live(data.conflicts).filter((c) => { const r = this.record(c.collection, c.recordId); return r && !r.deleted; });
  }

  /** Whether Google may be asked when details are looked up: one switch for all devices, and on unless it was turned off. */
  get asksGoogle(): boolean { return this.data.settings.find((s) => s.key === "googleLookups" && !s.deleted)?.value !== false; }
  /** The same places with the proposed ones where they would stand: for lists, search and the map. Everything that decides
   *  something, such as a guess for a new place, asks the collection. */
  withProposals = (): Library => (this.own !== this ? this : (this.sibling ??= new Library(this.data, this.groupAbove, this.month, this.grouped, this)));
  private hidden = (p: Place) => !!p.state && !(p.state === "proposed" && this.own !== this);

  record = (collection: string, id: string): Rec | undefined => (this.data[collection as Name] as unknown as Rec[] | undefined)?.find((r) => r.id === id);

  // ---- the tree
  /** The area it is in, by a name that others know too: a group of areas is only in this collection. */
  areaName = (p: Place) => this.path(p).findLast((x) => this.category(x)?.builtIn !== "group")?.name;
  /** Its name with that of its area, as one would type it into a search. */
  named = (p: Place) => [p.name, this.areaName(p)].filter(Boolean).join(", ");
  children = (id = "top"): Place[] => this.kids.get(id) ?? none;
  parent = (p: Place) => (p.parentId ? this.places.get(p.parentId) : undefined);
  path(p: Place): Place[] {
    const out: Place[] = [];
    for (let x = this.parent(p); x && !out.includes(x); x = this.parent(x)) out.unshift(x);
    return out;
  }
  /** What the owner turned down. It is kept, and shown only in its own list. */
  rejected = () => [...this.places.values()].filter((p) => p.state === "rejected").sort((a, b) => a.name.localeCompare(b.name));
  /** What an agent suggested and nobody has decided yet, in an area or anywhere. */
  proposed = (area?: Place) => [...this.places.values()].filter((p) => p.state === "proposed" && (!area || this.path(p).includes(area))).sort((a, b) => a.name.localeCompare(b.name));
  category = (p: Place) => (p.categoryIds?.[0] ? this.categories.get(p.categoryIds[0]) : undefined);
  isArea = (p: Place) => !!this.category(p)?.builtIn;
  /** Opens as a list: every built-in area, and anything else that holds places. */
  holds = (p: Place) => this.isArea(p) || this.children(p.id).length > 0;
  country = (p: Place) => [p, ...this.path(p).toReversed()].find((x) => x.countryCode);

  /** The real places under an area, each once, however many of its areas show it. */
  below(id: string): Place[] {
    const known = this.belowCache.get(id);
    if (known) return known;
    const seen = new Set<string>(), out: Place[] = [];
    const walk = (x: string) => {
      for (const p of this.children(x)) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        if (!this.isArea(p)) out.push(p);
        walk(p.id);
      }
    };
    walk(id); this.belowCache.set(id, out);
    return out;
  }

  /** How many places an area has in the collection, and apart from them how many proposed ones are shown there. */
  counts(id: string): { count: number; proposed: number } { const count = this.own.below(id).length; return { count, proposed: this.below(id).length - count }; }

  /** Countries by continent, then what belongs to no country. */
  top(): { name: string; places: Place[] }[] {
    const groups = by(this.children(), (p) => continentOf(p.countryCode));
    return continents.filter((c) => groups.has(c)).map((name) => {
      const places = groups.get(name)!;
      return { name, places: name === "Elsewhere" ? places : places.toSorted((a, b) => this.own.below(b.id).length - this.own.below(a.id).length || a.name.localeCompare(b.name)) };
    });
  }

  /** Whether an area's own places are grouped: as chosen for it on this device, otherwise when there are many. */
  isGrouped = (area: string | undefined, places: Place[]) => this.grouped[area ?? "top"] ?? (!!this.groupAbove && places.length > this.groupAbove);
  /** A long list groups itself by first category; a short one stays as it is. */
  groups(places: Place[], area?: string): Group[] | undefined {
    if (!places.length || !this.isGrouped(area, places)) return undefined;
    const groups = by(places, (p) => p.categoryIds?.[0] ?? "none");
    return [...this.categories.values()].filter((c) => groups.has(c.id)).map((category): Group => ({ category, places: groups.get(category.id)! }))
      .concat(groups.has("none") ? [{ places: groups.get("none")! }] : []);
  }

  /** The groups that an area's list shows, whatever is filtered. Its links about one of these stand there. */
  private groupsIn = (area: string) => new Set(this.groups(this.children(area).filter((p) => !this.isArea(p)), area)?.map((g) => g.category?.id));
  linksAbout = (area: string, category?: string): Link[] => (category ? this.linksOf(area).filter((l) => l.categoryId === category) : none);
  /** The links that no group of the list shows. */
  linksLeft(area: string): Link[] { const shown = this.groupsIn(area); return this.linksOf(area).filter((l) => !l.categoryId || !shown.has(l.categoryId)); }
  /** Every programme to look through, by the area the place is in. */
  programmes(within?: Place): Programmes[] {
    const inside = within && new Set([within, ...this.below(within.id)]);
    const found = [...this.places.values()].filter((p) => !this.hidden(p) && (!inside || inside.has(p) || this.path(p).includes(within!)))
      .map((place) => ({ place, links: this.linksOf(place.id).filter((l) => l.kind === "programme") })).filter((x) => x.links.length);
    const name = (p?: Place) => (p ? [...this.path(p), p].map((x) => x.name).join(" ") : "\uffff");
    return [...by(found, (x) => x.place.parentId || "top")].map(([id, places]) => ({ area: this.places.get(id), places })).sort((a, b) => name(a.area).localeCompare(name(b.area)));
  }

  // ---- one place
  rating = (p: Place): Rating | undefined => p.rating ?? undefined;
  visitsOf = (p: Place): Visit[] => {
    return (this.visits.get(p.id) ?? none).toSorted((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  };
  visited = (p: Place) => this.visitsOf(p).length > 0;
  /** An area counts as visited when I have been to it, or to anything in it. */
  visitedBelow = (p: Place) => this.below(p.id).filter(this.visited).length;
  season(p: Place): { months?: number[]; text?: string | null; from?: Place } | undefined {
    if (p.season) return p.season;
    const areas = [...this.path(p).toReversed(), ...(p.alsoIn ?? none).map((id) => this.places.get(id)!)].filter((x) => x?.season);
    if (!areas.length) return undefined;
    return { months: [...new Set(areas.flatMap((x) => x.season!.months ?? none))].sort((a, b) => a - b), text: areas.map((x) => x.season!.text).filter(Boolean).join("; ") || undefined, from: areas[0] };
  }
  inSeason = (p: Place) => !!this.season(p)?.months?.includes(this.month);
  linksOf = (id: string): Link[] => this.links.get(id) ?? none;
  pagesOf = (id: string): Page[] => this.pages.get(id) ?? none;
  picturesOf = (p: Place): Picture[] => this.pictures.get(p.id) ?? none;
  routes = (p: Place): Route[] => this.routesOf.get(p.id) ?? none;
  /** How long a walk or trail is: as it was typed, or else the length of its first route. */
  long = (p: Place): number | undefined => p.distanceKm ?? (this.routes(p)[0] && lengthOf(this.routes(p)[0]));
  /** Its own picture. An area never borrows one from what is in it: that made it unclear which of the two was meant. */
  cover = (p: Place): Picture | undefined => this.picturesOf(p)[0];
  /** Whose picture is asked for: a country has one of its own, and so has every place, but not the regions and towns between. */
  private pictured(area?: Place): Place[] { const lands = area ? [area] : this.children(); return [...new Set([...lands.filter((p) => p.countryCode || (area && !this.isArea(p))), ...this.below(area?.id ?? "top")])]; }
  /** Those that have none yet, countries first. One that is to have none isn't asked for again. */
  withoutPicture = (area?: Place): Place[] => this.pictured(area).filter((p) => !p.noPicture && !this.cover(p));
  /** Those with a small one, unless it was looked at and kept. */
  smallPictures = (size: (file: string) => [number, number] | undefined): Place[] => this.pictured().filter((p) => { const x = this.cover(p), s = x && !x.keepSmall && size(x.file); return !!s && Math.max(...s) < SMALL; });
  at = (p: Place): [number, number] | undefined => { const l = p.locations?.find((x) => x.lat != null); return l && [l.lon!, l.lat!]; };
  /** The middle of several places; one far from the others doesn't move it. */
  middle(places: Place[]): [number, number] | undefined {
    const all = places.flatMap((p) => { const at = this.at(p); return at ? [at] : []; }), mid = (k: 0 | 1) => all.map((x) => x[k]).sort((a, b) => a - b)[all.length >> 1];
    return all.length ? [mid(0), mid(1)] : undefined;
  }
  /** Every place that has a location, areas and proposals left out. */
  located = (): { place: Place; at: [number, number] }[] => [...this.places.values()].flatMap((place) => { const at = this.hidden(place) || this.isArea(place) ? undefined : this.at(place); return at ? [{ place, at }] : []; });
  /** The places nearest to a point, with their distance: not areas, and fitting the filter if there is one. */
  nearTo(at: [number, number], { filter, count = 50, exclude }: { filter?: Filter; count?: number; exclude?: string } = {}): { place: Place; km: number }[] {
    const on = !!filter && isFiltering(filter);
    return this.located().filter(({ place: x }) => x.id !== exclude && (!on || this.matches(x, filter)))
      .map(({ place, at: there }) => ({ place, km: distance(at, there) })).sort((a, b) => a.km - b.km).slice(0, count);
  }
  near(p: Place, count = 6): { place: Place; km: number }[] {
    const here = this.at(p);
    return here ? this.nearTo(here, { count, exclude: p.id }).filter((x) => x.km < 60) : none;
  }
  questionsOn = (id: string) => this.questions.filter((q) => q.recordId === id);

  // ---- trips
  trip = (id: string) => this.byId.get(id);
  item = (id: string) => this.itemById.get(id);
  itemsOf = (id: string): TripItem[] => this.items.get(id) ?? none;
  /** Trips to a place; for an area, also those to anything in it. */
  tripsOf(p: Place): Trip[] {
    const here = (x?: Place): boolean => !!x && (x === p || this.path(x).includes(p));
    return this.trips.filter((t) => t.areaIds?.some((id) => here(this.places.get(id))) || this.placesIn(t.id).some(here));
  }
  tripState(t: Trip, today = new Date().toISOString().slice(0, 10)): "idea" | "planned" | "now" | "done" {
    if (t.outcome) return "done";
    const date = tripDate(this, t); if (!date) return "idea";
    const [from, to = from] = date.replaceAll("~", "").split("/");
    const n = Math.min(from.length, 10), m = Math.min(to.length, 10);
    // "2026" alone says when it is planned for, not that it is going on now.
    return today.slice(0, n) < from ? "planned" : today.slice(0, m) > to ? "done" : to.length === 4 ? "planned" : "now";
  }
  /** What is coming, what has no date yet, and what is over, by year. */
  tripGroups(today?: string): { name: string; trips: Trip[] }[] {
    const state = (t: Trip) => this.tripState(t, today), when = (t: Trip) => tripDate(this, t) ?? "";
    const ahead = this.trips.filter((t) => state(t) === "planned" || state(t) === "now").sort((a, b) => when(a).localeCompare(when(b)));
    const past = by(this.trips.filter((t) => state(t) === "done").sort((a, b) => when(b).localeCompare(when(a))), (t) => when(t).slice(0, 4) || "Some time ago");
    return [{ name: "Planned", trips: ahead }, { name: "Ideas", trips: this.trips.filter((t) => state(t) === "idea") }, ...[...past].map(([name, trips]) => ({ name, trips }))].filter((g) => g.trips.length);
  }
  ticked = (i: TripItem) => (i.placeId ? (this.visits.get(i.placeId) ?? none).some((v) => v.tripId === i.tripId) : !!i.done);
  placesIn(id: string): Place[] {
    const out = new Set<Place>();
    const walk = (x: string) => { for (const i of this.itemsOf(x)) { if (i.skipped) continue; const p = i.placeId && this.places.get(i.placeId); if (p) out.add(p); walk(i.id); } };
    walk(id);
    return [...out];
  }

  // ---- finding
  private wanted(id: string, f: Filter) {
    const group = this.categories.get(id)?.group ?? "", narrowed = f.categories?.some((c) => this.categories.get(c)?.group === group);
    return f.groups!.includes(group) && (!narrowed || f.categories!.includes(id));
  }
  matches(p: Place, f: Filter): boolean {
    if (f.proposals === "only" && p.state !== "proposed") return false;
    if (f.visited && this.visited(p) !== (f.visited === "yes")) return false;
    if (f.rating && (this.rating(p) ?? 0) < f.rating) return false;
    if (f.groups?.length && !p.categoryIds?.some((c) => this.wanted(c, f))) return false;
    return !f.season || this.inSeason(p);
  }
  /** Everything written about a place, its name first. */
  private written(p: Place): Part[] {
    return [
      ...parts(p, () => [["", p.name], ["", p.otherNames?.join(", ")], ["My note", p.note], ["Description", p.summary],
        ...Object.values(p.facts ?? {}).map((f): [string, string] => ["Details", f.text]), ["Location", p.locations?.flatMap((l) => [l.label, l.address]).filter(Boolean).join(", ")], ["Season", p.season?.text]]),
      ...(p.categoryIds ?? none).flatMap((id) => { const c = this.categories.get(id); return c ? parts(c, () => [["Category", c.name]]) : []; }),
      ...this.linksOf(p.id).flatMap((l) => parts(l, () => [["Link", l.title], ["Link", l.note], ["Link", l.url]])),
      ...this.pagesOf(p.id).flatMap((x) => parts(x, () => [["Text", x.title], ["Text", x.body]])),
      ...this.routes(p).flatMap((r) => parts(r, () => [["Route", r.name], ["Route", r.note], ["Route", r.parts.flatMap((x) => x.name ?? []).join("\n")]])),
      ...(this.visits.get(p.id) ?? none).flatMap((v) => parts(v, () => [["Visit", v.note]])),
    ];
  }
  /** All words have to be there, in any order. The name of an area helps to narrow ("castle norland"), but alone it finds only itself.
   *  Names that start with the text come first, then other names, then the rest. */
  search(text: string): Hit[] {
    const whole = plain(text.trim()), words = whole.split(/\s+/);
    if (!whole) return none;
    const hits: { hit: Hit; score: number }[] = [];
    for (const place of this.places.values()) {
      if (this.hidden(place)) continue;
      const own = this.written(place), missing = words.filter((w) => !own.some((x) => x.plain.includes(w)));
      if (missing.length === words.length) continue;
      if (missing.length) { const above = plain(this.path(place).map((x) => x.name).join(" ")); if (!missing.every((w) => above.includes(w))) continue; }
      const names = own.filter((x) => !x.where), others = words.filter((w) => !missing.includes(w) && !names.some((x) => x.plain.includes(w)));
      // The text that says most of what was asked for.
      let part: Part | undefined, most = 0;
      if (others.length) for (const x of own) { const n = others.filter((w) => x.plain.includes(w)).length; if (n > most) { part = x; most = n; } }
      const longest = part && others.filter((w) => part!.plain.includes(w)).sort((a, b) => b.length - a.length)[0];
      hits.push({ hit: part ? { place, where: part.where, text: around(part.text, longest!) } : { place }, score: part ? 3 : names[0].plain.startsWith(whole) ? 0 : names[0].plain.includes(whole) ? 1 : 2 });
    }
    return hits.sort((a, b) => a.score - b.score || a.hit.place.name.localeCompare(b.hit.place.name)).map((x) => x.hit);
  }
  searchTrips(text: string): Trip[] {
    const words = plain(text.trim()).split(/\s+/).filter(Boolean);
    if (!words.length) return none;
    const written = (t: Trip) => {
      const out = [t.name, t.note]; const walk = (id: string) => { for (const i of this.itemsOf(id)) { out.push(i.text, i.note); walk(i.id); } };
      walk(t.id);
      return plain(out.filter(Boolean).join("\n"));
    };
    return this.trips.filter((t) => { const all = written(t); return words.every((w) => all.includes(w)); });
  }
}

export function distance(a: [number, number], b: [number, number]): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
