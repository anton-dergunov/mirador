// One place, in the room the list had.
import type { Library } from "../core/library";
import type { Place } from "../core/model";
import { Kinds, PlaceBody } from "../ui/place";
import { Pic, RatingControl } from "../ui/pieces";

export function PlaceView({ lib, place, open }: { lib: Library; place: Place; open: (p: Place) => void }) {
  return <article className="page place">
    {lib.cover(place) && <div className="hero"><Pic lib={lib} place={place} big eager /></div>}
    <div className="title"><h1 data-title>{place.name}</h1><RatingControl lib={lib} place={place} /></div>
    {place.otherNames && <p className="under">{place.otherNames.join(", ")}</p>}<Kinds lib={lib} place={place} />
    <PlaceBody lib={lib} place={place} open={open} />
  </article>;
}
