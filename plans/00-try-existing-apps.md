# Session 00: try the existing apps

## Goal

See for ourselves how TREK, AdventureLog and TRIP compare with what Mirador should be. This confirms or changes the decision to build (about 90% likely to stand), and collects ideas to borrow.

Read: [../docs/requirements.md](../docs/requirements.md), [../docs/references.md](../docs/references.md).

## Steps

- [ ] Pick about 20 real places that cover the hard cases, and keep them in `private/samples/`: a museum, a garden, a cafe with only a name, a theatre, a seasonal activity with no single location, a walk, a trail across countries, a city with sights inside it, a country that is one city, and a trip with alternatives.
- [ ] Install each app from its official image, in its own throwaway Docker project on the laptop, with its data in a folder made for this. Check free memory first, and run one app at a time.
- [ ] Enter the samples, through the API where there is one.
- [ ] Compare each app with the requirements. The ones that decide: R8 and R9 (places and flexible areas), R11 (notes on a country or region), R17 (grouping), R35 to R38 (offline reading, maps, editing, conflicts), R42 (GPX), R50 and R51 (visits, undated trips), R58 (agent access).
- [ ] Check offline use on a phone or tablet. This needs HTTPS: use a temporary private address, or run that app on the server for a day, away from the other apps.
- [ ] Take screenshots of the screens worth remembering, into `private/`, and describe the ideas in `docs/references.md`. AdventureLog's interface deserves particular attention.
- [ ] Remove the containers, images, volumes and data folders of this session, and nothing else.

## Decide with Anton

Build, or use one of these? If build: which ideas to borrow.

## Done when

`docs/references.md` holds what was seen, not only what was read; D1 in `docs/decisions.md` is confirmed or changed; nothing is left running.
