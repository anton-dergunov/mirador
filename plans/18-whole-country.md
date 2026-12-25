# Session 18: the whole country, borders, and missing locations

Plan approved by Anton on 2026-12-25. The steps to tick are under "Order".

## Context

Opening a country only frames the places saved there. Where nothing in an area has coordinates, the map doesn't move at all. That is common: 221 of the UK's 325 places have none, and Oxford (21 places), York, Winchester, Chester, Colchester and North Cornwall have no located place. After this session every area shows something sensible, countries and towns are highlighted, and the missing locations are filled in.

**Decided by Anton**
- With places: show them, with a good margin. Without: show the country, main part only.
- My own groups keep framing their places.
- The highlight's look is mine to choose.
- Backfill both areas and places.
- Disputed regions belong to nobody.
- The first page tints my countries, with a switch.

## 1. What the map shows: one rule

For an open area, the first of these that exists:
1. its located places, with a margin of 15% on each side (at least 40 px)
2. its own border
3. its own location
4. the same for the area above it, up to the country

The highlight is that of the nearest area with a border: Oxford shows Oxford, "Around London" shows the UK. So there is no switch and no second tap (D22).

**Main part of a country:** the largest piece, any piece at least 30% as large, and whatever is within 200 km of those, step by step. Tried on 20 countries, it gives France with Corsica, the USA without Alaska and Hawaii, Spain without the Canaries, the UK with Shetland, both halves of Malaysia, and Russia and Fiji across the date line. Exceptions go in the list described in part 3. The rest of the country is still highlighted, just not framed.

## 2. The highlight: a spotlight

- **Light and dark:** the open country keeps its full colours, and the rest of the world lies under a thin veil. A crisp line follows the border and coast, with a soft glow. It fades in as the map flies there. The veil goes below the map's names and my pins.
- **High contrast (Boox):** only a solid black line. No veil, glow or animation.
- Country borders fade out between zoom 8 and 10, where they would no longer match the detailed map. Town borders stay longer.
- It is off while a location is being searched for or a box is chosen, because the veil would hide what matters then.
- **First page:** my countries get a soft tint under the discs. Settings, Map: "My countries on the globe: Tinted / Off", per device, on by default.

I'll judge it on real screenshots in all three themes and tune it before calling it done.

## 3. Country borders

- **Source:** Natural Earth 1:10m, public domain. A script, `web/scripts/borders.mjs`, simplifies it with `mapshaper` and works out each country's frame once. The result is one committed TopoJSON file, read with `topojson-client` (ISC).
- **Offline:** the app stores the file with the rest. `vite.config.ts` needs its type added, and a higher limit if it is over 2 MB. Its size is still to be measured.
- **Tiny countries** are coarse (Singapore has 40 points, Monaco 12). Where that shows, they get only the glow and no line.

**Disputed regions, please check this rule.** Natural Earth lists 99 disputed areas. Those are cut out of every country, so they are never highlighted or tinted, and no line is drawn where a country meets one. That covers Crimea, Donetsk and Luhansk, Kosovo, Taiwan, Western Sahara, Northern Cyprus, the West Bank and Gaza, Golan, Kashmir, Abkhazia and others.
- **Left as normal countries:** Israel and Belize, which are on the list as a whole, and entries that are no dispute about ownership (Korea's demilitarized zone, Baikonur's lease).
- **Side effects:** older claims count too, so Malaysia is drawn without Sabah, Guyana without its western two thirds, and India without Arunachal Pradesh.
- **Opening Taiwan or Kosovo** still frames it, without a highlight.
- The map service draws its own border lines underneath. Those stay as they are.

**Where this rule lives: in data, not in the app's code, and not from an API.**
- The 99 areas come from Natural Earth's own file, at a version fixed in the script. Nobody types them in.
- Our exceptions are a short, commented list, `web/scripts/borders.json`: which entries to ignore (Israel, Belize, the demilitarized zone, Baikonur), and any corrections to a country's main part. Sabah or Guyana would come back with one line there.
- The script turns both into the border file that ships with the app. The app only draws that file and knows nothing about disputes.
- **To change something:** edit the list or raise the version, run the script, look at the sheet of countries, deploy. Devices get it with the next app update.
- An API would have to be reachable, and the map has to work without internet and without the server. Borders change rarely, so a new file now and then is enough.

## 4. Borders of towns and regions

- **New optional field `border` on a place:** its rings (at most about 400 points, a few KB) and its source. It syncs like any field, so it works offline. When two devices differ, the later one wins and no question is asked.
- **Source:** OpenStreetMap through Nominatim (ODbL, already credited on the map).
- `scripts/vault/borders.py` lists the choices for every area without a border. I pick each by hand, because the obvious one can be wrong: Winchester's and Colchester's are districts much larger than the town, and Chester has only a point. Where nothing fits, the area gets a location and no border.
- Oxford, York, London, Cornwall and Yorkshire have good ones. West, South & Central and North Cornwall have none and frame their places.

## 5. Missing locations

- Extend `scripts/vault/locate.py` to look up places without coordinates in Nominatim, Photon and Wikipedia, using the name with its area, label or address. As before, only these words are sent. The three run side by side, about one request a second each, and the run can be resumed.
- **Filled in:** two sources agree within 300 m, and the spot fits the area. A place with several labels (Mildreds, The Gate) gets one spot per label. Rivers, moors and walks are marked approximate.
- **Left for Anton:** everything else, with its candidates, in `private/import/uk/locations-review.md`. Entries that are no single spot ("Secret bars and cafes in London") stay without a location.

**Changes to the live collection:** one for the places and one for the areas, each dry-run first and undone with one command. Ratings, visits, notes and existing coordinates aren't touched. The borders need the new server version, so I'll ask before deploying.

## Files

| File | Change |
|---|---|
| `web/scripts/borders.mjs`, `borders.json` (new), `web/src/map/borders/` (new) | building the border file, and our exceptions; the file, and loading it when the map needs it |
| `web/src/core/land.ts` (new) | the rule of part 1 as plain functions, on top of `Library.path`, `below` and `at` |
| `web/src/map/MapView.tsx` | highlight layers in `over()`; the frame and margin in `show()`, which now gives up without places |
| `web/src/ui/shell.tsx`, `ui/settings.tsx`, `core/prefs.ts` | pass the open area to the map; the switch |
| `src/mirador/models.py`, `merge.py`, `cli.py`, `web/src/model.gen.ts` | the `border` field, regenerated types, and `show` without the numbers |
| `scripts/vault/locate.py`, `borders.py` (new) | the backfill |

**Not in this session:** a town added in the app gets its location as now, but no border until the script runs again.

## Order

- [x] Border file and main-part rule, checked on a sheet of all countries
- [x] Frame rule and margin
- [x] Highlight, globe tint and switch, tuned on screenshots
- [x] `border` field on the server and in the app
- [x] Look up the places, dry-run, apply, write the review list
- [ ] Pick the area borders ✅; deploy after Anton's yes; then `bin/mirador apply private/import/uk/borders-change.json -m "Borders and locations of towns and regions, from OpenStreetMap"`
- [ ] Docs: decisions from D77, design, data model, architecture, references (licences), agent guide, requirements. Then close brief 18 (once the borders are applied) and mark it done in `plans/README.md` (docs done, closing the brief is left)
- [ ] A commit message, and what to try on the devices

## Verification

- **Unit tests:** main part and frame for about 15 countries, including the date line; every step of the frame rule; no disputed area inside any country; every country code of the app has a frame, or is listed as missing.
- **Server tests:** `border` is checked, merged and synced; the generated types are current.
- **Browser tests**, in `browse.mjs` and `maps.mjs`, Chromium and WebKit: a country without places shows its whole main part; one with places keeps them all in view with the margin; an empty area shows what is above it; the switch works; the border is there offline.
- **By eye:** `npm run look` in light, dark and high contrast on all four screen sizes, plus the real UK, Oxford and "Around London".
- **Running them:** `uv run pytest` and `npm test` side by side, then the full `npm run e2e`, which already runs two parts at a time because more of them time out.
- **After the backfill:** count the places and areas still without a location, and check that every new spot lies in the UK and near its area.
