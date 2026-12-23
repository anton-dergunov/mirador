# Mirador: other apps, map facts, and what to reuse

## Existing apps

[TREK](https://github.com/liketrek/TREK), [AdventureLog](https://github.com/seanmorley15/AdventureLog) and [TRIP](https://github.com/itskovacs/trip) were tried on 2026-12-23. What was seen, with pictures, is in [competitive-analysis.md](competitive-analysis.md). It is a light reference for the curious: never a specification, and never a reason to re-implement what those apps do.

- [Wanderlog](https://wanderlog.com): used by Anton for years. Worth borrowing: choosing an area, seeing its interesting places on a map with a short text on each, picking the ones to keep, and seeing how close they are. It was sometimes better than web search at finding less obvious places, though not always. Its planning by day never worked for Anton.

Look at the licences before copying any code: AGPL and GPL code would bind Mirador to the same licence. Ideas are free to borrow.

## Map facts

Checked on 2026-12-23.

- **Downloadable areas.** Protomaps publishes the world map as one file in the PMTiles format, about 140 GB with zoom levels 0 to 15. The [`pmtiles extract`](https://docs.protomaps.com/pmtiles/cli) command cuts out an area by box or by outline. Each extra zoom level [roughly doubles the size](https://docs.protomaps.com/basemaps/downloads). The data needs an OpenStreetMap credit on the map.
- **Reading such a file offline.** The [PMTiles JavaScript library](https://github.com/protomaps/PMTiles/blob/main/js/src/index.ts) has a `FileSource` that reads a `File`, and a `Source` interface for writing our own.
- **OpenStreetMap's tile server** [forbids downloads for offline use](https://operations.osmfoundation.org/policies/tiles/), so it can't be the source.
- **Storage on iPhone and iPad.** By [WebKit's policy of 2023](https://webkit.org/blog/14403/updates-to-storage-policy/), a home-screen app may use up to 60% of the disk. The app can ask for persistent storage; WebKit decides by its own rules. To be tested, as the page is old.
- **Google Maps links** [need no key](https://developers.google.com/maps/documentation/urls/get-started): `https://www.google.com/maps/search/?api=1&query=LAT%2CLNG`, and `https://www.google.com/maps/dir/?api=1&destination=LAT%2CLNG&travelmode=walking`.
- **Google Places API** [restricts storing its content](https://developers.google.com/maps/documentation/places/web-service/policies), apart from place IDs. See D7 in [decisions.md](decisions.md) for how Mirador treats this.

### Learned from the offline map test

From [the test app](../experiments/offline-map/README.md), on 2026-12-23: in Chrome and WebKit on the Mac, and on Anton's devices ([the raw reports](../experiments/offline-map/results/2026-12-23-devices.md)).

**It works.** Without network, the closed app opens again with its map, names, icons, hills, places and a route, also after a restart of the device. All files were intact and no map error was logged.

| | iPad (13 inch, M4) | iPhone (old) | Boox Tab X C (Android, e-ink) |
|---|---|---|---|
| Storage the browser allows | 41 GB | 41 GB | 10.8 GB (Chrome on the Mac says the same) |
| Persistent storage | granted | granted | granted |
| First picture: usual, and after a restart | 0.3 s, 2.1 s | 0.9 s, 4.2 s | 1.4 s, 1.6 s |
| Reading a tile, typically | 4 to 10 ms | 6 to 14 ms | 25 to 27 ms |
| Frames a second in the test flight | 58 to 60 | 55 to 60, but 24 when zooming from the globe to a street for the first time | not measured |
| Position | 1.2 and 2.1 s, exact to about 20 m | 0.8 and 1.2 s, exact to 9 to 14 m; quick and precise with Wi-Fi and mobile data off; "unavailable" in airplane mode | none in 30 s, in airplane mode |

- **The iPhone's stutter is loading, not drawing the globe:** the same zoom flown again ran at 58 frames a second, and its longest pause fell from 943 to 56 ms. A likely cause, not checked: height lines are computed on the main thread.
- **Location works without internet, but not in airplane mode so far.** With only Wi-Fi and mobile data off, Anton got a quick and precise position on the iPhone (tried by hand, not in the reports). In airplane mode the iPhone said "unavailable" at once, and the Boox found nothing in 30 s; it isn't known whether the Boox has GPS. So for a walk without internet, switch off mobile data and Wi-Fi rather than using airplane mode.
- **Not tried:** recording a real walk on any device, the iPhone in Safari against the installed app, the battery, and whether the files survive several days.

**Sizes** of cut-outs by highest zoom level, in MB. The areas were cut; the countries were only calculated with `pmtiles extract --dry-run`.

| Area | 13 | 14 | 15 |
|---|---|---|---|
| Central London (12 x 9 km) | 4.5 | 8.7 | 20 |
| Box Hill (11 x 10 km) | 2.8 | 3.7 | 5.4 |
| Chamonix valley (23 x 27 km) | 4.5 | 6.0 | 8.7 |
| Greater London | 27 | 58 | 137 |
| Savoy and western Alps | 56 | 102 | 202 |
| South East England | 142 | 289 | 610 |
| Switzerland | 155 | 292 | 586 |
| Netherlands | 236 | 482 | 1,100 |
| United Kingdom | 637 | 1,300 | 2,500 |
| Japan | 556 | 1,100 | 2,500 |
| Norway | 909 | 1,600 | 2,800 |

- The world overview for zooming out is 15 MB up to zoom 5, 45 MB up to 6 and 191 MB up to 7. Height data up to zoom 12 is 2 MB for Box Hill and 8.6 MB for Chamonix. Fonts and icons are 11 MB.
- So a region is a comfortable download at full detail, and a whole large country is not.

**How to build it**
- **Files, not tiles.** Each area is one file in the browser's private file system (OPFS), read through a `Source` of the PMTiles library. Tiles took about 8 ms to read. Before version 26, Safari writes there only from a worker, so the download runs in one.
- **Downloads in pieces of 4 MB**, each checked against its own checksum before it counts. An interrupted download goes on after the last good piece, and the file's size alone tells whether it is complete.
- **Several areas on one map** are one source that looks up each tile in whichever area has it. A tile on a border is whole in both files, so areas join without a seam if they come from the same map build. All areas should go to the same zoom level: MapLibre enlarges tiles only beyond the highest level of the whole source.
- **Outside the areas** the detailed source returns empty tiles, and the world overview below it shows through.
- **The globe is part of MapLibre** and uses the same files. No second library is needed. TREK's Atlas globe is its own code (AGPL), and its trip map shows a globe only with Mapbox, which it doesn't store offline.
- **Hills:** shading comes from [Mapterhorn](https://mapterhorn.com)'s height files, and `maplibre-contour` draws height lines from the same files on the device, so lines need no extra download. Its worker has to be off, and its way of getting tiles replaced, to read stored files.
- **The stock map style isn't made for walking:** it draws footpaths in near-white. They need their own colour, while pavements along streets have to stay pale, or they bury a city.
- **Fonts** come as 256 small files each, most of them empty. Packed into one file per font they install faster. Using the device's own fonts instead works too, and would save the 11 MB; the shipped ones were kept (D11).
- **Pitfalls:** MapLibre 6 needs `setWorkerUrl` in a bundle. Let go of a map file before deleting it. Chrome's own count of used storage left most of the map files out, so add up the files instead.

**Location in an installed app on iPhone:** two developers [report](https://developer.apple.com/forums/thread/804381) that iOS 26 and 27 sometimes refuse it, or ask again, while Safari works, and that the permission status can say "denied" while positions arrive. None of our five attempts on the iPad and the iPhone was refused. Still, ask only after a tap, never retry by itself, and trust only a real position or a real error.

## What to reuse from Anton's other projects

Paths are from `~/projects`. What was taken from each, and what was left behind, is in [architecture.md](architecture.md#what-came-from-the-other-projects).

| For | Look at |
|---|---|
| Offline copy and sync | `tools/calorie-logger/docs/sync.md`, `tools/calorie-logger/web/src/sync.ts`, `tools/calorie-logger/web/src/localDatabase.ts` |
| Asking on a conflict | `products/rumbo/app/merge.js`, `products/rumbo/app/sync-ui.js` |
| Foldable lists | `products/rumbo/app/outline.js` |
| Server layout, snapshots, Git backup | `products/acervo-llm-dictionary/docs/architecture/durability.md`, `products/acervo-llm-dictionary/src/acervo/services/snapshots.py`, `products/acervo-llm-dictionary/src/acervo/services/backup.py` |
| One way in for every change, with dry run | `tools/watchlist/server/catalogue.py` |
| Agent plan files with dry run and undo | `tools/watchlist/server/plan.py`, `tools/watchlist/docs/agent-catalogue.md` |
| Calling Gemini within a budget | `tools/watchlist/server/llm.py` |
| Deployment | `tools/watchlist/deploy/` |

In the Obsidian vault, `90 Meta/Scripts/`:
- `fetch_place_images.py` collects picture candidates (Wikipedia, Wikimedia Commons, web image search) and shows a page to pick from.
- `geocode_places.py` compares coordinates from three sources, and accepts them only when they agree within 300 m.
