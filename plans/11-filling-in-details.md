# Session 11: filling in details

## Goal

Give a name or a link, and get a tidy entry to approve.

Covers: R18, R24, R45, R46, R49. Read: D7 in [../docs/decisions.md](../docs/decisions.md).

## Proposals in the lists (D53)

Today a proposed place is only under "Proposed". That suits a whole new area. The usual case will be a few new places for a city that is there already, and those are better seen where they would stand.

- [ ] A switch: the collection (the default), with proposals, or only proposals. It belongs to the filter, so it applies to lists, search and the map together. It is offered only while something is proposed.
- [ ] With it, a proposed place stands in its area and group, marked as proposed, and its page offers Accept and Skip as now. After deciding, the list stays where it was.
- [ ] Counts: the number beside an area stays that of the collection; what is proposed is shown apart ("119 · 5 proposed").
- [ ] The quiet line "Proposed (n)" turns the switch on, instead of opening a list of its own. Then the page "Proposed" can go.
- Where: `shown` in the constructor of `web/src/core/library.ts` leaves out every place with a state; the filter is in `web/src/ui/lists.tsx`; `Proposals` and `ProposedPage` are in `web/src/ui/places.tsx`; accepting and skipping, with undo, are in `web/src/sync/edits.ts` and stay as they are. Nothing changes on the server.

## Steps

- [ ] Look up a place: location, official site, ticket cost, opening times, access rules. Sources sit behind one module, so that any of them can be replaced: OpenStreetMap, Wikipedia, Wikidata, Google.
- [ ] Usual visit length where a source has it. Check first whether Google's API gives it at all, or only the Google Maps app.
- [ ] From a pasted link to a proposed entry. Instagram may refuse to be read; then keep the link and ask for the name.
- [ ] Show what was found beside what is there. Anton's own words are never overwritten: lookups fill `summary`, `facts`, `locations` and `links`, never `note`.
- [ ] Keep the source and date of practical facts, because prices and times change.

## Decide with Anton

Whether Google's results are worth a key with billing, after a comparison on about 20 places.
