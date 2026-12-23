# Session 03: interface design

## Goal

Agree on how Mirador looks and moves, with clickable mockups, before building it. Expect several rounds.

Covers: R25, R26, R32, R33. Read: [../docs/data-model.md](../docs/data-model.md), the first question in [17-open-questions.md](17-open-questions.md), the impressions in [../docs/references.md](../docs/references.md), and Rumbo's and Watchlist's screens.

## Steps

- [x] Prepare sample content in `private/`, with real pictures, so that the mockups can be judged properly. `private/samples/` already has about 890 records made from the real notes (`load.py` turns them into plain records); they need pictures.
- [x] Mock up two or three directions of the main screens, for the tablet sideways and the phone upright:
  - home: where the app opens;
  - a country with its regions, folded at each level of detail;
  - a long list grouped by category, and a short flat one;
  - a place: picture, my note, rating, visited, links, practical details folded away, Open in Google Maps;
  - the map beside a list on the tablet, and the map with a sheet on the phone;
  - a trip as a foldable outline, with alternatives, days and nights; and a walk with its route;
  - the rating, both ways: three levels and a minus, and five stars;
  - the question on a conflict, with both versions of one field;
  - quick add on the phone.
- [x] Serve them so that they open on the iPad and the phones.
- [ ] Iterate with Anton until one direction is chosen.
  - [x] Round 1: Outline, Pictures and Map. All three were too much.
  - [x] Research into a simpler concept, and one mockup of it for browsing (round 2).
  - [ ] Anton tries round 2 on the 13-inch iPad, the iPad mini and the phone.
  - [ ] Round 3: adding a place, an Edit mode for every field, date and note on any visit, one conflict screen for all fields.
- [ ] Write the result into `docs/design.md`: colours, type, spacing, icons (with licences), light and dark, and how each view behaves. *The concept, the behaviour and the research are there since round 2; the look is still missing.*

## Where it stands

Round 2 is ready since 2026-12-23: one mockup of the concept in [../docs/design.md](../docs/design.md), which only browses. [../prototype/](../prototype/README.md) says how to run it. Anton's notes arrive in `private/mockups/feedback.jsonl` or in the chat. Each round: go through the open notes, change the mockup, mark the notes as handled, and ask Anton to look again. Anton decides on the iPad and a phone; the Boox only has to be readable (high contrast).

Decided so far: D15 (stars), D22 (the concept), D23 (no inbox).

## Decide with Anton

Whether the concept holds; one and two stars instead of "not for me"; the word "Ideas" for trips without a date; the name's icon (Lookout is ahead; more proposals behind the flask button).

## Done when

Anton has confirmed the concept on the actual devices, and `docs/design.md` describes it.
