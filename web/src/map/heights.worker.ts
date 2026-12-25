// Height lines, worked out away from the screen: on an old iPhone they held it up for almost a second. The height tiles
// come from the page, which knows where to find them (`tiles.ts`).
import contour from "maplibre-contour";

export interface Draw { id: number; z: number; x: number; y: number; levels: number[] }
export type ToWorker = { draw: Draw } | { stop: number } | { tile: number; data?: ArrayBuffer } | { forget: true };
export type FromWorker = { id: number; lines?: ArrayBuffer } | { want: number; z: number; x: number; y: number };

const asked = new Map<number, { done: (r: { data: Blob }) => void; fail: (e: Error) => void }>(), running = new Map<number, AbortController>(); let n = 0;
const say = (m: FromWorker, move: Transferable[] = []) => postMessage(m, { transfer: move });
const getTile = (url: string) => new Promise<{ data: Blob }>((done, fail) => { const [z, x, y] = url.split("/").map(Number), want = ++n; asked.set(want, { done, fail }); say({ want, z, x, y }); });
// Over the sea there are no heights: `sparse` takes the nearest coarser tile, or leaves it out.
const fresh = () => new contour.LocalDemManager({ demUrlPattern: "{z}/{x}/{y}", cacheSize: 100, encoding: "terrarium", maxzoom: 12, minzoom: 5, sparse: true, timeoutMs: 20_000, getTile });
let heights = fresh();

onmessage = async ({ data: m }: MessageEvent<ToWorker>) => {
  if ("tile" in m) { const a = asked.get(m.tile); asked.delete(m.tile); if (m.data) a?.done({ data: new Blob([m.data], { type: "image/webp" }) }); else a?.fail(Object.assign(new Error("no heights here"), { status: 404 })); return; }
  if ("stop" in m) return running.get(m.stop)?.abort();
  if ("forget" in m) { heights = fresh(); return; }
  const { id, z, x, y, levels } = m.draw, abort = new AbortController(); running.set(id, abort);
  try {
    const { arrayBuffer } = await heights.fetchContourTile(z, x, y, { levels, contourLayer: "contours", elevationKey: "ele", levelKey: "level", overzoom: 1 }, abort), own = arrayBuffer.slice(0);
    say({ id, lines: own }, [own]);
  } catch { say({ id }); } finally { running.delete(id); }
};
