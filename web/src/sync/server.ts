// The requests to the server. Everything else reads from the device.
import { SCHEMA_VERSION } from "../model.gen";
import type { Sent } from "./replica";
import type { Box } from "../offline/box";
import type { Area, Listing, Sizes } from "../offline/keeper";
import type { Route } from "../model.gen";
import type { Grouped, Reply, Restored } from "./types";

/** The size of a picture that devices show and keep, and the picture itself. */
export const viewPath = (checksum: string) => `/api/files/${checksum}/view`, fullPath = (checksum: string) => `/api/files/${checksum}`;
/** The light copy of a route file. Its form is in the address, because an answer is kept for good. */
export const routePath = (checksum: string, form: number) => `/api/files/${checksum}/route?form=${form}`;
/** What some route files are together, as the server proposes it: `arrange` in routes.py. */
export interface Variant { name: string | null; source: string | null; parts: Route["parts"]; start: [lon: number, lat: number] }
export interface Arranged { variants: Variant[]; twice: string[] }

/** The server answered, but not with what was asked for. No answer at all is any other error. */
export class ServerError extends Error {
  constructor(readonly status: number, message: string, readonly body: Record<string, unknown> = {}) { super(message); }
}
export interface Everything { datasetId: string; revision: number; restored?: Restored | null; records: Grouped }

/** One that was found on the internet. `same`: it looks like the picture that the place has. */
export interface FoundPicture { id: string; source: string; title: string; width: number; height: number; same: boolean }
export interface PictureRound { found: FoundPicture[]; failed: string[]; more: boolean }
export interface PictureAsk { text: string; links: { url: string; kind?: string | null }[]; at?: [number, number]; round: number; like?: string }
/** A picture as the server stored it, and where it is from. */
export interface TakenPicture { checksum: string; width: number; height: number; source?: string | null; credit?: string | null }

/** What can be looked up, and the calls to Google of this month. `used` is null when the server can't count them. */
export interface AboutLookups { reads: boolean; google: { key: boolean; on: boolean; used: number | null; most: number } }

/** What is known of a place whose details are looked up. `at` is latitude, longitude. */
export interface DetailsAsk { names: string[]; area: string; links: { url: string; kind?: string | null }[]; at?: [number, number] }
/** One value that was found: `Row` in lookup.py. `sure`: it may be ticked beforehand. `quotes` are the words it was read from. */
interface Detail { source: string; url: string; quotes: string[]; byModel: boolean; sure: boolean; also: string[] }
export type FoundDetail = Detail & ({ kind: "site" | "summary" | "opening" | "price" | "booking" | "access" | "transport"; value: string } | { kind: "duration"; value: { min: number; max?: number; unit: "h" | "d" } } | { kind: "location"; value: { lat: number; lon: number; precision: "exact"; source: string; address?: string } });
export interface Details { found: FoundDetail[]; failed: { source: string; why: string }[]; closed: "for good" | "for now" | null }

/** The places that a page names, as they are written there. The English names are a model's, only to search with, and empty if
 *  the page has them. `why` says why there are none, if it couldn't be read. */
export interface NamedPlace { name: string; area: string; english?: string; englishArea?: string }
export interface LinkRead { title: string; places: NamedPlace[]; why: string | null }

export class Server {
  constructor(private root = "", private get: typeof fetch = (...a) => fetch(...a)) {}

  private async ask<T>(path: string, limit: number, token?: string, body?: unknown, method = body === undefined ? "GET" : "POST"): Promise<T> {
    const answer = await this.get(this.root + path, {
      method, signal: AbortSignal.timeout(limit), cache: "no-store",
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await answer.json().catch(() => undefined)) as Record<string, unknown> | undefined;
    if (!answer.ok) throw new ServerError(answer.status, String(json?.message ?? json?.detail ?? `the server answered ${answer.status}`), json);
    if (!json) throw new Error("the answer isn't from Mirador");
    return json as T;
  }

  pair = (code: string) => this.ask<{ token: string; device: { name: string } }>("/api/pair", 20_000, undefined, { code });
  everything = (token: string) => this.ask<Everything>("/api/records", 120_000, token);
  mapSettings = (token: string) => this.ask<{ protomapsKey: string | null }>("/api/map", 10_000, token);
  // Map areas: the server cuts them, and each device keeps what it wants. A size takes the server a few seconds.
  maps = (token: string) => this.ask<Listing>("/api/maps", 10_000, token);
  mapSizes = (token: string, box: Box) => this.ask<Sizes>("/api/maps/estimate", 100_000, token, { box });
  addMap = (token: string, name: string, box: Box) => this.ask<Area>("/api/maps", 100_000, token, { name, box });
  addWorld = (token: string) => this.ask<Area>("/api/maps/world", 100_000, token, {});
  updateMap = (token: string, id: string) => this.ask<Area>(`/api/maps/${id}/update`, 20_000, token, {});
  removeMap = (token: string, id: string) => this.ask<unknown>(`/api/maps/${id}`, 20_000, token, undefined, "DELETE");
  mapFile = (name: string) => `${this.root}/api/maps/files/${name}`;
  aboutLookups = (token: string) => this.ask<AboutLookups>("/api/lookup", 10_000, token);
  lookUp = (token: string, ask: DetailsAsk) => this.ask<Details>("/api/lookup", 60_000, token, ask);      // The server itself stops waiting after 45 seconds.
  readLink = (token: string, url: string) => this.ask<LinkRead>("/api/lookup/link", 60_000, token, { url });
  // Pictures. The server finds them, and fetches the one that is chosen; every device keeps the size it shows.
  findPictures = (token: string, ask: PictureAsk) => this.ask<PictureRound>("/api/pictures/search", 30_000, token, ask);
  takePicture = (token: string, which: { id: string } | { url: string }) => this.ask<TakenPicture>("/api/pictures/take", 60_000, token, which);
  pictureSizes = (token: string) => this.ask<Record<string, [number, number]>>("/api/files?sizes=1", 30_000, token);
  sendPicture = (token: string, checksum: string, data: ArrayBuffer) => this.raw(`/api/files/${checksum}`, 600_000, token, data);
  viewPicture = (token: string, checksum: string) => this.raw(viewPath(checksum), 60_000, token);
  // Route files. The server reads them, measures them on the terrain, and says what they are together.
  sendFile = this.sendPicture;
  arrange = (token: string, files: { checksum: string; name: string }[], how?: "stages" | "variants") => this.ask<Arranged>("/api/routes/arrange", 120_000, token, { files, how: how ?? null });
  lightRoute = (token: string, checksum: string, form: number) => this.raw(routePath(checksum, form), 60_000, token);
  wholeFile = (token: string, checksum: string) => this.raw(fullPath(checksum), 120_000, token);
  private async raw(path: string, limit: number, token: string, body?: ArrayBuffer) {
    const answer = await this.get(this.root + path, { method: body ? "PUT" : "GET", signal: AbortSignal.timeout(limit), headers: { Authorization: `Bearer ${token}` }, body });
    if (!answer.ok) { const said = (await answer.json().catch(() => undefined)) as Record<string, unknown> | undefined; throw new ServerError(answer.status, String(said?.message ?? said?.detail ?? `the server answered ${answer.status}`), said); }
    return answer;
  }
  async sync(token: string, sent: Sent): Promise<Reply> {
    const changes = sent.changes.map(({ id, at, message, ops }) => ({ id, at, message, ops }));
    const reply = await this.ask<Reply>("/api/sync", sent.datasetId ? 25_000 : 120_000, token, { schemaVersion: SCHEMA_VERSION, datasetId: sent.datasetId ?? null, cursor: sent.cursor, changes });
    if (typeof reply.datasetId !== "string" || typeof reply.cursor !== "number" || !reply.records || !Array.isArray(reply.results)) throw new Error("the answer isn't from Mirador");
    return reply;
  }
}
