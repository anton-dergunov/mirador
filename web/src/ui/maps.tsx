// The maps on this device, in Settings: what is kept, how much room it takes, and what is remembered of the online map.
import { useEffect, useState } from "react";
import { megabytes } from "../core/format";
import { setPref, usePrefs } from "../core/prefs";
import { keeper, removeOverview, store } from "../offline";
import { buildTime, useKept, WORLD, type Row } from "../offline/keeper";
import { BASICS } from "./keep";
import { Section, useAction } from "./pieces";

const day = (build: string) => new Date(buildTime(build)).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** How much is kept beside the areas. Read again when it changes. */
function useRoom() {
  const [room, set] = useState({ seen: 0, fixed: 0, free: undefined as number | undefined });
  useEffect(() => {
    let mine = true; const read = async () => { const [seen, fixed, all] = await Promise.all([store.seen(), store.fixedBytes(), navigator.storage?.estimate?.().catch(() => undefined)]); if (mine) set({ seen: seen.bytes, fixed, free: all?.quota ? all.quota - (all.usage ?? 0) : undefined }); };
    void read(); const stop = store.onSeen(() => void read()); return () => { mine = false; stop(); };
  }, []);
  return room;
}
function Remove({ what, act, busy, name = "Remove" }: { what: string; act: () => void; busy: boolean; name?: string }) {
  const [sure, ask] = useState(false);
  return sure ? <><button className="btn main" disabled={busy} onClick={act}>{what}</button><button className="btn" onClick={() => ask(false)}>No</button></> : <button className="btn" onClick={() => ask(true)}>{name}</button>;
}
function Kept({ row: r, extra }: { row: Row; extra: number }) {
  const { busy, run, problem } = useAction(), going = ["loading", "waiting", "paused"].includes(r.state) && !!r.target;
  const says = { ready: `${megabytes(r.stored + extra)}. Map of ${r.files[0] ? day(r.files[0].build) : ""}.`, cutting: `The server is preparing it${r.progress ? `, ${r.progress}%` : ""}.`, loading: `${megabytes(r.stored)} of ${megabytes(r.total)}.`,
    paused: `Paused at ${megabytes(r.stored)} of ${megabytes(r.total)}.`, waiting: `${r.target ? `${megabytes(r.stored)} of ${megabytes(r.total)}. ` : ""}It goes on when the server can be reached.`, failed: r.problem }[r.state];
  return <li><b>{r.name}</b><small role="status">{says}{r.files.length > 0 && r.state !== "ready" && " The present map stays until then."}</small>{going && <progress value={r.stored} max={r.total} aria-label={`${r.name}: downloaded`} />}
    <div className="actions">{r.newer && <button className="btn" disabled={busy} onClick={() => run(() => keeper.update(r.id))}>Update to {day(r.newer)}</button>}
      {["loading", "waiting", "cutting"].includes(r.state) && <button className="btn" onClick={() => run(() => keeper.pause(r.id))}>Pause</button>}{["paused", "failed"].includes(r.state) && <button className="btn" onClick={() => run(() => keeper.again(r.id))}>{r.state === "paused" ? "Go on" : "Try again"}</button>}
      <Remove what={`Remove ${r.name} from this device`} busy={busy} act={() => run(() => (r.id === WORLD ? removeOverview() : keeper.remove(r.id)))} /></div>{problem}</li>;
}
const limits: [number, string][] = [[0, "Off"], [100, "100 MB"], [200, "200 MB"], [500, "500 MB"], [1000, "1 GB"]];

export function StoredMaps() {
  const { rows, server } = useKept(keeper), { storedOnly, seenMb } = usePrefs(), { seen, fixed, free } = useRoom(), { busy, run, problem } = useAction(), world = rows.some((r) => r.id === WORLD), all = rows.reduce((n, r) => n + r.stored, 0) + seen + fixed;
  useEffect(() => void keeper.goOn(), []);
  return <Section title="Maps on this device"><p className="quiet">They work without internet. To keep a part of the map, tap the button with the arrow down on the map.</p>
    {rows.length > 0 && <ul className="changes stored">{rows.map((r) => <Kept key={r.id} row={r} extra={r.id === WORLD ? fixed : 0} />)}</ul>}
    {!world && <div className="actions"><button className="btn" disabled={busy} onClick={() => run(() => keeper.keepWorld())}>Get the world overview, about {megabytes(112e6 + BASICS)}</button></div>}
    {server.length > 0 && <><h4>On the server, for other devices</h4><ul className="changes stored">{server.map((a) => <li key={a.id}><b>{a.name}</b><small>{megabytes(a.files.reduce((n, f) => n + f.bytes, 0) || a.about)}</small>
      <div className="actions"><button className="btn" disabled={busy} onClick={() => run(() => keeper.keepToo(a))}>Keep here too</button><Remove name="Delete there" what={`Delete ${a.name} from the server`} busy={busy} act={() => run(() => keeper.removeFromServer(a.id))} /></div></li>)}</ul></>}{problem}
    <h4>Internet for the map</h4><p className="quiet">Without it the map shows only what is on this device, which saves mobile data.</p>
    <div className="seg" role="group" aria-label="Internet for the map">{([[false, "Allowed"], [true, "Only stored maps"]] as const).map(([only, name]) => <button key={name} aria-pressed={storedOnly === only} onClick={() => setPref("storedOnly", only)}>{name}</button>)}</div>
    <h4>Seen online</h4><p className="quiet">What the map has shown stays on this device, and is there again without internet. When there is too much, what was used longest ago goes first. After a month it is renewed when it is looked at.</p>
    <p role="status">{seenMb ? `${megabytes(seen)} of at most ${megabytes(seenMb * 1e6)}.` : "Nothing is kept."}</p>
    <div className="seg" role="group" aria-label="Room for what was seen online">{limits.map(([mb, name]) => <button key={mb} aria-pressed={seenMb === mb} onClick={() => setPref("seenMb", mb)}>{name}</button>)}</div>
    {seen > 0 && <div className="actions"><button className="btn" disabled={busy} onClick={() => run(() => store.clear())}>Clear what was seen</button></div>}
    <p className="quiet small">All maps together take {megabytes(all)} on this device{free ? `. About ${megabytes(free)} more are possible` : ""}.</p></Section>;
}
