# Session 21: the map offline

## Goal

The map works without internet where I chose to keep it, and never shows grey holes or an error.

Split from session 09 on 2026-12-25 (D56): 09 built the online maps, this session keeps them on the device. Covers the rest of R36, R76 and R77. Read: "Learned from the offline map test" and "Where the online map can come from" in [../docs/references.md](../docs/references.md), and D6, D11, D24, D42, D56 to D60 in [../docs/decisions.md](../docs/decisions.md). The code in [../experiments/offline-map/](../experiments/offline-map/README.md) can be reused: files in OPFS, downloads in pieces of 4 MB with checksums in a worker, several areas as one source, the stored fonts.

## Decided with Anton (2026-12-25)

- **Two ways to choose an area** (D57): "Keep this map on the device" on one of my areas, whose box is its places plus a margin; and a box drawn on the map, for anywhere else. The size is shown before downloading.
- **The data follows the default look** (D58): OpenFreeMap's weekly world file (OpenMapTiles, up to zoom 14) if its colour map stays the default, Protomaps' daily one (up to zoom 15) if that one wins. Offline, the map then looks as it does online. Which one: ask Anton at the start, after he has compared both maps from session 09.
- **The server keeps cut areas only** (D59). It cuts an area with `pmtiles extract` when a device first asks for it, reading only the parts it needs from the public file, and keeps it. The same files serve every device, and are the "server" step in the order. Keeping the whole world file on the server is under "Later" in [README.md](README.md).

## Steps

- [ ] The server: a list of areas with their sizes, cutting on request (in a job, with progress), the catalogue with checksums per piece, files served with `Range`. Height files from Mapterhorn cut for the same box. Areas are updated when a newer build is out; the build is part of the file's name, so pieces of two builds never mix.
- [ ] Download areas, see their size, update and remove them. On my areas, and as a drawn box. Downloads go on by themselves after an interruption.
- [ ] The order for every tile: device, server if it can be reached, internet, coarse overview. A server that doesn't answer must not delay the map: ask it with a short timeout, and remember for a while that it didn't answer. Never an error on the map.
- [ ] The world overview (up to zoom 6, 45 MB) on the device, so that zooming out works anywhere without internet.
- [ ] A switch to use only stored maps (R76), to save mobile data.
- [ ] Without internet, no grey holes next to a detailed area: show the nearest coarser map (MapLibre's `sparse`, see the references).
- [ ] Keep what was seen online on the device, as far as the service's terms allow, with a limit on its size.
- [ ] Height lines for stored files in a worker: the old iPhone paused for up to 0.9 s when zooming in for the first time. Online they already come from `maplibre-contour`'s worker (09).
- [ ] Fonts: names on stored maps are drawn with the device's fonts, as online. Check that this works without internet on the iPhone and the Boox; otherwise ship the packed fonts from the test (D11).

## Check on the devices

- Internet, but no server: places, map and edits work, also in an area never opened before.
- No internet at all: downloaded areas, and the overview elsewhere.

## Check first

- Do the terms of the chosen service allow keeping seen tiles on the device? Protomaps doesn't say; OpenFreeMap has rules for downloads (3,000 tiles and 50 MB per download, started by the user). Ask them if it matters.
- Are the test app's files still on the devices after several days? Report → Check the files, in the installed test app from session 01.
