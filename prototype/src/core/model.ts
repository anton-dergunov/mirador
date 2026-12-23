// The records, as in docs/data-model.md. Only what the mockups use.
export interface Rec { id: string; position?: number; deleted?: boolean }
export interface Location { label?: string; address?: string; lat?: number; lon?: number; precision?: "exact" | "approximate"; source?: string }
export interface Fact { text: string; source?: string; checkedAt?: string }
export type Rating = -1 | 1 | 2 | 3 | 4 | 5;
export interface Place extends Rec {
  name: string; otherNames?: string[]; parentId?: string; alsoIn?: string[]; categoryIds?: string[];
  state?: "inbox" | "proposed" | "rejected"; stateReason?: string; summary?: string; note?: string; rating?: Rating;
  locations?: Location[]; season?: { months?: number[]; text?: string }; duration?: { min: number; max?: number; unit: "h" | "d" };
  distanceKm?: number; ascentM?: number; facts?: Record<string, Fact>; countryCode?: string;
}
export interface Category extends Rec { name: string; group: string; builtIn?: "country" | "region" | "city" | "group" }
export type LinkKind = "official" | "programme" | "article" | "video" | "social" | "map" | "booking" | "other";
export interface Link extends Rec { url: string; title?: string; kind?: LinkKind; note?: string; placeId?: string; tripId?: string; categoryId?: string }
export interface Page extends Rec { title: string; body: string; placeId?: string; tripId?: string }
export interface Picture extends Rec { file: string; placeId?: string; w?: number; h?: number; source?: string; credit?: string; licence?: string }
export interface Route extends Rec { placeId?: string; name?: string; distanceKm?: number; lines: [number, number][][]; source?: string }
export interface Visit extends Rec { placeId: string; date?: string; note?: string; tripId?: string }
export interface Trip extends Rec { name: string; date?: string; areaIds?: string[]; note?: string; outcome?: "done" | "dropped" }
export interface TripItem extends Rec {
  tripId: string; parentId?: string; kind: "option" | "day" | "heading" | "item"; placeId?: string; text?: string; note?: string;
  day?: number; dayEnd?: number; nights?: number; time?: string; timeEnd?: string; ifTime?: boolean; done?: boolean;
}
export interface Version { text: string; device: string; at: string }
export interface Conflict extends Rec { placeId: string; field: "note"; mine: Version; theirs: Version; answered?: boolean }

export interface Collections {
  categories: Category; places: Place; links: Link; pages: Page; pictures: Picture; routes: Route;
  visits: Visit; trips: Trip; tripItems: TripItem; conflicts: Conflict;
}
export type Name = keyof Collections;
export type Data = { [K in Name]: Collections[K][] };
export const names: Name[] = ["categories", "places", "links", "pages", "pictures", "routes", "visits", "trips", "tripItems", "conflicts"];
