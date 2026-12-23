// The list: all countries, or what is in one area.
import { flag } from "../core/continents";
import { allOpen, allShut } from "../core/fold";
import type { Library } from "../core/library";
import type { Place } from "../core/model";
import { usePrefs } from "../core/prefs";
import { AreaAbout, areaLine } from "../ui/place";
import { FilterNote, Fold, ListTools, useFilter, useFolding } from "../ui/pieces";
import { useSearch } from "../ui/tasks";
import { Row, Tree, size, type Node } from "../ui/tree";
import { TripRow } from "../ui/trip";

const hasAbout = (lib: Library, a: Place) => !!(a.summary || a.note || a.duration || a.season || a.facts || lib.linksOf(a.id).length || lib.pagesOf(a.id).length);

export function PlacesView({ lib, area, list, open, last }: { lib: Library; area?: Place; list: Node[]; open: (p: Place) => void; last?: string }) {
  const { layout } = usePrefs(), search = useSearch(), filter = useFilter(), f = useFolding(area?.id ?? "top", area && !list.some((n) => n.kind === "area") ? allOpen : allShut);
  const tree = { lib, folds: f.folds, toggle: f.toggle, layout, open, last };
  const folds = list.some((n) => n.kind === "group" || (n.kind === "area" && layout === "rows")) ? f : undefined, tools = <ListTools folds={folds?.folds} setAll={folds?.setAll} />;
  if (!area) {
    const found = search.text ? lib.search(search.text).filter((p) => lib.matches(p, filter)) : [];
    return <div className="page"><h1 className="unseen" data-title>Places</h1>{search.field}
      {search.text ? <><FilterNote lib={lib} shown={found.length} /><div className="rows found">{found.slice(0, 80).map((p) => <Row key={p.id} lib={lib} place={p} open={open} last={last} line={lib.path(p).map((x) => x.name).join(" › ") || lib.category(p)?.name} />)}</div>{!found.length && <p className="quiet">Nothing found for “{search.text}”.</p>}</>
        : <>{tools}<FilterNote lib={lib} shown={size(list)} />{lib.top().map((c) => { const part = c.places.flatMap((p) => list.filter((n) => n.kind !== "group" && n.place === p)); return part.length > 0 && <section className="continent" key={c.name}><h4>{c.name}</h4><Tree {...tree} list={part} /></section>; })}</>}</div>;
  }
  const trips = lib.tripsOf(area);
  return <div className="page"><h1 data-title>{area.countryCode && <span className="flag">{flag(area.countryCode)} </span>}{area.name}</h1><p className="under">{areaLine(lib, area)}</p>
    {trips.length > 0 && <section className="trips-here"><h4>Trips</h4>{trips.map((t) => <TripRow key={t.id} lib={lib} trip={t} />)}</section>}
    {hasAbout(lib, area) && <Fold title={`About ${area.name}`} key={area.id}><AreaAbout lib={lib} area={area} /></Fold>}
    {tools}<FilterNote lib={lib} shown={size(list)} /><Tree {...tree} list={list} within={area.id} /></div>;
}
