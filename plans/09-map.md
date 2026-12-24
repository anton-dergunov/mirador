# Session 09: map

## Goal

My places on my own map, online and offline.

Covers: R21, R28 to R30, R36, R39 to R41, R75 to R77. Read: "Learned from the offline map test" and "Where the online map can come from" in [../docs/references.md](../docs/references.md), and D6, D11, D24 and P2 in [../docs/decisions.md](../docs/decisions.md). The code in [../experiments/offline-map/](../experiments/offline-map/README.md) can be reused.

## Steps

- [x] All places on the map, grouped when crowded; visited, kind and rating visible at a glance (session 06, `web/src/map/MapView.tsx`).
- [x] The same filters as in the lists (06).
- [x] Tap a marker to open the place in the text beside the map (D22) (06).
- [ ] Decide with Anton whether the list should follow when the map is moved, for example with a button "Only what is on the map".
- [ ] Near me, and near a chosen place, with distances, as a list and on the map.
- [ ] Download areas, see their size, update and remove them.
- [ ] Choose the online map with Anton (below), before building on it. Since 06 the pins lie on OpenFreeMap's own styles, provisionally (D36): `web/src/map/base.ts` is to be replaced or extended, with paths for walking, hills and height lines as in the offline map test, and the service in `CSP` in `src/mirador/api.py`.
- [ ] The map from the internet where no area is downloaded, straight to the device, and a switch to use only stored maps (R76). In the mockup, the map was grey next to detailed parts, because it only had the files prepared on the laptop; that must not happen with internet.
- [ ] The order: device, server if it can be reached, internet, coarse overview. A server that doesn't answer must not delay the map. Never an error on the map.
- [ ] Without internet, no grey holes next to a detailed area: show the nearest coarser map (MapLibre's `sparse`, see the references).
- [ ] Keep what was seen online on the device, as far as the service's terms allow, with a limit on its size.
- [ ] A setting that locks the orientation, so that two fingers zoom without turning the map (R75).
- [ ] Zooming in for the first time without a stutter on slow phones. The old iPhone paused for up to 0.9 s; try computing the height lines in a worker.
- [ ] My position. Add a place or a note from the map.
- [ ] Open in Google Maps, for the place and for directions.

## Check on the devices

- Internet, but no server: places, map and edits work, also in an area never opened before.
- No internet at all: downloaded areas, and the overview elsewhere.

## Check first

- Do the terms of the chosen service allow keeping seen tiles on the device? Protomaps doesn't say; OpenFreeMap has rules for downloads. Ask them if it matters.

- Are the test app's files still on the devices after several days? Report → Check the files, in the installed test app from session 01.

## Decide with Anton

- Areas by region (P2), by country, or by drawing a box?
- **OpenFreeMap or Protomaps?** Anton sees OpenFreeMap in the app since session 06. Show both on the iPad and the phone, at the same places (a city, a countryside, mountains), in light and dark. Then the downloaded areas come from the same source, so that there is one style. For Protomaps, Anton creates the free key. It is limited to the app's address, and is kept with the server's settings, never in the repository.
- Does the server store large areas, or the whole world file? It has the space.
- What the map shows when a country is opened: [18-whole-country.md](18-whole-country.md).
