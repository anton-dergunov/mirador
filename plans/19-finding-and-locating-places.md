# Session 19: finding and locating places

## Goal

A place is found by its name and brings its location, area and category with it. The same search gives a location to a place that is there already. Lists can be put in order by hand, and categories have their own page.

Covers: R4, R12, R37, R44, R45, R59, R78, R79. Read: "Editing" and "Still to design" in [../docs/design.md](../docs/design.md), and D23, D39 to D47 in [../docs/decisions.md](../docs/decisions.md).

Comes after 08, because the import settles the list of categories and brings real places to try this on, and before 09 and 11, which use the same lookup. Probably two sessions: finding and locating first, then order and categories.

## The search service

- [ ] Photon (`photon.komoot.io`: OpenStreetMap data, free, no key), asked straight from the device, so that it works without the server (R77). Tried on 2026-12-24: it answers web apps, gives coordinates, country code and type (`osm_key`, `osm_value`), and has a reverse lookup. It goes behind one module, `web/src/lookup/`, and its address into `src/mirador/policy.txt` (D63). Tests play it and never ask the real one.
- [ ] Ask for names in English, as Anton searches; other languages have to be found as well.
- [ ] Look first at how the search of Obsidian's Map View plugin behaves ("New geolocation note"). Anton knows it and wants something like it. It asks OpenStreetMap's Nominatim, whose public server forbids searching while typing; Photon has the same data and is made for that.

Google as a source belongs to session 11.

## Adding a place

`web/src/ui/add.tsx` is only a stopgap: a name and an area. It is to be replaced. The + beside the path opens it, with the open area chosen.

- [ ] One search field. First my own places that match ("already there"), then results from the internet, then "Add “…” as it is", which always works, also offline. No inbox (D23).
- [ ] A tapped result becomes one card with name, area and category, all changeable. Add saves it and opens its page in editing mode, as the stopgap does now.
- [ ] The search on Places offers "Add “…”" below its results, so that nothing is typed twice.
- [ ] Use my current position as the location (`myPosition` in `web/src/ui/fields/place.tsx`), then the reverse lookup for name and area. Offline, only the coordinates.

## The location of a place, new or existing

Anton's wish: numbers help nobody. They stay possible, as the last resort, and are never the first thing the field offers. The same field serves every location of a place that has several.

- [ ] **Search by name**, the usual way. The field starts with the place's own name and area, and shows the results on the map beside it.
- [ ] **Pick it on the map:** a right click with the mouse, a long press on the tablet and the phone, or a pin to drop and then drag. On the phone the map has to come back while picking, because it makes room for fields.
- [ ] Paste a link from Google Maps (works now, except for short links), my position (works now), or type numbers (works now).
- [ ] A button that says what it does, where it is needed: a place without a location says so on the map, and "Set the location" belongs there.
- [ ] **Add a place from the map** (moved from 09): a long press or right click on an empty spot offers "Add a place here", with the reverse lookup for name and area. Uses the same picking as above.

## Working out area and category

- [ ] Rules on the device, in a new `web/src/core/guess.ts`. Category: from OpenStreetMap's type. Area: the open one if the result is in the same country, inside it the one where my nearest places are; otherwise an area with the city's or region's name; otherwise the country. If the country isn't in the collection, the card offers to add it.
- [ ] A small model only when the rules can't tell: `POST /api/suggest`, in a new `src/mirador/suggest.py`, through `httpx`. The card never waits for it, and it never replaces a choice Anton made. After 4 s, or on any error, the rules' answer stays. Only existing areas and categories are accepted as an answer. At most 100 calls a day.
- [ ] Settings: `MIRADOR_GEMINI_KEY_FILE` (the key that Watchlist uses, agreed with Anton) and `MIRADOR_GEMINI_MODELS`, a list tried in order, because the free quota of one model can be used up. Deploy copies the key as it does the backup token; it is never printed, logged or committed. Ask the service which models the key offers. Start with `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`; Anton remembers a 3.8, which goes first if it exists.
- [ ] What it sees: the name of the new place, and the names of areas and categories. Never notes, ratings or visits.
- [ ] `.mirador-deploy.example`, `deploy/compose.yaml` and `deploy/README.md` know the new settings.

## Links

- [ ] Add from a pasted link, which is kept as a reference; the name is asked for. A full Google Maps link also gives name and coordinates (`web/src/core/spot.ts` reads them).
- [ ] Android: Mirador in the share menu (`share_target` in `web/vite.config.ts`, and the path in `api.py`). iPhone and iPad don't offer this to web apps, so there it is copy, then paste.
- Reading the page behind a link, short Google Maps links included, belongs to session 11.

## The order of a list

- [ ] While an area is being edited, its places can be dragged into another order, within a group and in an ungrouped list, by touch as well. Its areas too. Arrows are the way on a keyboard. Take a maintained library for dragging. `moveOps` in `web/src/sync/edits.ts` writes the positions, as it does for links.
- [ ] A place shown in several areas has only one position. Decide whether that is enough before building it.
- Trips need the same for their items (13).

## Categories

- [ ] A page for them, opened from Settings: add, rename, move to another group, reorder, choose an icon, merge into another. Merging moves places and links along and is undone in one step. Icons are found by the category's name now, so a renamed one has to keep its icon in `icon`. The four built-in ones can only be renamed.

## Anton tries

- Add five places, one of them outside with the phone. Give a location to a place that has none, by name and on the map. Share a link from Android.
