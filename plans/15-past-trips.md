# Session 15: past trips

## Goal

The trips already made are in the log.

Covers: R57, R68, R74. Read: `private/trips/README.md`, and "Trip" in [../docs/data-model.md](../docs/data-model.md#trip).

**What there is since 13:** `private/trips/timeline.yaml` holds the journeys since 2012, from tickets, bookings and notes, each with its stops, its source and how sure it is; `timeline.md` is the same to read and correct, and `questions.md` what only Anton can say. Bath, the Cotswolds, Brighton, the Isle of Wight and Wales are in the app: `private/import/uk/records/40-trips.yaml` is the example to follow.

## Steps

- [ ] Anton answers `private/trips/questions.md`, or as much of it as is remembered.
- [ ] Move the trip notes: ticked places become visits, and the rest of the text stays with the trip. A long journey is one trip with stops (D111).
- [ ] Journeys that are known only from tickets, as trips with dates and stops, once Anton has confirmed them. A ticket never makes a visit.
- [ ] Go through older trips with Anton from memory, by dictation; approximate dates are fine.
- [ ] Add the places these trips bring up that Mirador doesn't have yet: those of Anton's own notes as normal places (D115), anything else as proposals.
- [ ] The check for lost content.

**A listed place is not a visit.** Anton usually plans more than gets done, to have options. So the places of a trip note come in as the trip's outline, and only ticks make visits. For trips without ticks, first compare with the "visited" lists in the country notes, then go through the rest with Anton. The doubts found so far are in `private/samples/leftovers.md`.
