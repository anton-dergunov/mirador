# Session 13: visits and trips

## Goal

A log of where I have been, and plans for where I want to go. Probably two sessions.

Covers: R21, R22, R34, R50 to R57. Read: "Visit", "Trip" and "Dates" in [../docs/data-model.md](../docs/data-model.md), and the trips in `private/samples/records/`.

## Steps

**Visits**
- [ ] Log a visit in a tap or two, with date, note and a couple of photos, with or without a trip.
- [ ] The place page shows every visit, and its trip if there was one.
- [ ] Approximate dates: year, season, month or day, a span, "about", or none.

**Trips**
- [ ] The trip's page, from the mockup (`prototype/src/ui/trip.tsx`). Since 06 a tapped trip, in the list, on a place or in search, only marks it in the list and shows its places on the map: `TripsPage` in `web/src/ui/places.tsx`.
- [ ] Trips with and without dates; planned, under way, done, worked out from the dates.
- [ ] The outline: options, days, headings with nights, places and plain lines, folded and moved freely. For moving there is `Ordered` in `web/src/ui/order.tsx` and `orderOps` in `web/src/sync/edits.ts`; they order one list, and dragging from one into another has to be added.
- [ ] Put places into a trip from a list, from the map, or from "nearby".
- [ ] Alternatives within a plan.
- [ ] `day` and `dayEnd` merge separately in sync, so edits on two devices can add up to an item that ends before it begins. That change is then refused and shown, not lost; treat the two as one value.
- [ ] Days, optional: drag places between them, with a place for "if there is time". No warnings.
- [ ] A trip on the map, and offline.
- [ ] Ticking a place in a trip makes the visit. After a trip: mark what was visited, in one go.
- [ ] The time a day's places take, added up *(low priority)*.

## Decide with Anton

How planning by day should work, since Wanderlog's way never did.
