# Session 01: offline map test

## Goal

Prove the one thing Anton's other apps haven't tried: a map that works in an installed web app without internet. Also find out how far a web app can record a route. This is a small separate test app, not the start of Mirador.

Covers: R36, R41, R43, R63. Read: "Map facts" in [../docs/references.md](../docs/references.md), and D6 and D8 in [../docs/decisions.md](../docs/decisions.md).

## Steps

**Prepare**
- [ ] Cut out three areas as map files: a dense city centre, a country walk, and an Alpine valley. Note the size of each at zoom levels 13, 14 and 15.
- [ ] Build the test page: MapLibre, the PMTiles library, a service worker, and a button that downloads an area into the device's storage. Ship the map's fonts and icons with the app, or labels will be missing offline.
- [ ] Add about 500 invented markers, a public GPX route, my position, and "Open in Google Maps".
- [ ] Add a route recorder that keeps the screen on when asked, and saves points as it goes, so that a crash loses little. It logs gaps in time.
- [ ] Serve it over HTTPS on a private address, since installing, offline use and location all need it.

**Try on the iPhone, the iPad, and an Android phone and tablet**
- [ ] Install it, download the areas, switch on airplane mode, close it fully and open it again. The map, labels, markers and route must be there.
- [ ] Pan and zoom: is it smooth? Are paths and small streets visible enough for walking? Are names in other scripts readable?
- [ ] Position: how quickly it appears and how exact it is, also in airplane mode.
- [ ] Record a walk of 15 minutes or more: with the screen on, with the screen locked, and with another app in front. Note the gaps and the battery used.
- [ ] Storage: how much the device allows, whether persistent storage is granted, and whether the files are still there after a restart and after several days.

## Decide with Anton

- Is the map good enough? Would hill shading or height lines help on trails *(proposed)*?
- Route recording: in the web app, by importing GPX from a tracker, or with a small Android wrapper?
- How areas are chosen: by country, by region, or by drawing a box.

## Done when

The measurements are in `docs/references.md`, D6 and D8 are updated, and the test app is in `experiments/offline-map/`, or deleted if nothing in it is worth keeping.
