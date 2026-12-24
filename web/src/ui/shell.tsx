// The frame: two tabs, Settings, and one thing at a time. Session 06 puts the map beside it.
import { ArrowLeft, Luggage, MapPin, Settings } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { replica, useLibrary, useStatus, useWaiting } from "../app";
import { back, go, goTab, tabOf, useWhere, write } from "../core/nav";
import { useUpdateReady } from "../pwa";
import { EditPage } from "./edit";
import { AreaPage, PlacePage, PlacesPage, TripsPage } from "./places";
import { QuestionPage } from "./question";
import { SettingsPage } from "./settings";
import { SignIn } from "./signin";

const scrolled = new Map<string, number>();
/** A page that scrolls, and comes back where it was left. */
function Scroll({ keep, children }: { keep: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ref.current!.scrollTop = scrolled.get(keep) ?? 0; }, [keep]);
  return <div className="scroll" ref={ref} onScroll={(e) => scrolled.set(keep, e.currentTarget.scrollTop)}>{children}</div>;
}

export function Shell() {
  const lib = useLibrary(), w = useWhere(), status = useStatus(), waiting = useWaiting().length, ready = useUpdateReady(), key = write(w);
  const wanted = w.place ?? w.area, place = wanted ? lib.places.get(wanted) : undefined, area = place && (w.area || lib.holds(place)) ? place : undefined, tab = tabOf(w);
  const attention = lib.questions.length + replica.refused().length > 0 || ready || ["signedOut", "outdated", "replaced"].includes(status.state);
  useEffect(() => { document.title = place ? `${place.name} · Mirador` : "Mirador"; }, [place]);
  if (!replica.meta.token && !replica.meta.lastSync) return <SignIn />;
  const top = w.view === "home" && !wanted || w.view === "trips", above = place && lib.parent(place);
  const up = w.view === "edit" && place ? (area ? { area: place.id } : { place: place.id }) : w.view === "add" ? { area: w.area } : w.view === "home" && above ? { area: above.id } : {};
  const path = place && w.view === "home" ? lib.path(place) : [];
  const page = w.view === "settings" ? <SettingsPage lib={lib} /> : w.view === "question" ? <QuestionPage lib={lib} id={w.question ?? ""} key={w.question} />
    : w.view === "add" ? <EditPage lib={lib} area={place} key={key} /> : wanted && !place ? <div className="page"><p className="quiet">This place isn't there any more.</p></div>
    : w.view === "edit" && place ? <EditPage lib={lib} place={place} key={key} /> : w.view === "trips" ? <TripsPage lib={lib} /> : area ? <AreaPage lib={lib} area={area} /> : place ? <PlacePage lib={lib} place={place} /> : <PlacesPage lib={lib} />;
  const says = ["Settings and sync", waiting > 0 && `${waiting} waiting to be sent`, attention && "something to decide"].filter(Boolean).join(", ");
  return <div className="shell"><header className="top"><nav className="tabs" aria-label="Main">
      <button aria-current={tab === "places" && w.view !== "settings" && w.view !== "question" ? "page" : undefined} onClick={() => goTab("places")}><MapPin size={18} />Places</button><button aria-current={tab === "trips" ? "page" : undefined} onClick={() => goTab("trips")}><Luggage size={18} />Trips</button></nav>
      <span className="gap" /><button className={`round ${w.view === "settings" ? "on" : ""}`} aria-label={says} title={says} onClick={() => go({ view: "settings" })}><Settings size={21} />{waiting > 0 && <i className="waits">{waiting}</i>}{attention && <i className="dot" />}</button></header>
    <main className="text-side">
      {!top && <div className="up"><button className="round" aria-label="Back" onClick={() => back(up)}><ArrowLeft size={22} /></button><nav className="path" aria-label="Where it is">{place && w.view === "home" && !path.length && <button onClick={() => go({})}>Places</button>}{path.map((p) => <button key={p.id} onClick={() => go({ area: p.id })}>{p.name}</button>)}</nav></div>}
      <Scroll keep={key} key={key}>{page}</Scroll></main></div>;
}
