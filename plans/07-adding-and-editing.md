# Session 07: adding and editing

## Goal

Everything can be added and changed in the app, quickly, also offline and with one hand on the phone.

Covers: R4, R5, R11 to R13, R20, R22, R23, R37, R44, R45, R48, R59. Read: "Editing" and "Still to design" in [../docs/design.md](../docs/design.md), and D39 to D42 in [../docs/decisions.md](../docs/decisions.md).

Done in two stages, with Anton's check between them, because these screens had no mockup (D25).

## Stage A: editing in place

- [x] One Edit button that makes every field editable in place, links and categories included, move a place between areas, and show it in other areas as well. Areas are edited the same way.
- [x] The other way, for comparing: tap any part. A switch in Settings.
- [x] Notes with simple formatting, and longer plans, in place or large.
- [x] Rating with five stars. Visited: one tap makes a visit without a date, and date and note can be added to it at once. Reject with an optional reason, and restore.
- [x] Undo after every change.
- [x] Open a web search for a place or an area (since 06).
- [x] Back stays within its tab, so that it can't lead into Trips and end there.

### Anton checks on the devices

- [ ] Both ways of editing, on the iPad and on the phone: Settings → Editing. Which one stays?
- [ ] A long note in place, and large. Is the large one needed?
- [ ] Typing on the Boox.
- [ ] An edit in airplane mode, then online again. Browsing in airplane mode as well: everything but the map under the pins is there (left over from 06).
- [ ] Then remove the way that wasn't chosen: the preference `editing` in `web/src/core/prefs.ts`, its switch in `web/src/ui/settings.tsx`, and the case `tap` in `web/src/ui/fields/part.tsx`.

## Stage B: adding and categories

### Adding a place

`web/src/ui/add.tsx` is only a stopgap: a name and an area. It is to be replaced.

- [ ] One search field. First my own places that match ("already there"), then results from the internet, then "Add “…” as it is", which always works, also offline. No inbox (D23).
- [ ] A tapped result becomes one card with name, area and category, all changeable. Add saves it and opens its page in editing mode, as the stopgap does now.
- [ ] The search on Places offers "Add “…”" below its results, so that nothing is typed twice.
- [ ] The search service is Photon (`photon.komoot.io`: OpenStreetMap data, free, no key), asked straight from the device, so that it works without the server (R77). Tried on 2026-12-24: it answers web apps, gives coordinates, country code and type (`osm_key`, `osm_value`), and has a reverse lookup. It goes behind one module, `web/src/lookup/`, and its address into `CSP` in `src/mirador/api.py`. Tests play it and never ask the real one.
- [ ] Use my current position as the location (`myPosition` in `web/src/ui/fields/place.tsx`), then the reverse lookup for name and area. Offline, only the coordinates.

### Working out area and category

- [ ] Rules on the device, in a new `web/src/core/guess.ts`. Category: from OpenStreetMap's type. Area: the open one if the result is in the same country, inside it the one where my nearest places are; otherwise an area with the city's or region's name; otherwise the country. If the country isn't in the collection, the card offers to add it.
- [ ] A small model only when the rules can't tell: `POST /api/suggest`, in a new `src/mirador/suggest.py`, through `httpx`. The card never waits for it, and it never replaces a choice Anton made. After 4 s, or on any error, the rules' answer stays. Only existing areas and categories are accepted as an answer. At most 100 calls a day.
- [ ] Settings: `MIRADOR_GEMINI_KEY_FILE` (the key that Watchlist uses, agreed with Anton) and `MIRADOR_GEMINI_MODELS`, a list tried in order, because the free quota of one model can be used up. Deploy copies the key as it does the backup token; it is never printed, logged or committed. Ask the service which models the key offers. Start with `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`; Anton remembers a 3.8, which goes first if it exists.
- [ ] What it sees: the name of the new place, and the names of areas and categories. Never notes, ratings or visits.
- [ ] `.mirador-deploy.example`, `deploy/compose.yaml` and `deploy/README.md` know the new settings.

### Links

- [ ] Add from a pasted link, which is kept as a reference; the name is asked for. A full Google Maps link also gives name and coordinates (`web/src/core/spot.ts` reads the coordinates).
- [ ] Android: Mirador in the share menu (`share_target` in `web/vite.config.ts`, and the path in `api.py`). iPhone and iPad don't offer this to web apps, so there it is copy, then paste.
- Reading the page behind a link, short Google Maps links included, belongs to session 11.

### Categories

- [ ] A page for them, opened from Settings: add, rename, move to another group, reorder, choose an icon, merge into another. Merging moves places and links along and is undone in one step. Icons are found by the category's name now, so a renamed one has to keep its icon in `icon`. The four built-in ones can only be renamed.

### Anton checks

- [ ] Add five places, one of them outside with the phone. Share a link from Android.
