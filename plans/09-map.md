# Session 09: map

## Goal

My places on my own map, online and offline.

Covers: R21, R28 to R30, R36, R39 to R41, R75, R76. Read: "Learned from the offline map test" in [../docs/references.md](../docs/references.md), and D6, D11 and P2 in [../docs/decisions.md](../docs/decisions.md). The code in [../experiments/offline-map/](../experiments/offline-map/README.md) can be reused.

## Steps

- [ ] All places on the map, grouped when crowded; visited, kind and rating visible at a glance.
- [ ] The same filters as in the lists.
- [ ] Tap a marker to open the place in the text beside the map (D22).
- [ ] Decide with Anton whether the list should follow when the map is moved, for example with a button "Only what is on the map".
- [ ] Near me, and near a chosen place, with distances, as a list and on the map.
- [ ] Download areas, see their size, update and remove them.
- [ ] The map from the internet where no area is downloaded, and a switch to use only stored maps (R76).
- [ ] A setting that locks the orientation, so that two fingers zoom without turning the map (R75).
- [ ] Zooming in for the first time without a stutter on slow phones. The old iPhone paused for up to 0.9 s; try computing the height lines in a worker.
- [ ] My position. Add a place or a note from the map.
- [ ] Open in Google Maps, for the place and for directions.

## Check first

- Are the test app's files still on the devices after several days? Report → Check the files, in the installed test app from session 01.

## Decide with Anton

- Areas by region (P2), by country, or by drawing a box?
- Where the online map comes from: our own server, which would need the 140 GB world file or a way to fetch parts of it, or a public service whose terms allow it. It should look the same as the downloaded areas.
