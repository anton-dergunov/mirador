// Adding a place: found by its name, or by where it is. What is chosen becomes one card with name, area and category, and
// everything else is added on its page, which opens ready for editing. "As it is" always works, also offline (D23).
import { Check, LocateFixed, MapPin, PenLine, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { engine, replica, useStatus } from "../app";
import { flag } from "../core/continents";
import { guessArea, guessCategory, searchNear, type NewCountry } from "../core/guess";
import type { Library } from "../core/library";
import { back, go, goInstead, useWhere, where } from "../core/nav";
import { myPosition, usePosition } from "../core/position";
import { host } from "../core/format";
import { kindOf, read, samePage } from "../core/shared";
import { parseSpot } from "../core/spot";
import { reverse, SOURCE, type Around, type Found, type Region } from "../lookup";
import { about as saidOf, chosenOf, known, readLink, suggest, textsFor, worthReading, type LinkRead } from "../lookup/links";
import type { Category, Place } from "../model.gen";
import { addPlace, addRecord, atEnd } from "../sync/edits";
import { AreaPicker } from "./fields/area";
import { edit, openPart } from "./fields/part";
import { CategoryChips } from "./fields/place";
import { FinderField, FoundList, regionLine, Status, useFinder } from "./finder";
import { CategoryIcon, linkIcon, linkKind } from "./icons";
import { carried, keepLink, useLink } from "./carrying";
import { atOf, spotOf, startPlacing, usePicking, type At } from "./picking";
import { useAction } from "./pieces";
import { Row } from "./tree";
import { joinTrip } from "./trip-add";
import { useTarget } from "./trip-view";
import { pathOf } from "./words";

/** What is about to be added. Without a position it is only a name. */
interface Start { name: string; at?: At; region?: Region; found?: Found }
const nobody: Found[] = [], nameless: LinkRead = { title: "", places: [], why: null }, unasked = ["offline", "signedOut", "outdated"];

/** What the page of a kept link names. Without the server nothing is asked, and the name is typed as ever. */
function useNamed(link?: string): { read: LinkRead; says: string } {
  const away = unasked.includes(useStatus().state), url = link && worthReading(link) ? link : undefined, [now, set] = useState<{ of: string; read?: LinkRead }>(), mine = now && now.of === url ? now : undefined;
  useEffect(() => { if (!url || away || mine?.read) return; let on = true; set({ of: url }); readLink(url).then((read) => on && set({ of: url, read }), () => on && set({ of: url, read: { ...nameless, why: "the server can't be reached" } })); return () => { on = false; }; }, [url, away]);
  return { read: mine?.read ?? nameless, says: mine?.read ? saidOf(mine.read) : mine && !away ? "Reading the page…" : "" };
}

/** It starts with the area that was open. `from` is the place it was opened from, for putting the new one inside it, and
 *  `spot` is a position from the map or the device, for what is there. */
export function AddPage({ lib, area, from, spot, open }: { lib: Library; area?: Place; from?: Place; spot?: string; open: (p: Place) => void }) {
  const here = useMemo(() => atOf(spot), [spot]), [chosen, setChosen] = useState<Start>(), { card } = useWhere(), [text, setText] = useState(carried), link = useLink(), goal = useTarget(), [around, setAround] = useState<Around & { state: "" | "looking" | "failed" }>({ found: nobody, state: here ? "looking" : "" });
  // The card is a step of its own, so every way back leads to the search, which is still as it was. Opened without one, it is the search.
  const choose = (x: Start) => { setChosen(x); go({ ...where(), card: true }); };
  useEffect(() => { if (card && !chosen) go({ ...where(), card: undefined }, "replace"); }, []);
  /** A spot from the map, the device or a pasted link: what is around it, and which area that is. */
  const about = here ?? (chosen?.found ? undefined : chosen?.at);
  useEffect(() => { if (!about) return; const stop = new AbortController(); reverse(about, { signal: stop.signal }).then((x) => setAround({ ...x, state: "" }), () => { if (!stop.signal.aborted) setAround({ found: nobody, state: "failed" }); }); return () => stop.abort(); }, [about?.[0], about?.[1]]);
  const me = usePosition()?.at, near = useMemo(() => searchNear(lib, area, me), [lib, area, me]), named = useNamed(here ? undefined : link), places = named.read.places, one = chosenOf(places, text), names = useMemo(() => one && textsFor(one), [one]), looked = useFinder(here ? "" : text, { near, names }), { busy, run, problem } = useAction();
  const typed = text.trim(), pasted = parseSpot(typed), results = here ? around.found : looked.found, own = useMemo(() => (typed && !here ? [...new Set([typed, one?.english].flatMap((t) => (t ? lib.search(t) : [])).filter((h) => !h.where).map((h) => h.place))].slice(0, 4) : []), [lib, typed, one, here]);
  const take = (f: Found) => choose({ name: f.name, at: f.at, region: f, found: f }), locate = () => run(async () => { const p = await myPosition(); go({ view: "add", area: area?.id, place: from?.id, at: spotOf([p.lon, p.lat]) }, "replace"); });
  /** A link that says no position is kept, and the field asks for the name. One that is typed letter by letter is left alone until it is whole. */
  const write = (t: string) => { const x = t.length - text.length > 7 ? read(t) : { text: t, link: undefined }; if (x.link) keepLink(x.link); setText(x.text); }, bare = /^(https?:|www\.)/i.test(typed) && !pasted;
  const there = link ? lib.data.links.find((l) => !l.deleted && l.placeId && samePage(l.url, link)) : undefined, holder = there && lib.places.get(there.placeId!);
  // One name goes into the field by itself, once. Several wait to be tapped.
  const { offer } = suggest(places, typed, !!there);
  useLayoutEffect(() => { const { fill } = suggest(places, text, !!there); if (fill) setText(fill); }, [places]);
  /** One of my own places: it gets the link, if there is one, and opens. */
  const mine = (p: Place) => { if (goal) return void run(() => joinTrip(p.id, goal)); if (!link) return open(p); const at = lib.linksOf(p.id); void run(async () => { if (!at.some((l) => samePage(l.url, link))) await addRecord(replica, "links", { placeId: p.id, url: link, kind: kindOf(link) === "other" ? null : kindOf(link), position: atEnd(at) }, `${p.name}: link added`); goInstead({ place: p.id }); }); };
  // The region of a spot can arrive after the card is open.
  if (chosen && card) return <Card lib={lib} start={chosen.at && !chosen.found ? { ...chosen, region: around.region } : chosen} area={area} from={from} leave={() => back({ view: "add", area: area?.id, place: from?.id })} />;
  return <div className="page place adding"><h1>Add a place</h1>{goal && <p className="under">It goes into the trip too.</p>}{link && <Kept link={link} drop={() => keepLink(undefined)} />}
    {holder && <section><h4>This link is there already</h4><div className="rows found"><Row lib={lib} place={holder} open={open} line={lib.parent(holder) ? pathOf(lib, holder.parentId) : undefined} /></div></section>}
    {here ? <><Pins results={results} at={here} choose={take} set={(at) => go({ view: "add", area: area?.id, place: from?.id, at: spotOf(at) }, "replace")} />
      <p className="under">What is at this spot{around.region && `, in ${regionLine(around.region)}`}?</p><button className="as-it-is" onClick={() => choose({ name: "", at: here })}><MapPin size={20} /><span><b>This spot</b><small>with a name of my own</small></span></button>
      <FoundList lib={lib} found={results} choose={take} mine={mine} />{around.state && <p className="quiet small" role="status">{around.state === "looking" ? "Looking around…" : "The internet can't be asked now. The spot itself is enough."}</p>}</>
    : <><Pins results={results} choose={take} />
      <FinderField label="Find a place to add" hint={link ? "What is it called?" : "Name, address, or any link"} text={text} set={write} focus />
      {offer.length > 0 && <section><h4>{offer.length > 1 ? "Places on this page" : "On this page"}</h4><div className="chips named">{offer.map((p) => { const have = known(lib, p); return <button key={p.name} type="button" className="chip" title={have ? "In your places already" : undefined} onClick={() => setText(p.name)}>{have && <Check size={16} role="img" aria-label="In your places already:" />}{p.name}</button>; })}</div></section>}
      {one?.english && <p className="quiet small">Also looked for in English: “{one.english}”</p>}
      {!typed && named.says && <p className="quiet small" role="status">{named.says}</p>}
      {!typed && <div className="chips"><button className="chip" disabled={busy} onClick={locate}><LocateFixed size={16} />{busy ? "Looking…" : "Where I am now"}</button></div>}{problem}
      {own.length > 0 && <section><h4>{goal ? "Already there: take this one" : link ? "Already there: add the link to it" : "Already there"}</h4><div className="rows found">{own.map((p) => <Row key={p.id} lib={lib} place={p} open={mine} line={lib.parent(p) ? pathOf(lib, p.parentId) : undefined} />)}</div></section>}
      {pasted && <button className="as-it-is" onClick={() => choose({ name: pasted.name ?? "", at: [pasted.lon, pasted.lat] })}><MapPin size={20} /><span><b>{pasted.name ?? "This spot"}</b><small>from what was pasted</small></span></button>}
      {results.length > 0 && <section><h4>On the internet</h4><FoundList lib={lib} found={results} choose={take} mine={mine} /></section>}<Status looked={looked} text={bare ? "" : text} />
      {bare && <button className="as-it-is" onClick={() => { const x = read(typed); keepLink(x.link); setText(x.text); }}><PenLine size={20} /><span><b>Keep this link</b><small>and say what the place is called</small></span></button>}
      {typed && !pasted && !bare && <button className="as-it-is" onClick={() => choose({ name: typed })}><PenLine size={20} /><span><b>Add “{typed}” as it is</b><small>the name is enough</small></span></button>}</>}
    <div className="actions"><button type="button" className="btn" onClick={() => back({ area: area?.id, place: from?.id })}>Cancel</button></div></div>;
}
/** The link that comes along. */
const Kept = ({ link, drop }: { link: string; drop?: () => void }) => { const kind = kindOf(link), I = linkIcon[kind]; return <p className="spot-is kept-link"><I size={17} /><span>{kind === "other" ? host(link) : `${linkKind[kind]}, ${host(link)}`}<small> kept with the place</small></span>{drop && <button type="button" className="round small" aria-label="Leave the link out" title="Leave the link out" onClick={drop}><X size={17} /></button>}</p>; };
/** What the map beside shows while something is being looked for. */
function Pins({ results, at, choose, set = () => {} }: { results: Found[]; at?: At; choose: (f: Found) => void; set?: (at: At) => void }) { usePicking({ results, at, set, choose }); return null; }

/** One card to look over: every guess can be changed, and what was changed stays, even when a better guess comes. */
function Card({ lib, start, area: opened, from, leave }: { lib: Library; start: Start; area?: Place; from?: Place; leave: () => void }) {
  const [name, setName] = useState(start.name), [at, setAt] = useState(start.at), [moved, setMoved] = useState(false), { busy, run, problem } = useAction();
  const { region, found } = start, guess = useMemo(() => (start.at && region ? guessArea(lib, { ...region, at: start.at, kind: found?.kind }, opened) : { area: opened, others: [], country: undefined }), [lib, region, found, opened]);
  /** An area, a country that comes with the place, or none (null). */
  const [placed, place] = useState<Place | NewCountry | null>(), into = placed !== undefined ? placed : (guess.country ?? guess.area ?? null), isNew = (x: typeof into): x is NewCountry => !!x && !("id" in x), key = (x: typeof into) => (!x ? "" : isNew(x) ? x.countryCode : x.id);
  const [kind, setKind] = useState<Category | null>(), category = kind !== undefined ? kind : found ? (guessCategory(lib, found) ?? null) : null, [choosing, setChoosing] = useState<"area" | "category">(), link = useLink(), goal = useTarget();
  const others = [guess.country, guess.area, ...guess.others, from && lib.places.get(from.id)].filter((x): x is Place | NewCountry => !!x && key(x) !== key(into)).filter((x, i, all) => all.findIndex((y) => key(y) === key(x)) === i);
  const shown = useMemo(() => (start.at ? { at: start.at, of: nobody } : undefined), []); usePicking({ results: nobody, at, shown, set: (to) => { setAt(to); setMoved(true); }, choose: () => {} });
  const save = () => run(async () => {
    const wide = !!found && /^(place|boundary):/.test(found.kind), exact = found && !moved, country = [...lib.categories.values()].find((c) => c.builtIn === "country");
    const id = await addPlace(replica, {
      name: name.trim(), ...(into && !isNew(into) && { parentId: into.id }), ...(category && { categoryIds: [category.id] }), ...(found?.kind === "place:country" && found.countryCode && { countryCode: found.countryCode }),
      ...(at && { locations: [{ lat: at[1], lon: at[0], precision: wide ? "approximate" as const : "exact" as const, ...(exact && { source: SOURCE }), ...(exact && found.address && { address: found.address }) }] }),
    }, isNew(into) ? { name: into.name, countryCode: into.countryCode, ...(country && { categoryIds: [country.id] }) } : undefined, link ? { url: link, kind: kindOf(link) === "other" ? null : kindOf(link) } : undefined);
    if (goal) return joinTrip(id, goal);
    goInstead({ place: id }); edit(id);
    // The rest is looked up by itself, where there is something to look up: not for a town, and not without a position, which tells it from others of its name.
    if (at && !wide && !category?.builtIn && !unasked.includes(engine.getStatus().state)) openPart(id, "lookup");
  });
  return <form className="page place form adding" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void save(); }}><h1>Add a place</h1>{link && <Kept link={link} />}
    <label>Name<input value={name} onChange={(e) => setName(e.target.value)} autoFocus={!start.name} required /></label>
    <div><span className="label">Area</span><button type="button" className="btn choose" aria-label="Area" aria-expanded={choosing === "area"} onClick={() => setChoosing(choosing === "area" ? undefined : "area")}>{isNew(into) ? <><span className="flag">{flag(into.countryCode)}</span>{into.name}<small>new, added with it</small></> : pathOf(lib, into?.id)}</button>
      {choosing === "area" ? <AreaPicker lib={lib} value={into && !isNew(into) ? into.id : null} choose={(id) => { place(id ? lib.places.get(id)! : null); setChoosing(undefined); }} />
        : others.length > 0 && <div className="chips instead">{others.map((x) => <button type="button" className="chip" key={key(x)} onClick={() => place(x)}>{x === from ? `Put it inside ${x.name}` : isNew(x) ? `${x.name}, new` : x.name}</button>)}</div>}</div>
    <div><span className="label">Category</span><button type="button" className="btn choose" aria-label="Category" aria-expanded={choosing === "category"} onClick={() => setChoosing(choosing === "category" ? undefined : "category")}>{category ? <><CategoryIcon category={category} />{category.name}</> : "None yet"}</button>
      {choosing === "category" && <div className="field-of kinds-of"><CategoryChips lib={lib} on={(id) => id === category?.id} tap={(id) => { setKind(id === category?.id ? null : lib.categories.get(id)!); setChoosing(undefined); }} /></div>}</div>
    <div><span className="label">Location</span><p className="spot-is">{at ? <><MapPin size={17} /><span>{moved ? "A spot on the map" : found ? [found.address, regionLine(found)].filter(Boolean)[0] : region ? regionLine(region) : "On the map"}</span></> : <span className="quiet">None yet</span>}<button type="button" className="chip" onClick={() => startPlacing(at)}>Pick on the map</button></p></div>
    {problem}<div className="actions"><button className="btn main" disabled={busy || !name.trim()}>Add</button><button type="button" className="btn" onClick={leave}>Back to the search</button></div></form>;
}
