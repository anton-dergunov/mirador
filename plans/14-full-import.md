# Session 14: full import

## Goal

All travel places are in Mirador, and nothing is lost. Several sessions: one for each big country, then the small ones in batches.

Covers: R4, R7, R10, R67 to R69, R71 to R73. Read: "For the import" in [../docs/data-model.md](../docs/data-model.md#for-the-import), "Imports" and the scripts in [../docs/architecture.md](../docs/architecture.md#command-line-and-agents), and `private/import/uk/`, which is the example to follow: the copied notes, `records/*.yaml`, `leftovers.yaml` and `review.md`.

## Where it stands (2026-12-31)

All countries and named places are in the app with the text of the notes, and every line is accounted for. Still to do: locations, sites and opening times, descriptions with the translation from Russian, borders, and the list of doubts for Anton. **Start from "State: the handoff" at the end of `private/import/README.md`.** The unsorted ideas get a session of their own.

## Steps

- [x] Bring in what changed in the UK notes since session 08, with Anton's answers to `private/import/uk/review.md`. The commands are in the README there. The UK's list of hiking trails and two notes on trails are still to come in as well.
- [x] Before each country: were categories merged or removed in the app? The import still names the old ones, and a new place would come in without a category. Point the short names under `categories` in the import's settings at the category that took them in.
- [x] France and Vietnam are there already, each with one trail from session 12 (Tour du Mont Blanc, Ha Giang Loop). The import must take these records and not make a second one. The same goes for the West Highland Way, Round the Island and the Cotswolds by bicycle in the UK. The notes on two trails are in their guides already, with their links (26): the Tour du Mont Blanc, and the West Highland Way with its part of the list of hiking trails. Don't import them again. The Tour du Mont Blanc also has its visit and a note in Anton's words. For the other three only the links came from the notes of the trips (Cotswolds, Isle of Wight, Vietnam); the trips themselves are still to come.
- [ ] Trails come in without guides: one is written when Anton asks for it (D109). Look for route files of the walks and trails of other countries as in 26, each with its source ([agent-places.md](../docs/agent-places.md#routes)).
- [x] The big countries: Argentina, China, Thailand, Japan, Turkey. Agree on the areas first. Some have no country code, or are cities that are countries (Tibet, Hong Kong, Macau): ask where they belong.
- [ ] The other countries, the places, walks, trails, experiences and the unsorted ideas.
- [ ] After each country: `scripts/vault/missing.py` for places without coordinates and `scripts/vault/borders.py` for the borders of its towns and regions, as for the UK (`picks.yaml`, `borders.yaml` in `private/import/uk/`). A town added in the app gets no border by itself; the second script finds these too. Anton looks at what is left (`locations-review.md`).
- [x] The trip notes name places too. Bring them in with their country, as normal places (D115), and leave the trips themselves to 15. Vietnam has details already (13): the import must keep them.
- [ ] Text in Russian is moved as it is, and marked for translation. Anton arranges the translation.
- [ ] The check for lost content, over everything. Anton reviews the leftovers and the doubtful locations. Ask whether before the import or after it, as with the UK (D55).

## Decide with Anton

What happens to the old notes once all is checked. Until then they stay untouched. Packing, gear and hints stay in Obsidian in any case.

## Known from session 03

Many of the vault's pictures are small: 195 of 349 files are under 400 pixels on their longer side, because the old script shrank them. That is enough for a list, but blurred as a cover on the tablet. Import them as they are; larger ones are offered in the app: Settings → Pictures (D84).
