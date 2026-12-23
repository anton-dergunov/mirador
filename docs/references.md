# Mirador: other apps, map facts, and what to reuse

## Existing apps

[TREK](https://github.com/liketrek/TREK), [AdventureLog](https://github.com/seanmorley15/AdventureLog) and [TRIP](https://github.com/itskovacs/trip) were tried on 2026-12-23. What was seen, with pictures, is in [competitive-analysis.md](competitive-analysis.md). It is a light reference for the curious: never a specification, and never a reason to re-implement what those apps do.

- [Wanderlog](https://wanderlog.com): used by Anton for years. Worth borrowing: choosing an area, seeing its interesting places on a map with a short text on each, picking the ones to keep, and seeing how close they are. It was sometimes better than web search at finding less obvious places, though not always. Its planning by day never worked for Anton.

Look at the licences before copying any code: AGPL and GPL code would bind Mirador to the same licence. Ideas are free to borrow.

## Map facts

Checked on 2026-12-23.

- **Downloadable areas.** Protomaps publishes the world map as one file in the PMTiles format, about 120 GB with zoom levels 0 to 15. The [`pmtiles extract`](https://docs.protomaps.com/pmtiles/cli) command cuts out an area by box or by outline. Each extra zoom level [roughly doubles the size](https://docs.protomaps.com/basemaps/downloads). The data needs an OpenStreetMap credit on the map.
- **Reading such a file offline.** The [PMTiles JavaScript library](https://github.com/protomaps/PMTiles/blob/main/js/src/index.ts) has a `FileSource` that reads a `File`, and a `Source` interface for writing our own.
- **OpenStreetMap's tile server** [forbids downloads for offline use](https://operations.osmfoundation.org/policies/tiles/), so it can't be the source.
- **Storage on iPhone and iPad.** By [WebKit's policy of 2023](https://webkit.org/blog/14403/updates-to-storage-policy/), a home-screen app may use up to 60% of the disk. The app can ask for persistent storage; WebKit decides by its own rules. To be tested, as the page is old.
- **Google Maps links** [need no key](https://developers.google.com/maps/documentation/urls/get-started): `https://www.google.com/maps/search/?api=1&query=LAT%2CLNG`, and `https://www.google.com/maps/dir/?api=1&destination=LAT%2CLNG&travelmode=walking`.
- **Google Places API** [restricts storing its content](https://developers.google.com/maps/documentation/places/web-service/policies), apart from place IDs. See D7 in [decisions.md](decisions.md) for how Mirador treats this.

## What to reuse from Anton's other projects

Paths are from `~/projects`.

| For | Look at |
|---|---|
| Offline copy and sync | `tools/calorie-logger/docs/sync.md`, `tools/calorie-logger/web/src/sync.ts`, `tools/calorie-logger/web/src/localDatabase.ts` |
| Asking on a conflict | `products/rumbo/app/merge.js`, `products/rumbo/app/sync-ui.js` |
| Foldable lists | `products/rumbo/app/outline.js` |
| Server layout, snapshots, Git backup | `products/acervo-llm-dictionary/docs/architecture/durability.md`, `products/acervo-llm-dictionary/src/acervo/services/snapshots.py`, `products/acervo-llm-dictionary/src/acervo/services/backup.py` |
| Agent plan files with dry run and undo | `tools/watchlist/server/plan.py`, `tools/watchlist/docs/agent-catalogue.md` |
| Calling Gemini within a budget | `tools/watchlist/server/llm.py` |
| Deployment | `tools/watchlist/deploy/` |

In the Obsidian vault, `90 Meta/Scripts/`:
- `fetch_place_images.py` collects picture candidates (Wikipedia, Wikimedia Commons, web image search) and shows a page to pick from.
- `geocode_places.py` compares coordinates from three sources, and accepts them only when they agree within 300 m.
