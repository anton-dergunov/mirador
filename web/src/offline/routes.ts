// The routes on this device: the light copy of every route file that a record names, so that each can be seen, shared and
// converted without internet (D98). It is the album of the pictures once more, for files that are only fetched.
import { useEffect, useSyncExternalStore } from "react";
import { engine, replica } from "../app";
import type { Files, LightRoute } from "../core/route";
import { routePath } from "../sync/server";
import { Album, type Shelf } from "./album";
import { keepUp, reachable } from "./pictures";

/** LIGHT in routes.py. With another form of the light copy, all of them are fetched again into a cache of a new name. */
const FORM = 2, CACHE = `routes-${FORM}`, nameIn = (url: string) => new URL(url).pathname.split("/")[3];
/** Marks a copy that has only the heights of its file, because the server couldn't ask for those of the terrain (D104). */
const FOR_NOW = "X-For-Now";
const shelf: Shelf = {
  names: async () => (await (await caches.open(CACHE)).keys()).map((r) => nameIn(r.url)),
  again: async () => { const cache = await caches.open(CACHE), all = await cache.keys(), marked = await Promise.all(all.map(async (r) => !!(await cache.match(r))?.headers.has(FOR_NOW))); return all.filter((_, i) => marked[i]).map((r) => nameIn(r.url)); },
  put: async (c, answer) => { const body = await answer.text(), light = JSON.parse(body) as LightRoute; await (await caches.open(CACHE)).put(routePath(c, FORM), new Response(body, { headers: { "Content-Type": "application/json", ...(light.heights !== "terrain" && { [FOR_NOW]: "1" }) } })); hold(c, light); },
  remove: async (c) => { await (await caches.open(CACHE)).delete(routePath(c, FORM)); },
};
const wanted = () => new Set(replica.data().routes.filter((r) => !r.deleted).flatMap((r) => r.parts.map((p) => p.file)));
export const routes = new Album({ db: replica.db, shelf, server: engine.server, token: () => replica.meta.token, reachable, wanted, fetched: (token, c) => engine.server.lightRoute(token, c, FORM) });

export const useRoutesHere = () => useSyncExternalStore(routes.subscribe, routes.getState);

// Those that were looked at are kept in memory, read once.
let read: Files = new Map(); const asked = new Set<string>(), watchers = new Set<() => void>(), watch = (f: () => void) => { watchers.add(f); return () => void watchers.delete(f); };
function hold(c: string, light: LightRoute) { read = new Map(read).set(c, light); asked.add(c); watchers.forEach((f) => f()); }
/** Reads what is stored. What isn't here yet comes with the album, and is then shown by itself. */
async function fetchStored(c: string) {
  if (asked.has(c)) return; asked.add(c);
  try { const found = await (await caches.open(CACHE)).match(routePath(c, FORM)); if (found) hold(c, (await found.json()) as LightRoute); else { asked.delete(c); void routes.goOn(); } } catch (e) { asked.delete(c); console.info("routes:", e); }
}
/** The routes that were read so far; those of `files` are read now. */
export function useRouteFiles(files: string[]): Files {
  const key = files.join(); useEffect(() => { for (const c of new Set(files)) void fetchStored(c); }, [key]);
  return useSyncExternalStore(watch, () => read);
}
export function startRoutes() { keepUp(routes, "routes"); void caches.keys().then((all) => { for (const n of all) if (n.startsWith("routes-") && n !== CACHE) void caches.delete(n); }); }
