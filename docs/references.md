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

### Where the online map can come from

Looked at on 2026-12-24, for R76. For a town that is empty in the mockup, OpenFreeMap and OpenStreetMap returned detailed tiles at zoom 10 and 14, and allow requests from any web app (CORS). Protomaps refused without a key, so its tiles are not tried yet.

| | [OpenFreeMap](https://openfreemap.org) | [Protomaps, hosted](https://protomaps.com/api) | [OpenStreetMap's own](https://operations.osmfoundation.org/policies/vector/) |
|---|---|---|---|
| Key | none, no registration | free for non-commercial use, after signing up; limited to named sites | none |
| Limits | none on views or requests; no guarantee of availability | a soft limit of [1 million tiles a month](https://protomaps.com/about); a map that goes over it isn't shut down | no guarantee |
| Keeping tiles offline | allowed: up to 3,000 tiles and 50 MB per download, at most 4 requests at once, each download started by the user | not stated | forbidden |
| Data format (schema) | OpenMapTiles, up to zoom 14 | Protomaps, as in our offline map test, up to zoom 15 | Shortbread |
| Whole world as a file | yes, weekly, also as PMTiles | yes, daily | not looked at |

- **OpenStreetMap's own service is out**, because of the offline rule.
- **The limit is far away.** Estimate: at most about 16 tiles fill the 13-inch iPad, and about 200 are needed to fly from the globe to a street. A million is 5,000 such flights a month with nothing kept.
- **One schema for online and stored maps** means one map style. Both candidates allow it, since each offers its world file. The present style is made for Protomaps' schema; OpenFreeMap's needs another.
- **Protomaps' world file is for downloading and cutting.** [Reading it directly from an app is discouraged](https://docs.protomaps.com/basemaps/downloads).
- Obsidian's Maps plugin uses OpenFreeMap [by default](https://github.com/obsidianmd/obsidian-maps).
- **Holes between areas of different detail:** MapLibre has an experimental option for vector sources, `sparse`, that fills a missing tile from the nearest coarser one instead of leaving it empty. Used since session 21.
- Heights: [Mapterhorn](https://mapterhorn.com) also serves single tiles that a web app may request.

**Learned while building it** (session 09, 2026-12-25):
- **Protomaps' hosted tiles** are at `api.protomaps.com/tiles/v4/{z}/{x}/{y}.mvt?key=…`, up to zoom 15; `v4.json?key=…` describes them and serves as a cheap check that the service answers. The key also answered from `localhost`, which helps development.
- **Mapterhorn's tiles** (`tiles.mapterhorn.com/{z}/{x}/{y}.webp`, terrarium, 512 px) answer any web app and are cached for a week. They go to zoom 14 at least; the app asks up to 12, as the offline map test did. Over the sea there are none (404), so the height source is `sparse`.
- **OpenFreeMap's `liberty`** includes Natural Earth's shaded relief up to zoom 6, which is part of why it looks good from afar. Its schema doesn't tell pavements from other footways, so in a city the walking paths are denser than with Protomaps.
- **`maplibre-contour` builds its worker from a `blob:` address**, which a strict content policy has to allow (`worker-src 'self' blob:`). Since session 21 its `LocalDemManager` runs in a worker of our own, and the policy no longer needs it.
- **In MapLibre 6.23 a wheel zoom starts without its original event**; only the end of the move has it. To know that a person moved the map, look at both.
- **Playwright can't intercept requests in WebKit from a page that a service worker controls**: they reach the real services. Tests that play the map services block the service worker.

### How much a route climbs

Measured on 2026-12-27 with 23 GPX files from different people, for D104. "Terrain" is Mapterhorn's zoom 12, a look every 20 m, averaged over 100 m to each side, counting ups of more than 5 m.

| Route | Climb by the files | By the terrain |
|---|---|---|
| A long British trail, three files of the same way | 2,403 / 2,893 / 3,947 m | 2,948 / 2,871 / 2,925 m |
| An alpine trail in five days, recorded by a good device | 9,375 m | 9,482 m |
| Two days of cycling over low hills | 1,019 m | 1,069 m |
| A loop of 300 km on mountain roads | 6,417 m | 7,021 m |
| A walk and a coastal ride without heights | none | 121 m and 952 m |

- **Files of the same trail differ by more than half, the terrain by 3%.** Where a device measured height well, both agree to about 1%.
- **Without averaging**, a road on a steep slope climbs too much, because a line that is a few metres off lies higher or lower.
- **In a city it is of no use:** walls, steps and bridges aren't in it.
- All 23 files together need 116 tiles, and each took 2 seconds at most.

### Finding places by name

Looked at on 2026-12-25, for session 19.

- **[Photon](https://photon.komoot.io)** (OpenStreetMap's data, by komoot): `/api/?q=…&lang=en&limit=…`, with `lat`, `lon` and `zoom` to prefer what is near, and `/reverse?lat=…&lon=…&radius=…` (km). Answers are GeoJSON, with `osm_key` and `osm_value` as the type. Languages: English, German, French and the local one; anything else is an error (400). Searches in Cyrillic and Japanese work.
- **It refuses (503) when requests come too fast:** the eighth of a quick series, tried by hand. A second later it answered again.
- **Preferring what is near doesn't hide what is famous:** "Louvre", asked from Norway, still found the one in Paris first.
- **The type can mislead.** Neuschwanstein Castle is `tourism=attraction`, and Hohensalzburg Fortress `landuse=residential`. The name then says more. Signposts, ticket machines and car parks carry the names of what they belong to, and are left out.
- **MapLibre turns a long press into `contextmenu`** itself, on iPhones too. Lifting the finger then still clicks whatever has appeared under it, unless `touchend` is prevented.

### Dragging, and Android's share menu

From session 23.

- **dnd-kit's keyboard sensor needs Space to pick up and drop.** With it left out, its texts for screen readers would be wrong too, so `Accessibility` is left out with it, and the grip is a plain button.
- **Chrome reads `share_target` when it installs the app**, and looks for a new manifest only now and then. After an update the app may have to be installed again before it is in the share menu. Not tried on a device yet.

### Keeping maps on the device

From session 21, 2026-12-25.

- **Sizes** of OpenFreeMap's data from zoom 7: central London 18 MB, Greater London 102, Chamonix 6, Savoy 193, south-east England 376, Switzerland 674, the UK 2,000. Heights, zoom 5 to 12: Greater London about 11, Savoy 92, the UK 859. The world to zoom 4, 5 and 6: 29, 56 and 112 MB; its relief to zoom 3: 9 MB. `pmtiles extract --dry-run` tells the size in 1 to 3 seconds.
- **How often the maps change:** OpenFreeMap about weekly. Protomaps' hosted map irregularly, less than weekly; its files daily. Mapterhorn's world file was from 11 September 2026.
- **Whether seen tiles may be kept:** checked, and neither service says so or forbids it. [OpenFreeMap's terms](https://openfreemap.org/tos/) (19 December 2026) allow downloads for offline use that a user starts, up to 3,000 tiles and 50 MB, and forbid collecting tiles automatically. They don't mention keeping what was looked at, the world files, or reading parts of them. Its tiles come with permission to cache them for ten years, Mapterhorn's for a week.
- **The newest world file of OpenFreeMap** is found in `https://btrfs.openfreemap.com/files.txt`; only a build with a `done` file is complete.
- **`pmtiles extract` ends without an error for a box that holds nothing**, and makes the file at its full size at the start, so neither tells how far it is.
- **`sparse` in MapLibre 6.23 works:** a tile that answers "not there" (404) is drawn from the nearest coarser one. `refreshTiles` asks again only for tiles in view, and passes over those for which it is still looking for something coarser, so it may have to be called again.
- **A temporary profile of WebKit stores no files** (OPFS fails there, as in a private window). Tests that download maps need a profile on disk.

### Borders

From session 18, 2026-12-25.

- **Natural Earth 1:10m** (`ne_10m_admin_0_countries`, v5.1.2) is in the public domain. Its default gives an area to whoever controls it; 31 other versions follow the view of one country each. `ne_10m_admin_0_disputed_areas` lists 99 disputed areas, among them whole countries (Israel, Belize) and leases.
- **It is drawn for a world map:** Luxembourg's border is up to 2 km off, and Malta has 55 points. So the border fades close up, and the smallest countries have a glow and no line.
- **Réunion, Martinique, Guadeloupe, Guiana, Mayotte and Svalbard** are parts of France and Norway there, without a shape of their own. They have only a frame.
- **Towns and regions** are OpenStreetMap's (ODbL, credited on the map), through Nominatim's `lookup` with `polygon_geojson`. The first result for a town is often a district.
- **Limits:** Nominatim allows one request a second. Wikipedia refused searches after a few dozen (429); asking for 50 titles in one request is fine.
- **Used to make and read the file:** `mapshaper` (MPL-2.0, only while building it) and `topojson-client` (ISC, in the app).
- **MapLibre doesn't fade a paint value that depends on the feature.** One that depends only on the zoom does fade, so the highlight's strength is set per layer.

### Where a place's details come from

Measured on 2026-12-25 on 20 famous landmarks, for D88 to D90. How well the small model reads is in [experiments/lookup](../experiments/lookup/README.md).

- **OpenStreetMap with Wikidata:** a website for 19, opening times for 9, a price for none. For cafes and small places it knows less.
- **Official sites:** 17 of 19 could be read, 2 refused (403). Hardly any has times or prices as structured data. The National Trust's site lets no program read it. A small place's site is sometimes a page on Facebook or Instagram.
- **Google, Text Search (Enterprise):** times and website in one call. 1,000 calls a month are free, then $35 per 1,000; the month starts on the 1st at midnight Pacific time. There is no field for ticket prices or the usual length of a visit.

### What a pasted link gives

Tried on 2026-12-26 with 17 real links, asked for as the server does it, without an account.

| Site | What a program gets |
|---|---|
| Instagram, a reel or a profile | The whole caption, in `og:title` and `description`. The page itself is empty |
| Facebook, a reel | The whole caption in `og:title` only; `description` is cut short |
| YouTube | `description` is cut short; the whole one stands in the page's data as `shortDescription`. The title also comes from `youtube.com/oembed`, without a key |
| Articles | Most are ordinary pages |
| Reddit, Atlas Obscura | Nothing: an empty page, or a refusal (403) |
| TikTok | Not tried with the reader. Its oEmbed gave no title |

The small model's names all stood on their pages. Lists came back whole, also from articles in Russian. What it does less well: an article about one restaurant also gave its three sister restaurants, and a list of rivers to swim in gave the rivers rather than the villages in the headings. Photon finds little under a Russian name, and then often something far away (a bar in Arkhangelsk for Winchester), so names are also looked for in English (D94). A reel whose caption doesn't name the place gives nothing, because nobody listens to or looks at the video.

## Finding pictures

- **Wikimedia limits questions by who asks** ([rate limits](https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits), new in 2026): 10 a minute from an unknown program, 200 from one whose `User-Agent` says how to reach its owner (email, web page or wiki user). One place takes about three. Its search also says "too busy" now and then, inside an ordinary answer, and works a moment later.
- **Web searches for pictures** go through [`ddgs`](https://github.com/deedy5/ddgs) (MIT). DuckDuckGo turned away every try on 2026-12-25 with a test for robots; its Bing engine answered.
- **[Pillow](https://python-pillow.org) (MIT-CMU)** reads AVIF and writes WebP by itself. Of 12 photos of landmarks, one took on average 16 KB at 320 pixels, 59 at 640, 91 at 800 and 227 at 1280 (WebP, quality 80).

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
- `fetch_place_images.py` collects picture candidates (Wikipedia, Wikimedia Commons, web image search) and shows a page to pick from. Its sources are built into the app now (session 10).
- `geocode_places.py` compares coordinates from three sources, and accepts them only when they agree within 300 m.
