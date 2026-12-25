// Styles, icons and the like: small files that the map can't do without, kept for good once they were needed. What is on
// the device is taken at once, and renewed behind it when it is older than a day.
import { store } from "./store";

const DAY = 86_400_000, WAIT = 8000, renewing = new Set<string>();
const ask = async (url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(WAIT), credentials: "omit" }); if (!r.ok) throw new Error(`${url} answered ${r.status}`); const data = await r.arrayBuffer(); await store.keepFixed(url, data); return data; };

/** Nothing when it isn't on the device and the internet can't be used; an error when the internet fails. */
export async function fixed(url: string, internet: boolean): Promise<ArrayBuffer | undefined> {
  const have = await store.fixed(url); if (!have) return internet ? ask(url) : undefined;
  if (internet && Date.now() - have.at > DAY && !renewing.has(url)) { renewing.add(url); void ask(url).catch(() => {}).finally(() => renewing.delete(url)); }
  return have.data;
}
