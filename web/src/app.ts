// The one copy of the data in this window, and the hooks that read from it.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { groupNumber, Library } from "./core/library";
import { usePrefs } from "./core/prefs";
import { Engine } from "./sync/engine";
import { Replica } from "./sync/replica";

export const replica = new Replica();
export const engine = new Engine(replica);

export function useLibrary() {
  const data = useSyncExternalStore(replica.subscribe, replica.data);
  const { grouped } = usePrefs();
  return useMemo(() => new Library(data, groupNumber(data), undefined, grouped), [data, grouped]);
}
export const useStatus = () => useSyncExternalStore(engine.subscribe, engine.getStatus);
/** The changes that have waited for a moment. One that is sent at once isn't worth a sign. */
export function useWaiting(patience = 4000) {
  useSyncExternalStore(replica.subscribe, replica.data);
  const [, again] = useState(0), all = replica.waiting(), first = all[0] ? Date.parse(all[0].at) : 0, late = !!first && Date.now() - first >= patience;
  useEffect(() => { if (!first || late) return; const t = setTimeout(() => again((n) => n + 1), patience); return () => clearTimeout(t); }, [first, late, patience]);
  return late ? all : [];
}
