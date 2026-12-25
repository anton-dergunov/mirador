# Session 23: order and categories

## Goal

Lists can be put in order by hand, categories have their own page, and a place can start from a link.

Covers: R45, R59, R79. Read: "Editing", "Adding a place" and "Still to design" in [../docs/design.md](../docs/design.md), and D46, D47, D66 in [../docs/decisions.md](../docs/decisions.md).

The second half of session 19, which built the search, the card and picking on the map.

## The order of a list

- [ ] While an area is being edited, its places can be dragged into another order, within a group and in an ungrouped list, by touch as well. Its areas too. Arrows are the way on a keyboard. Take a maintained library for dragging. `moveOps` in `web/src/sync/edits.ts` writes the positions, as it does for links.
- [ ] A place shown in several areas has only one position. Decide whether that is enough before building it.
- Trips need the same for their items (13).

## Categories

- [ ] A page for them, opened from Settings: add, rename, move to another group, reorder, choose an icon, merge into another. Merging moves places and links along and is undone in one step. Icons are found by the category's name now, so a renamed one has to keep its icon in `icon`. The four built-in ones can only be renamed.
- [ ] The rules that guess a new place's category (`types` and `names` in `web/src/core/guess.ts`) also find it by its name. After a rename or a merge they have to find it still, in the same way as the icon.

## Links

- [ ] Add from a pasted link, which is kept as a reference; the name is asked for. The add page (`web/src/ui/add.tsx`) now says that such a link has no position. A full Google Maps link already gives name and position.
- [ ] Android: Mirador in the share menu (`share_target` in `web/vite.config.ts`, and the path in `api.py`). iPhone and iPad don't offer this to web apps, so there it is copy, then paste.
- Reading the page behind a link, short Google Maps links included, belongs to session 11.

## A small model for area and category, only if it is needed

First ask Anton how often the rules' guess was wrong or missing (D66). If rarely, drop this.

- [ ] Only when the rules can't tell: `POST /api/suggest`, in a new `src/mirador/suggest.py`, through `httpx`. The card never waits for it, and it never replaces a choice Anton made. After 4 s, or on any error, the rules' answer stays. Only existing areas and categories are accepted as an answer. At most 100 calls a day.
- [ ] Settings: `MIRADOR_GEMINI_KEY_FILE` (the key that Watchlist uses, agreed with Anton) and `MIRADOR_GEMINI_MODELS`, a list tried in order, because the free quota of one model can be used up. Deploy copies the key as it does the backup token; it is never printed, logged or committed. Ask the service which models the key offers. Start with `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`; Anton remembers a 3.8, which goes first if it exists.
- [ ] What it sees: the name of the new place, and the names of areas and categories. Never notes, ratings or visits.
- [ ] `.mirador-deploy.example`, `deploy/compose.yaml` and `deploy/README.md` know the new settings.

## Anton tries

- Put a list in order on the tablet and on the phone. Rename a category and merge two. Share a link from Android.
