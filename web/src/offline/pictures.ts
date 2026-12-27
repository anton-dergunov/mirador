// The album of this device, wired to the server and to the browser.
import { useSyncExternalStore } from "react";
import { engine, replica } from "../app";
import { viewPath } from "../sync/server";
import { Album, type Shelf, type Size } from "./album";

/** The service worker answers from the same cache (vite.config.ts). */
const CACHE = "views", BEFORE = "pictures", SIZES = "mirador-picture-sizes", nameIn = (url: string) => new URL(url).pathname.split("/")[3];
const shelf: Shelf = {
  names: async () => (await (await caches.open(CACHE)).keys()).map((r) => nameIn(r.url)),
  put: async (c, answer) => (await caches.open(CACHE)).put(viewPath(c), answer),
  remove: async (c) => { await (await caches.open(CACHE)).delete(viewPath(c)); },
};
/** How much room they take, for Settings. */
export async function pictureBytes() { const all = await (await caches.open(CACHE)).matchAll(); return all.reduce((n, r) => n + (Number(r.headers.get("content-length")) || 0), 0); }

function readSizes() { try { return new Map(Object.entries(JSON.parse(localStorage.getItem(SIZES) ?? "{}") as Record<string, Size>)); } catch { return new Map<string, Size>(); } }
const keepSizes = (sizes: Map<string, Size>) => { try { localStorage.setItem(SIZES, JSON.stringify(Object.fromEntries(sizes))); } catch { /* they are asked for again */ } };
export const reachable = () => ["idle", "syncing"].includes(engine.getStatus().state);
export const album = new Album({ db: replica.db, shelf, server: engine.server, token: () => replica.meta.token, reachable, sizes: readSizes(), keepSizes,
  wanted: () => new Set(replica.data().pictures.filter((x) => !x.deleted).map((x) => x.file)) });
export const useAlbum = () => useSyncExternalStore(album.subscribe, album.getState);

export const startPictures = () => keepUp(album, "pictures", () => void caches.delete(BEFORE)); /* what earlier versions kept: the originals that were seen */
/** Lets an album go on once at the start, and whenever there may be something to do. */
export function keepUp(album: Album, collection: "pictures" | "routes", complete = () => {}) {
  const on = () => { if (document.visibilityState === "visible") void album.goOn().then((all) => { if (all) complete(); }); };
  void album.load().then(on); addEventListener("online", on); document.addEventListener("visibilitychange", on);
  let last: { id: string }[] = replica.data()[collection], reached = reachable(), soon: ReturnType<typeof setTimeout> | undefined;
  const later = () => { clearTimeout(soon); soon = setTimeout(on, 400); };
  replica.subscribe(() => { const now: { id: string }[] = replica.data()[collection]; if (now.length !== last.length || now.some((x, i) => x !== last[i])) later(); last = now; });
  engine.subscribe(() => { const before = reached; reached = reachable(); if (reached && !before) later(); });
}
