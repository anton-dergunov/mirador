// A trip as a foldable outline: alternatives, days, bases for some nights, places and lines of text.
import { BedDouble, Check, ChevronDown, Split } from "lucide-react";
import { useState } from "react";
import { headingOpen, toggled, type Folds, type Level } from "../core/fold";
import { count, date, dayDate } from "../core/format";
import type { Library } from "../core/library";
import type { Place, Trip, TripItem } from "../core/model";
import { go } from "../core/nav";
import { tick } from "../core/store";
import { Links } from "./place";
import { Fold, Pic, RatingMark, Text, useFolding } from "./pieces";

export type OptionStyle = "fold" | "cards" | "tabs";
const states = { idea: "Idea", planned: "Planned", now: "Under way", done: "Done" };
export const tripLine = (lib: Library, t: Trip) => [states[lib.tripState(t)], date(t.date), count(lib.placesIn(t.id).length)].filter(Boolean).join(" · ");
export const tripCover = (lib: Library, t: Trip): Place | undefined => [...(t.areaIds ?? []).map((id) => lib.places.get(id)!), ...lib.placesIn(t.id)].find((p) => p && lib.cover(p));

export const optionsOf = (lib: Library, id: string) => lib.itemsOf(id).filter((i) => i.kind === "option");
export const useOption = (trip: Trip) => { const [chosen, set] = useState<Record<string, string>>({}); return [chosen[trip.id], (id?: string) => set({ ...chosen, [trip.id]: id ?? "" })] as const; };

const say = (text: string) => <Text inline>{text}</Text>;
interface Ctx { lib: Library; trip: Trip; level: Level; folds: Folds; setFolds: (f: Folds) => void; style: OptionStyle; open: (p: Place) => void; chosen?: string; choose?: (id: string) => void }

function Item({ i, day, ...c }: Ctx & { i: TripItem; day?: number }) {
  const { lib, open, trip } = c, p = i.placeId ? lib.places.get(i.placeId) : undefined, on = lib.ticked(i), when = day && trip.date && /^\d{4}-\d\d-\d\d/.test(trip.date) ? new Date(Date.parse(trip.date.slice(0, 10)) + (day - 1) * 864e5).toISOString().slice(0, 10) : undefined;
  const area = p && lib.holds(p);
  return <li className={`t-item ${on ? "on" : ""} ${i.ifTime ? "if-time" : ""}`}>
    <button className="tick" role="checkbox" aria-checked={on} aria-label={`${on ? "Not " : ""}done: ${p?.name ?? i.text}`} onClick={() => tick(lib, i, when)}>{on && <Check size={16} strokeWidth={3} />}</button>
    {i.time && <time>{i.time}{i.timeEnd && <small>to {i.timeEnd}</small>}</time>}
    <div className="t-what">{p ? <button className="t-place" onClick={() => (area ? go({ area: p.id }) : open(p))}><Pic lib={lib} place={p} /><span><b>{p.name}</b> <RatingMark rating={lib.rating(p)} size={11} />{i.text && <span className="t-extra">{i.text}</span>}{i.ifTime && <em>if there is time</em>}</span></button>
      : <span className="t-text">{say(i.text ?? "")}{i.ifTime && <em>if there is time</em>}</span>}
      {i.note && (c.level === "all" || !p) && <div className="t-note"><Text>{i.note}</Text></div>}</div>
  </li>;
}

function Part({ i, depth, day, ...c }: Ctx & { i: TripItem; depth: number; day?: number }) {
  const { lib, level, folds, setFolds, trip } = c, kids = lib.itemsOf(i.id), isOpen = headingOpen(level, folds, i.id), p = i.placeId ? lib.places.get(i.placeId) : undefined;
  if (i.kind === "item" || (i.kind === "option" && !kids.length)) return <Item {...c} i={i} day={day} />;
  const dates = i.kind === "day" ? [dayDate(trip.date, i.day!), i.dayEnd && dayDate(trip.date, i.dayEnd)].filter(Boolean).join(" to ") : "";
  const all = kids.length ? lib.placesIn(i.id) : [];
  return <li className={`t-part ${i.kind} ${isOpen ? "open" : "shut"} d${depth}`}>
    <button className="t-head" aria-expanded={isOpen} onClick={() => setFolds(toggled(folds, i.id, isOpen))}>
      <ChevronDown className="chev" size={18} />
      {i.kind === "day" && <b className="t-day">{i.dayEnd ? `Days ${i.day} to ${i.dayEnd}` : `Day ${i.day}`}</b>}{dates && <span className="t-date">{dates}</span>}
      <span className="t-title">{p?.name ?? (i.text && (i.text !== i.time || undefined) ? say(i.text) : i.kind === "heading" && i.time ? `${i.time}${i.timeEnd ? ` to ${i.timeEnd}` : ""}` : "")}</span>
      {i.nights && <span className="t-nights"><BedDouble size={16} />{count(i.nights, "night")}</span>}
      {!isOpen && kids.length > 0 && <span className="n">{all.length > 0 && i.kind === "day" && !i.text ? all.map((x) => x.name).join(", ") : kids.length}</span>}
    </button>
    {isOpen && <div className="t-in">{i.note && <div className="t-note"><Text>{i.note}</Text></div>}<Parts {...c} of={i.id} depth={depth + 1} day={i.kind === "day" ? i.day : day} /></div>}
  </li>;
}

function Parts({ of, depth, day, ...c }: Ctx & { of: string; depth: number; day?: number }) {
  const { lib, style, chosen, choose } = c, items = lib.itemsOf(of), options = items.filter((i) => i.kind === "option"), big = options.filter((o) => lib.itemsOf(o.id).length);
  const rest = items.filter((i) => i.kind !== "option"), small = options.length > 0 && !big.length;
  if (small) return <><p className="one-of"><Split size={15} />One of these</p><ul className="t-list choice">{options.map((i) => <Item key={i.id} {...c} i={i} day={day} />)}</ul>{rest.length > 0 && <ul className="t-list">{rest.map((i) => <Part key={i.id} {...c} i={i} depth={depth} day={day} />)}</ul>}</>;
  if (big.length && depth === 0 && style !== "fold") {
    const title = (o: TripItem) => o.text ?? lib.places.get(o.placeId!)?.name ?? "", now = big.find((o) => o.id === chosen) ?? big[0];
    const inside = (o: TripItem) => <>{o.note && <div className="t-note"><Text>{o.note}</Text></div>}<Parts {...c} of={o.id} depth={1} /></>;
    if (style === "cards") return <div className="t-cards">{big.map((o) => <article key={o.id}><header><h3>{title(o)}</h3>{lib.placesIn(o.id).some((p) => lib.cover(p)) && <div className="strip">{lib.placesIn(o.id).filter((p) => lib.cover(p)).slice(0, 4).map((p) => <Pic key={p.id} lib={lib} place={p} />)}</div>}</header>{inside(o)}</article>)}</div>;
    return <><div className="t-tabs" role="tablist">{big.map((o) => <button key={o.id} role="tab" aria-selected={o === now} onClick={() => choose?.(o.id)}>{title(o)}</button>)}</div>{inside(now)}</>;
  }
  return <ul className="t-list">{items.map((i) => <Part key={i.id} {...c} i={i} depth={depth} day={day} />)}</ul>;
}

const tripLevels: [Level, string][] = [["areas", "Days"], ["names", "Places"], ["all", "All"]];
export function TripOutline({ lib, trip, style, open, chosen, choose }: { lib: Library; trip: Trip; style: OptionStyle; open: (p: Place) => void; chosen?: string; choose?: (id: string) => void }) {
  const long = lib.itemsOf(trip.id).length > 12, f = useFolding(`trip:${trip.id}`, long ? "areas" : "all"), deep = lib.itemsOf(trip.id).some((i) => lib.itemsOf(i.id).length);
  const links = lib.linksOf(trip.id);
  return <div className="trip">
    {trip.note && <Text>{trip.note}</Text>}
    {deep && <div className="seg levels" role="group" aria-label="Level of detail">{tripLevels.map(([l, name]) => <button key={l} aria-pressed={f.level === l} onClick={() => f.setLevel(l)}>{name}</button>)}</div>}
    <Parts lib={lib} trip={trip} level={f.level} folds={f.folds} setFolds={f.setFolds} style={style} open={open} chosen={chosen} choose={choose} of={trip.id} depth={0} />
    {lib.pagesOf(trip.id).map((p) => <Fold key={p.id} title={p.title}><Text>{p.body}</Text></Fold>)}
    {links.length > 0 && <Fold title="Links" count={links.length}><Links links={links} /></Fold>}
  </div>;
}
export function TripList({ lib }: { lib: Library }) {
  const order = ["now", "planned", "idea", "done"] as const;
  return <div className="trip-list">{order.map((s) => { const list = lib.trips.filter((t) => lib.tripState(t) === s).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")); return list.length ? <section key={s}><h4>{{ now: "Under way", planned: "Planned", idea: "Ideas, no date yet", done: "Done" }[s]}</h4>
    {list.map((t) => { const c = tripCover(lib, t); return <button className="trip-card" key={t.id} onClick={() => go({ trip: t.id })}>{c && <Pic lib={lib} place={c} big />}<span><b>{t.name}</b><small>{tripLine(lib, t)}</small></span></button>; })}</section> : null; })}</div>;
}
