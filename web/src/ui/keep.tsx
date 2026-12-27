// Keeping a part of the map on this device: the box is on the map, and this bar says how large it gets.
import { useEffect, useState } from "react";
import { engine, replica } from "../app";
import { megabytes } from "../core/format";
import type { Library } from "../core/library";
import type { Bounds } from "../map/MapView";
import type { Place } from "../model.gen";
import { keeper } from "../offline";
import { boxAround, boxWithin, type Box } from "../offline/box";
import { WORLD, type Sizes } from "../offline/keeper";
import { ServerError } from "../sync/server";
import { useAction } from "./pieces";
import { say } from "./toast";

/** What comes along with the overview from the map service itself: styles, icons and relief. */
export const BASICS = 9e6;
export interface Keeping { name: string; box: Box }
/** The box to start with: around the route of the open place, or the open area's places, or in what is in view once the map was moved by hand. */
export function startKeeping(lib: Library, area: Place | undefined, moved: boolean, view: Bounds, route?: { name: string; box: Bounds }): Keeping {
  if (route && !moved) return { name: route.name, box: boxAround([[route.box[0], route.box[1]], [route.box[2], route.box[3]]])! };
  const own = area && !moved ? boxAround([area, ...lib.below(area.id)].flatMap((p) => { const at = lib.at(p); return at ? [at] : []; })) : undefined; if (own) return { name: area!.name, box: own };
  const box = boxWithin(view), near = lib.nearTo([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2], {})[0]; return { name: near && near.km < 50 ? `Around ${near.place.name}` : "A part of the map", box };
}

export function KeepBar({ keeping: { name, box }, change, close }: { keeping: Keeping; change: (k: Keeping) => void; close: () => void }) {
  const [sizes, setSizes] = useState<Sizes>(), [wrong, setWrong] = useState<string>(), { busy, run, problem } = useAction(), first = !keeper.has(WORLD);
  useEffect(() => {
    setSizes(undefined); setWrong(undefined); let mine = true;
    const t = setTimeout(() => engine.server.mapSizes(replica.meta.token ?? "", box).then((s) => mine && setSizes(s), (e) => mine && setWrong(e instanceof ServerError ? `${e.message[0].toUpperCase()}${e.message.slice(1)}.` : "The server can't be reached now. It is needed to get a new area.")), 400);
    return () => { mine = false; clearTimeout(t); };
  }, [box.join()]);
  const large = !!sizes && sizes.bytes > sizes.most;
  const size = wrong ?? (!sizes ? "Measuring…" : large ? `${megabytes(sizes.bytes)}: too large. At most ${megabytes(sizes.most)} are possible, so make the box smaller.` : `${megabytes(sizes.bytes)}${first ? `, and once ${megabytes(sizes.world + BASICS)} for the world around it` : ""}`);
  return <form className="map-bar keeping" onSubmit={(e) => { e.preventDefault(); void run(async () => { await keeper.keep(name.trim() || "Area", box); say(`${name.trim() || "The area"} is on its way. Settings shows how far it is.`); close(); }); }}>
    <input aria-label="Name of this part of the map" value={name} maxLength={80} onChange={(e) => change({ name: e.target.value, box })} /><p role="status">{size}</p>{problem}
    <button className="btn main" disabled={busy || !sizes || large}>Keep on this device</button><button type="button" className="btn" onClick={close}>Cancel</button></form>;
}
