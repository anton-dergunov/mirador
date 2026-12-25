// The stored maps of this device, wired to the server and to the browser. Without React, and without the map itself.
import { engine, replica } from "../app";
import { onPrefs, prefs } from "../core/prefs";
import { disk } from "./disk";
import { fixed } from "./fixed";
import { Keeper } from "./keeper";
import { store } from "./store";

export { store };
const reachable = () => !["offline", "signedOut"].includes(engine.getStatus().state);
export const keeper = new Keeper({ disk, server: engine.server, store, token: () => replica.meta.token, reachable });
/** Whether the map may and can use the internet. */
export const internet = () => navigator.onLine && !prefs().storedOnly;

const STYLES = "https://tiles.openfreemap.org/styles/", RELIEF = "https://tiles.openfreemap.org/natural_earth/ne2sr/", RELIEF_TO = 3, WITH = "basics", MONTH = 30 * 86_400_000;
export const reliefUrl = (z: number, x: number, y: number) => `${RELIEF}${z}/${x}/${y}.png`;
let fetching = false, done = false;
/** With the world overview come the three styles, their icons, and the relief that is seen from afar: about 9 MB, four at a
 *  time. What fails is fetched another time. */
export async function basics() {
  if (fetching || done || !keeper.has("world") || !internet()) return; fetching = true;
  try {
    const last = await store.fact<number>(WITH); if (last && Date.now() - last < MONTH) { done = true; return; }
    const list: string[] = [], text = (d?: ArrayBuffer) => JSON.parse(new TextDecoder().decode(d)) as { sprite?: string };
    for (const s of ["liberty", "dark", "positron"]) { const { sprite } = text(await fixed(STYLES + s, true)); if (sprite) for (const end of [".json", ".png", "@2x.json", "@2x.png"]) if (!list.includes(sprite + end)) list.push(sprite + end); }
    for (let z = 0; z <= RELIEF_TO; z++) for (let x = 0; x < 2 ** z; x++) for (let y = 0; y < 2 ** z; y++) list.push(reliefUrl(z, x, y));
    await Promise.all([1, 2, 3, 4].map(async () => { for (let url; (url = list.shift()); ) await fixed(url, true); }));
    await store.setFact(WITH, Date.now()); done = true;
  } catch (e) { console.info("the map's basics:", e); } finally { fetching = false; }
}

/** The overview goes, and the relief with it. Styles and icons stay, because what was seen online is drawn with them. */
export async function removeOverview() { await keeper.remove("world"); done = false; await store.setFact(WITH, undefined); await store.dropFixed(RELIEF); }

/** Once at the start: what is on the device, then what was still on its way. */
export function startMaps() {
  const limit = () => void store.setLimit(prefs().seenMb * 1e6); store.limit = prefs().seenMb * 1e6; onPrefs(limit);
  const on = () => { if (document.visibilityState === "visible") { void keeper.goOn(); void basics(); } };
  void keeper.load().then(on); addEventListener("online", on); document.addEventListener("visibilitychange", on); keeper.subscribe(() => void basics());
  // Also right after signing in, and when the server is back.
  let reached = false; engine.subscribe(() => { const before = reached; reached = reachable(); if (reached && !before) on(); });
  // Another window of the app shares the files.
  const channel = "BroadcastChannel" in globalThis ? new BroadcastChannel("mirador-maps") : undefined;
  if (channel) { channel.onmessage = () => void keeper.reread(); keeper.onWrite = () => channel.postMessage("changed"); }
}
