// All trips by when they are, and one trip as an outline.
import type { Library } from "../core/library";
import type { Place, Trip } from "../core/model";
import { TripOutline, TripRow, tripLine } from "../ui/trip";

export const TripsView = ({ lib }: { lib: Library }) => <div className="page"><h1 data-title>Trips</h1>
  {lib.tripGroups().map((g) => <section className="trip-group" key={g.name}><h2>{g.name}</h2>{g.trips.map((t) => <TripRow key={t.id} lib={lib} trip={t} grouped />)}</section>)}
  {!lib.trips.length && <p className="quiet">No trips yet.</p>}</div>;

export const TripView = ({ lib, trip, open, chosen, choose }: { lib: Library; trip: Trip; open: (p: Place) => void; chosen?: string; choose: (id: string) => void }) =>
  <div className="page"><h1 data-title>{trip.name}</h1><p className="under">{tripLine(lib, trip)}</p><TripOutline lib={lib} trip={trip} open={open} chosen={chosen} choose={choose} /></div>;
