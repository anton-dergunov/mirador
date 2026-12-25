// My places by distance: from where I am, or from a chosen place (R29). The map beside shows the same places.
import { LocateFixed } from "lucide-react";
import { useEffect } from "react";
import { km } from "../core/format";
import type { Library } from "../core/library";
import { myPosition, usePosition } from "../core/position";
import type { Place } from "../model.gen";
import { FilterNote } from "./lists";
import { pathLine } from "./places";
import { useAction } from "./pieces";
import { Row } from "./tree";

export type Nearby = { place: Place; km: number }[];
interface Props { lib: Library; centre?: Place; list: Nearby; open: (p: Place) => void; last?: string }

export function NearPage({ lib, centre, list, open, last }: Props) {
  const here = usePosition(), { busy, run, problem } = useAction();
  const find = () => run(async () => void (await myPosition()));
  // The page is opened by a tap on "Near me", so the position may be asked for at once; never again by itself.
  useEffect(() => { if (!centre && !here) find(); }, [centre?.id]);
  const title = centre ? `Near ${centre.name}` : "Near me";
  if (centre && !lib.at(centre)) return <div className="page"><h1>{title}</h1><p className="quiet">{centre.name} has no location yet.</p></div>;
  if (!centre && !here) return <div className="page"><h1>{title}</h1><p className="under">My places by distance from where I am.</p>{problem}
    <div className="actions"><button className="btn main" disabled={busy} onClick={find}><LocateFixed size={18} />{busy ? "Looking…" : "Find my position"}</button></div></div>;
  return <div className="page near-page"><h1>{title}</h1>
    {!centre && <p className="under">From where I was {Date.now() - here!.time < 90_000 ? "just now" : new Date(here!.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}, within about {km(here!.accuracy / 1000)}.
      {" "}<button className="link-btn" disabled={busy} onClick={find}>{busy ? "Looking…" : "Look again"}</button></p>}
    {problem}<FilterNote lib={lib} shown={list.length} />
    <div className="rows found">{list.map(({ place, km: d }) => <Row key={place.id} lib={lib} place={place} open={open} last={last} line={[km(d), pathLine(lib, place)].filter(Boolean).join(" · ")} />)}</div>
    {!list.length && <p className="quiet">No place with a location here.</p>}</div>;
}
