// Settings, and everything about sync that somebody may want to know or has to decide.
import { useEffect, useState } from "react";
import { engine, replica, useStatus, useWaiting } from "../app";
import { count, megabytes } from "../core/format";
import type { Library } from "../core/library";
import { go } from "../core/nav";
import { canUse, serviceIds, services, usable, useOnlineMap } from "../core/online-map";
import { setPref, usePrefs, type Marks, type Theme } from "../core/prefs";
import { checkForUpdate, update, useUpdateReady } from "../pwa";
import { setSetting } from "../sync/edits";
import { TripSettings } from "./prepare";
import { missing, type Missing } from "../sync/restore";
import type { AboutLookups, Everything } from "../sync/server";
import { Section, useAction } from "./pieces";
import { Ask } from "./asks";
import { StoredMaps } from "./maps";
import { album, pictureBytes, useAlbum } from "../offline/pictures";
import { useRoutesHere } from "../offline/routes";
import { SignInForm } from "./signin";
import { recordName, when } from "./words";

declare const __VERSION__: string;

/** The server's data was replaced by an older copy. What is different, and what to do about it. */
function Replaced({ lib }: { lib: Library }) {
  const [found, setFound] = useState<{ all: Everything; m: Missing }>(), [failed, setFailed] = useState(false), { busy, run, problem } = useAction(), waiting = replica.waiting().length;
  useEffect(() => {
    engine.server.everything(replica.meta.token!).then((all) => setFound({ all, m: missing(replica.confirmed(), all, replica.meta.datasetId) }), () => setFailed(true));
  }, []);
  const copy = () => {
    const file = new Blob([JSON.stringify({ savedAt: new Date().toISOString(), records: replica.confirmed(), waiting: replica.waiting() }, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = "mirador-copy.json"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };
  const names = (list: Missing["gone"]) => { const all = list.map(([c, r]) => (c === "places" || c === "trips" ? String(r.name) : recordName(lib, c, r.id))); return all.slice(0, 12).join(", ") + (all.length > 12 ? ` and ${all.length - 12} more` : ""); };
  const m = found?.m;
  return <Section title="The server went back to an older copy"><p>Its data was replaced by a backup{replica.meta.replaced?.restored?.at ? ` (${when(replica.meta.replaced.restored.at)})` : ""}. This device may hold newer changes, so it has stopped syncing until you decide. Everything here still works.</p>
    {failed ? <p className="quiet">The server can't be reached now, so the difference isn't known yet.</p> : !m ? <p className="quiet">Comparing…</p> : <ul className="diff">
      {m.gone.length > 0 && <li><b>Missing on the server ({m.gone.length}):</b> {names(m.gone)}</li>}{m.newer.length > 0 && <li><b>Newer on this device ({m.newer.length}):</b> {names(m.newer)}</li>}
      {!m.ops.length && <li>This device has nothing that the server is missing.</li>}{waiting > 0 && <li><b>Not sent yet:</b> {count(waiting, "change")}. They are sent whatever you choose.</li>}</ul>}
    {problem}
    <div className="actions">{found && m!.ops.length > 0 && <button className="btn main" disabled={busy} onClick={() => run(async () => { await replica.putBack(found.all, m!.ops); void engine.syncNow(); })}>Put back what the server is missing</button>}
      <button className={`btn ${m && !m.ops.length ? "main" : ""}`} disabled={busy || !m} onClick={() => run(async () => { await replica.useServer(); void engine.syncNow(); })}>Use the server's version</button><button className="btn" onClick={copy}>Save a copy first</button></div>
    <p className="quiet small">To decide later, just leave this page.</p></Section>;
}

const numbers: [number, string][] = [[10, "10"], [20, "20"], [30, "30"], [50, "50"], [0, "Never"]];
const themes: [Theme, string][] = [["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"], ["contrast", "E-ink"]];
const marking: [Marks, string][] = [["tint", "Tint"], ["line", "Outline"]];

/** Which online map, and whether it may turn (R75). */
function MapSettings() {
  const { service, northUp, tint } = usePrefs(), { key, standIn } = useOnlineMap(), chosen = usable(service, key);
  const time = (at: string) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return <Section title="Map"><h4>Online map</h4><p className="quiet">Straight from the internet. When the chosen one doesn't answer, the other steps in by itself.</p>
    <div className="seg" role="group" aria-label="Online map">{serviceIds.map((id) => <button key={id} aria-pressed={chosen === id} disabled={!canUse(id, key)} onClick={() => setPref("service", id)}>{services[id].name}</button>)}</div>
    {!key && <p className="quiet small">Protomaps needs a key on the server, and is offered once this device has synced with it.</p>}
    {standIn && standIn.chosen === chosen && <p className="small">{services[standIn.chosen].name} didn't answer at {time(standIn.at)}, so {services[standIn.used].name} is shown. It is tried again when the app comes back to the front.</p>}
    <h4>Turning</h4><p className="quiet">With north up, two fingers only zoom, and never turn or tilt the map.</p>
    <div className="seg" role="group" aria-label="Turning">{([[true, "North up"], [false, "Free"]] as const).map(([up, name]) => <button key={name} aria-pressed={northUp === up} onClick={() => setPref("northUp", up)}>{name}</button>)}</div>
    <h4>My countries on the globe</h4><p className="quiet">The first page can colour the countries of the collection.</p>
    <div className="seg" role="group" aria-label="My countries on the globe">{([[true, "Tinted"], [false, "Off"]] as const).map(([on, name]) => <button key={name} aria-pressed={tint === on} onClick={() => setPref("tint", on)}>{name}</button>)}</div></Section>;
}
/** The pictures on this device, and the two rounds of choosing. */
function Pictures({ lib }: { lib: Library }) {
  const { held, wanted, sending, refused, busy } = useAlbum(), [bytes, setBytes] = useState<number>(), none = lib.withoutPicture().length, small = lib.smallPictures(album.size).length;
  useEffect(() => { let mine = true; void pictureBytes().then((n) => { if (mine) setBytes(n); }, () => {}); return () => { mine = false; }; }, [held, busy]);
  return <Section title="Pictures"><p role="status">{held === wanted ? `All ${wanted}` : `${held} of ${wanted}`} on this device{bytes ? `, ${megabytes(bytes)}` : ""}.{held < wanted && (busy ? " The others are being fetched." : " The others come when the server can be reached.")}{sending > 0 && ` ${sending === 1 ? "One waits" : `${sending} wait`} to be sent.`}</p>
    {refused.map((why, i) => <p key={i} className="problem">The server didn't take a picture: {why}. It is only on this device.</p>)}
    {(none > 0 || small > 0) && <div className="actions">{none > 0 && <button className="btn" onClick={() => go({ view: "pictures" })}>Choose for {count(none)} without one</button>}{small > 0 && <button className="btn" onClick={() => go({ view: "small-pictures" })}>Look for larger ones ({small})</button>}</div>}</Section>;
}
/** The files of the routes on this device. Nothing while there are no routes. */
function RouteFiles() {
  const { held, wanted, busy } = useRoutesHere(); if (!wanted) return null;
  return <Section title="Routes"><p role="status">{held === wanted ? `All ${wanted}` : `${held} of ${wanted}`} on this device, for the map and for other apps.{held < wanted && (busy ? " The others are being fetched." : " The others come when the server can be reached.")}</p></Section>;
}
/** Whether Google is asked when details are looked up, and how much of its free month is left. */
function Lookups({ lib }: { lib: Library }) {
  const [said, setSaid] = useState<AboutLookups["google"]>(), { busy, run, problem } = useAction(), away = ["offline", "signedOut", "outdated"].includes(useStatus().state), on = lib.asksGoogle;
  useEffect(() => { let mine = true; const token = replica.meta.token; if (away || !token) setSaid(undefined); else engine.server.aboutLookups(token).then((x) => { if (mine) setSaid(x.google); }, () => { if (mine) setSaid(undefined); }); return () => { mine = false; }; }, [away]);
  const calls = !said ? "How many calls were used this month isn't known now." : !said.key ? "Google needs a key on the server." : said.used === null ? "The server can't count the calls, so it doesn't ask Google."
    : said.used >= said.most ? `All ${said.most} calls of this month are used. Google is left out until the next one.` : `${said.used} of ${said.most} calls used this month, ${said.most - said.used} left.`;
  return <Section title="Looking up details"><h4>Google</h4><p className="quiet">It often knows opening times and sites that the others lack. Without it, OpenStreetMap and the place's own site are asked. The same on every device.</p>
    <div className="seg" role="group" aria-label="Google">{([[true, "On"], [false, "Off"]] as const).map(([yes, name]) => <button key={name} aria-pressed={on === yes} disabled={busy || said?.key === false} onClick={() => on !== yes && run(() => setSetting(replica, "googleLookups", yes, "Google for details"))}>{name}</button>)}</div>
    <p className="small" role="status">{calls}</p>{problem}</Section>;
}
export function SettingsPage({ lib }: { lib: Library }) {
  const status = useStatus(), waiting = useWaiting(0), ready = useUpdateReady(), { theme, marks } = usePrefs(), refused = replica.refused(), { busy, run, problem } = useAction(), { meta } = replica;
  const state = { idle: `In step with the server${meta.lastSync ? `, ${when(meta.lastSync)}` : ""}.`, syncing: "Syncing…", offline: `The server can't be reached. Everything works, and changes are sent when it is back.${meta.lastSync ? ` Last synced ${when(meta.lastSync)}.` : ""}`,
    signedOut: "Signed out.", outdated: "Waiting for the update.", replaced: "Stopped until you decide." }[status.state];
  return <div className="page place"><h1>Settings and sync</h1>
    {(ready || status.state === "outdated") && <Section title={ready ? "A new version is ready" : "This version is too old to sync"}><p>{ready ? "It is on the device already." : "What you change is kept, and sent after the update."}</p>
      <div className="actions">{ready ? <button className="btn main" onClick={() => void update(status.state === "syncing" ? engine.syncNow() : undefined)}>Update now</button> : <button className="btn" onClick={checkForUpdate}>Look for the update</button>}</div></Section>}
    {status.state === "signedOut" && <Section title="Sign in again"><p>This device was signed out. Its data and what waits are still here.</p><SignInForm /></Section>}
    {status.state === "replaced" && <Replaced lib={lib} />}
    {lib.questions.length > 0 && <Section title="To choose">{lib.questions.map((q) => <Ask key={q.id} lib={lib} q={q} />)}</Section>}
    {refused.length > 0 && <Section title="Not accepted by the server"><p className="quiet">These changes are only on this device.</p><ul className="changes">{refused.map((c) => <li key={c.id}><b>{c.message}</b><small>{when(c.at)}: {c.refused!.reason}</small>
      <div className="actions"><button className="btn" disabled={busy} onClick={() => run(async () => { await replica.retry(c.id); void engine.syncNow(); })}>Try again</button><button className="btn" disabled={busy} onClick={() => run(() => replica.discard(c.id))}>Discard</button></div></li>)}</ul>{problem}</Section>}
    <Section title="Sync"><p>{state}</p>
      {waiting.length > 0 && <><h4>Waiting to be sent ({waiting.length})</h4><ul className="changes">{waiting.slice(-50).reverse().map((c) => <li key={c.id}>{c.message}<small>{when(c.at)}</small></li>)}</ul></>}
      {["idle", "syncing", "offline"].includes(status.state) && <div className="actions"><button className="btn" disabled={status.state === "syncing"} onClick={() => void engine.syncNow()}>Sync now</button></div>}</Section>
    <Pictures lib={lib} /><RouteFiles /><Lookups lib={lib} /><MapSettings /><StoredMaps />
    <Section title="Look"><div className="seg" role="group" aria-label="Look">{themes.map(([id, name]) => <button key={id} aria-pressed={theme === id} onClick={() => setPref("theme", id)}>{name}</button>)}</div></Section>
    <Section title="Edit marks"><p className="quiet">How the parts that can be changed are marked while editing. Two ways to compare; one of them will go.{theme === "contrast" && " E-ink always has the outline."}</p>
      <div className="seg" role="group" aria-label="Edit marks">{marking.map(([id, name]) => <button key={id} aria-pressed={marks === id} onClick={() => setPref("marks", id)}>{name}</button>)}</div></Section>
    <Section title="Group long lists"><p className="quiet">A list with more places than this is grouped by category. The same on every device, except where a list was switched by its own button.</p>
      <div className="seg" role="group" aria-label="Group lists with more places than">{numbers.map(([n, name]) => <button key={n} aria-pressed={lib.groupAbove === n} disabled={busy} onClick={() => lib.groupAbove !== n && run(() => setSetting(replica, "groupAbove", n, "Group long lists"))}>{name}</button>)}</div></Section>
    <Section title="Categories"><p className="quiet">Their names, icons, groups and order. Two can become one.</p><div className="actions"><button className="btn" onClick={() => go({ view: "categories" })}>Edit the categories</button></div></Section>
    <TripSettings lib={lib} />
    <Section title="This device"><p>{meta.device ?? "Not signed in"}. {count(lib.places.size)} on the device. Version {__VERSION__}.</p></Section></div>;
}
