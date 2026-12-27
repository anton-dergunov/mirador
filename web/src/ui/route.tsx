// The route on the page of a place: its variants, their stages, and handing them to other apps. What is chosen here is what
// the map shows.
import { Download, Share, Share2 } from "lucide-react";
import { useMemo, useState } from "react";
import { engine, replica } from "../app";
import { host, km } from "../core/format";
import type { Library } from "../core/library";
import { meaningOf } from "../core/kinds";
import { beside, boxOf, called, climbOf, detours, drawn, lengthOf, looked, measures, namedOf, reach, seenFrom, stages, walk, write, type Beside, type Files, type Format, type Walk } from "../core/route";
import { useRouteFiles } from "../offline/routes";
import type { Shown, Trail } from "../map/MapView";
import type { Place, Route, RoutePart } from "../model.gen";
import { Order, Seg } from "./fields/place";
import { Part, usePage } from "./fields/part";
import { RouteAdd, RouteField } from "./fields/route";
import { lasting, Sheet } from "./lists";
import { Text, useAction } from "./pieces";
import { Profile } from "./profile";

/** The variant and the stage that were tapped, for as long as the place is open. */
const picked = lasting<{ place: string; route: string; part?: number } | undefined>(undefined);
function useChosen(lib: Library, place?: Place): { all: Route[]; route?: Route; part?: number } {
  const now = picked.use(), all = place ? lib.routes(place) : [], mine = now?.place === place?.id ? now : undefined, route = all.find((r) => r.id === mine?.route) ?? all[0];
  return { all, route, part: route && route.id === mine?.route && mine.part !== undefined && route.parts[mine.part] ? mine.part : undefined };
}
const files = (r?: Route) => r?.parts.map((p) => p.file) ?? [];
/** What the map shows of it, as soon as its lines are read. */
export function useShownRoute(lib: Library, place?: Place): Shown | undefined {
  const { route, part } = useChosen(lib, place), read = useRouteFiles(files(route));
  return useMemo(() => {
    if (!route) return undefined; const lines = drawn(route, read), about = looked(lines, part), box = boxOf(about.length ? about : lines);
    return box && { key: `${route.id}|${part ?? ""}|${lines.length}`, lines, only: part, named: namedOf(route.parts, read), box };
  }, [route, part, read]);
}
/** What is shown of it, as one way from its start. Nothing until every line of it is on this device. */
function useWalk(lib: Library, place: Place): Walk | undefined {
  const { route, part } = useChosen(lib, place), read = useRouteFiles(files(route));
  return useMemo(() => { const lines = route ? looked(drawn(route, read), part) : []; return lines.length && lines.length === (part === undefined ? stages(route!).length : 1) ? walk(lines) : undefined; }, [route, part, read]);
}
/** What is travelled along, and not only looked at: what one does with it, and whether on wheels. */
const ways = ["walk", "trail", "cycling", "motorcycle", "car"], onWheels = ["cycling", "motorcycle", "car"];
const meanings = (lib: Library, place: Place) => (place.categoryIds ?? []).flatMap((id) => meaningOf(lib.categories.get(id)?.name ?? "") ?? []);
export const isWay = (lib: Library, place: Place) => lib.routes(place).length > 0 || meanings(lib, place).some((m) => ways.includes(m));
/** My places near what is shown of the route, in the order along it. */
export function useBeside(lib: Library, place: Place): Beside[] {
  const way = useWalk(lib, place), { route } = useChosen(lib, place), wheels = onWheels.includes(meanings(lib, place)[0]);
  // How far is near depends on the whole route, also while one stage is looked at.
  return useMemo(() => (way ? beside(way, lib.located().filter((x) => x.place.id !== place.id), reach((route && lengthOf(route)) ?? way.km, wheels)) : []), [lib, place, way, route, wheels]);
}
/** The first variant of every one of these places that has a route, for the map of an area. */
export function useTrails(lib: Library, places: Place[]): Trail[] {
  const some = useMemo(() => places.flatMap((place) => { const [route] = lib.routes(place); return route ? [{ place, route }] : []; }), [lib, places]), read = useRouteFiles(some.flatMap((x) => files(x.route)));
  return useMemo(() => some.flatMap(({ place, route }) => { const lines = looked(drawn(route, read)), box = boxOf(lines); return box ? [{ id: place.id, segments: lines.flatMap((l) => l.segments), from: seenFrom(box) }] : []; }), [some, read]);
}
/** The box around the whole route, for keeping its part of the map. */
export const useWholeBox = (shown?: Shown) => useMemo(() => shown && boxOf(shown.lines), [shown]);

function Line({ part, n, on, tap }: { part: RoutePart; n?: number; on: boolean; tap: () => void }) {
  return <li><button aria-pressed={on} onClick={tap}>{n !== undefined && <i>{n}</i>}<b>{part.name ?? (n ? `Stage ${n}` : "Detour")}</b><small>{measures(part.distanceKm, part.ascentM)}</small></button></li>;
}
export function RouteSection({ lib, place }: { lib: Library; place: Place }) {
  const { all, route, part } = useChosen(lib, place), { opened } = usePage(), [sending, send] = useState(false), read = useRouteFiles(files(route)), way = useWalk(lib, place);
  const adding = <Part id="new:route" label="route" empty field={(close) => <RouteAdd place={place} close={close} />} />;
  if (!route) return opened.includes("new:route") ? <section className="route">{adding}</section> : null;
  const days = stages(route), aside = detours(route), choose = (r: Route, i?: number) => picked.set({ place: place.id, route: r.id, part: i }), tap = (p: RoutePart) => { const i = route.parts.indexOf(p); choose(route, i === part ? undefined : i); };
  const id = `route:${route.id}`, total = measures(lengthOf(route), climbOf(route)), missing = drawn(route, read).length < route.parts.length;
  return <section className="route"><header><h4>Route</h4><button className="round lined" aria-label="Send or save the route" title="Send or save the route" onClick={() => send(true)}><Share size={18} /></button></header>
    {all.length > 1 && <div className="chips" role="group" aria-label="Variants">{all.map((r) => <button key={r.id} className="chip" aria-pressed={r === route} onClick={() => choose(r)}><span>{called(r)}</span><small>{lengthOf(r) != null && km(lengthOf(r)!)}</small></button>)}</div>}
    <Part key={id} id={id} label="route" field={(close) => <RouteField place={place} route={route} close={close} extra={<Order collection="routes" list={all} id={route.id} message={`${place.name}, routes: order`} />} />}>
      <p className="route-sum"><b>{total || called(route)}</b>{days.length > 1 && route.name && <small>{days.length} stages</small>}{route.source && <small>{/^https?:/.test(route.source) ? <a href={route.source} target="_blank" rel="noreferrer">{host(route.source)}</a> : route.source}</small>}</p>
      {route.note && <Text>{route.note}</Text>}</Part>
    {!opened.includes(id) && way && <Profile walk={way} numbered={part === undefined && days.length > 1} />}
    {!opened.includes(id) && (days.length > 1 || aside.length > 0) && <ol className="stages">{days.length > 1 && days.map((p, i) => <Line key={i} part={p} n={i + 1} on={route.parts.indexOf(p) === part} tap={() => tap(p)} />)}
      {aside.length > 0 && <li className="aside"><small>{aside.length > 1 ? "Detours" : "Detour"}</small></li>}{aside.map((p, i) => <Line key={`a${i}`} part={p} on={route.parts.indexOf(p) === part} tap={() => tap(p)} />)}</ol>}
    {missing && <p className="quiet small">The line isn't on this device yet. It comes by itself once the server can be reached.</p>}
    {adding}{sending && <Send place={place} route={route} part={part} files={read} close={() => send(false)} />}</section>;
}

/** Saves a file on the device, where any other app can open it. */
function save(name: string, data: Blob) {
  const url = URL.createObjectURL(data), a = Object.assign(document.createElement("a"), { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
const endings: Record<string, string> = { "application/gpx+xml": "gpx", "application/vnd.google-earth.kml+xml": "kml", "application/vnd.google-earth.kmz": "kmz" };
/** Saving always stands beside sharing: phones leave some apps out for these files, or don't share them at all. */
function Send({ place, route, part, files, close }: { place: Place; route: Route; part?: number; files: Files; close: () => void }) {
  const [format, set] = useState<Format>("gpx"), [whole, setWhole] = useState(part === undefined), { busy, run, problem } = useAction(), only = whole ? undefined : part;
  const out = write(format, place.name, route, files, only), file = out && new File([out.body], out.name, { type: out.type }), shares = !!file && !!navigator.canShare?.({ files: [file] });
  const from = [...new Set((only === undefined ? route.parts : [route.parts[only]]).map((p) => p.file))];
  const share = () => run(() => navigator.share({ files: [file!] }).catch((e: Error) => { if (e.name !== "AbortError") throw new Error("This device didn't share the file. Save it instead."); }));
  const original = () => run(async () => {
    const answer = await engine.server.wholeFile(replica.meta.token ?? "", from[0]).catch(() => { throw new Error("The original is on the server, which can't be reached now."); }), data = await answer.blob();
    save((out?.name ?? `${place.name}.`).replace(/\.\w*$/, `, original.${endings[data.type.split(";")[0]] ?? "gpx"}`), data);
  });
  const named = part === undefined ? "" : (route.parts[part].name ?? (route.parts[part].detour ? "The detour" : `Stage ${stages(route).indexOf(route.parts[part]) + 1}`));
  return <Sheet title="Send or save" close={close}><div className="send">
    {part !== undefined && <Seg label="What" value={whole ? "all" : "one"} all={[["all", "The whole route"], ["one", named]]} set={(v) => setWhole(v === "all")} />}
    <Seg label="Format" value={format} all={[["gpx", "GPX"], ["kml", "KML"]]} set={set} />
    <p className="quiet small">{format === "gpx" ? "For GPS devices, and for most apps for hiking and cycling." : "For Google Earth and Google My Maps."}</p>
    {out ? <p className="file-name">{out.name}</p> : <p>The line isn't on this device yet.</p>}
    <div className="actions">{shares && <button className="btn main" disabled={busy} onClick={share}><Share2 size={17} />Share</button>}<button className={`btn ${shares ? "" : "main"}`} disabled={!out} onClick={() => save(out!.name, file!)}><Download size={17} />Save file</button></div>{problem}
    {from.length === 1 && <button className="plain" disabled={busy} onClick={original}>Save the original file, as it was added</button>}</div></Sheet>;
}
