// Which online map can be used: the Protomaps key, handed out by the server and kept on the device so that the map works
// with internet and without the server (R77, D61); and a note when the chosen service didn't answer and the other stands in.
import { useSyncExternalStore } from "react";

export type Service = "openfreemap" | "protomaps";
export const serviceName: Record<Service, string> = { openfreemap: "OpenFreeMap", protomaps: "Protomaps" };
export interface StandIn { chosen: Service; used: Service; at: string }
interface State { key?: string; standIn?: StandIn }

const KEY = "mirador-map-key";
let now: State = {};
try { now = { key: globalThis.localStorage?.getItem(KEY) || undefined }; } catch { /* private window */ }
const listeners = new Set<() => void>();
const set = (next: State) => { now = next; listeners.forEach((f) => f()); };

export const protomapsKey = () => now.key;
export function keepKey(key: string | null | undefined) {
  if ((key || undefined) === now.key) return;
  try { if (key) localStorage.setItem(KEY, key); else localStorage.removeItem(KEY); } catch { /* private window */ }
  set({ ...now, key: key || undefined });
}
/** Another service is shown than the one chosen, or the chosen one again (undefined). */
export const standIn = (s: StandIn | undefined) => { if (s?.used !== now.standIn?.used) set({ ...now, standIn: s }); };
export const useOnlineMap = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), () => now);
