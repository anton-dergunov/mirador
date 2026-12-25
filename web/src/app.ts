// The one copy of the data in this window, and the hooks that read from it.
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { groupNumber, Library } from "./core/library";
import { keepKey } from "./core/online-map";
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

/** The map's settings from the server, once per start: a few seconds in, or once the server can be reached again. */
let asked = false;
function askMap() {
  const token = replica.meta.token;
  if (asked || !token || ["offline", "signedOut", "outdated"].includes(engine.getStatus().state)) return;
  asked = true;
  engine.server.mapSettings(token).then((m) => keepKey(m.protomapsKey), () => { asked = false; });
}
if (typeof window !== "undefined") { setTimeout(askMap, 3000); engine.subscribe(askMap); addEventListener("online", askMap); }
