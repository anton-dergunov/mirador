// A trip as a foldable outline: alternatives, days, bases for some nights, places and lines of text.
import { BedDouble, Check, ChevronDown, ChevronsDownUp, ChevronsUpDown, Split } from "lucide-react";
import { allOpen, allShut, isOpen, type Folds } from "../core/fold";
import { count, date, dayDate } from "../core/format";
import type { Library } from "../core/library";
import type { Place, Trip, TripItem } from "../core/model";
import { go } from "../core/nav";
import { tick } from "../core/store";
import { Links } from "./place";
import { Fold, Pic, RatingMark, Text, useFolding } from "./pieces";

const states = { idea: "Idea", planned: "Planned", now: "Under way", done: "Past" };
export const tripLine = (lib: Library, t: Trip) => [states[lib.tripState(t)], date(t.date)].filter(Boolean).join(" · ");

const say = (text: string) => <Text inline>{text}</Text>;
interface Ctx { lib: Library; trip: Trip; folds: Folds; toggle: (id: string) => void; open: (p: Place) => void; chosen?: string; choose: (id: string) => void }

function Item({ i, day, ...c }: Ctx & { i: TripItem; day?: number }) {
  const { lib, open, trip } = c, p = i.placeId ? lib.places.get(i.placeId) : undefined, on = lib.ticked(i), when = day && trip.date && /^\d{4}-\d\d-\d\d/.test(trip.date) ? new Date(Date.parse(trip.date.slice(0, 10)) + (day - 1) * 864e5).toISOString().slice(0, 10) : undefined;
  const area = p && lib.holds(p);
  return <li className={`t-item ${on ? "on" : ""} ${i.ifTime ? "if-time" : ""}`}>
    <button className="tick" role="checkbox" aria-checked={on} aria-label={`${on ? "Not " : ""}done: ${p?.name ?? i.text}`} onClick={() => tick(lib, i, when)}>{on && <Check size={16} strokeWidth={3} />}</button>
    {i.time && <time>{i.time}{i.timeEnd && <small>to {i.timeEnd}</small>}</time>}
    <div className="t-what">{p ? <button className="t-place" onClick={() => (area ? go({ area: p.id }) : open(p))}><Pic lib={lib} place={p} /><span><b>{p.name}</b> <RatingMark rating={lib.rating(p)} size={11} />{i.text && <span className="t-extra">{i.text}</span>}{i.ifTime && <em>if there is time</em>}</span></button>
      : <span className="t-text">{say(i.text ?? "")}{i.ifTime && <em>if there is time</em>}</span>}
      {i.note && <div className="t-note"><Text>{i.note}</Text></div>}</div>
  </li>;
}

function Part({ i, depth, day, ...c }: Ctx & { i: TripItem; depth: number; day?: number }) {
  const { lib, folds, toggle, trip } = c, kids = lib.itemsOf(i.id), open = isOpen(folds, i.id), p = i.placeId ? lib.places.get(i.placeId) : undefined;
  if (i.kind === "item" || (i.kind === "option" && !kids.length)) return <Item {...c} i={i} day={day} />;
  const dates = i.kind === "day" ? [dayDate(trip.date, i.day!), i.dayEnd && dayDate(trip.date, i.dayEnd)].filter(Boolean).join(" to ") : "";
  const all = kids.length ? lib.placesIn(i.id) : [];
  return <li className={`t-part ${i.kind} ${open ? "open" : "shut"} d${depth}`}>
    <button className="t-head" aria-expanded={open} onClick={() => toggle(i.id)}>
      <ChevronDown className="chev" size={18} />
      {i.kind === "day" && <b className="t-day">{i.dayEnd ? `Days ${i.day} to ${i.dayEnd}` : `Day ${i.day}`}</b>}{dates && <span className="t-date">{dates}</span>}
      <span className="t-title">{p?.name ?? (i.text && (i.text !== i.time || undefined) ? say(i.text) : i.kind === "heading" && i.time ? `${i.time}${i.timeEnd ? ` to ${i.timeEnd}` : ""}` : "")}</span>
      {i.nights && <span className="t-nights"><BedDouble size={16} />{count(i.nights, "night")}</span>}
      {!open && kids.length > 0 && <span className="n">{all.length > 0 && i.kind === "day" && !i.text ? all.map((x) => x.name).join(", ") : kids.length}</span>}
    </button>
    {open && <div className="t-in">{i.note && <div className="t-note"><Text>{i.note}</Text></div>}<Parts {...c} of={i.id} depth={depth + 1} day={i.kind === "day" ? i.day : day} /></div>}
  </li>;
}

function Parts({ of, depth, day, ...c }: Ctx & { of: string; depth: number; day?: number }) {
  const { lib, chosen, choose } = c, items = lib.itemsOf(of), options = items.filter((i) => i.kind === "option"), big = options.filter((o) => lib.itemsOf(o.id).length);
  const rest = items.filter((i) => i.kind !== "option"), small = options.length > 0 && !big.length;
  if (small) return <><p className="one-of"><Split size={15} />One of these</p><ul className="t-list choice">{options.map((i) => <Item key={i.id} {...c} i={i} day={day} />)}</ul>{rest.length > 0 && <ul className="t-list">{rest.map((i) => <Part key={i.id} {...c} i={i} depth={depth} day={day} />)}</ul>}</>;
  if (big.length && depth === 0) {
    const title = (o: TripItem) => o.text ?? lib.places.get(o.placeId!)?.name ?? "", now = big.find((o) => o.id === chosen) ?? big[0];
    return <><div className="t-tabs" role="tablist" aria-label="Alternatives">{big.map((o) => <button key={o.id} role="tab" aria-selected={o === now} onClick={() => choose(o.id)}>{title(o)}</button>)}</div>
      {now.note && <div className="t-note"><Text>{now.note}</Text></div>}<Parts {...c} of={now.id} depth={1} /></>;
  }
  return <ul className="t-list">{items.map((i) => <Part key={i.id} {...c} i={i} depth={depth} day={day} />)}</ul>;
}

/** Which alternative is shown, on the page and on the map. The first one until another is chosen. */
export const optionOf = (lib: Library, trip: Trip, chosen?: string) => { const big = lib.itemsOf(trip.id).filter((i) => i.kind === "option" && lib.itemsOf(i.id).length); return (big.find((o) => o.id === chosen) ?? big[0])?.id; };

export function TripOutline({ lib, trip, open, chosen, choose }: { lib: Library; trip: Trip; open: (p: Place) => void; chosen?: string; choose: (id: string) => void }) {
  const f = useFolding(`trip:${trip.id}`, lib.itemsOf(trip.id).length > 12 ? allShut : allOpen), links = lib.linksOf(trip.id);
  const deep = lib.itemsOf(optionOf(lib, trip, chosen) ?? trip.id).some((i) => lib.itemsOf(i.id).length), isOpen = f.folds.open || f.folds.except.size > 0;
  return <div className="trip">
    {trip.note && <Text>{trip.note}</Text>}
    {deep && <div className="list-tools"><button className="quiet-btn" onClick={() => f.setAll(!isOpen)}>{isOpen ? <ChevronsDownUp size={17} /> : <ChevronsUpDown size={17} />}{isOpen ? "Fold all" : "Unfold all"}</button></div>}
    <Parts lib={lib} trip={trip} folds={f.folds} toggle={f.toggle} open={open} chosen={chosen} choose={choose} of={trip.id} depth={0} />
    {lib.pagesOf(trip.id).map((p) => <Fold key={p.id} title={p.title}><Text>{p.body}</Text></Fold>)}
    {links.length > 0 && <Fold title="Links" count={links.length}><Links links={links} /></Fold>}
  </div>;
}
/** A trip in one line, the same everywhere: its name, its state, and when. */
export const TripRow = ({ lib, trip, grouped }: { lib: Library; trip: Trip; grouped?: boolean }) => <button className="trip-row" onClick={() => go({ trip: trip.id })}><b>{trip.name}</b><small>{grouped && lib.tripState(trip) !== "now" ? date(trip.date) : tripLine(lib, trip)}</small></button>;
