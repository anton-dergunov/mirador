# Session 01: offline map test

## Goal

Find out how to make an offline map work well in an installed web app. TREK already shows that it is possible ([../docs/competitive-analysis.md](../docs/competitive-analysis.md)); the question is how to do it our way: whole areas as files, several areas on one map, labels, hills, a globe, and storage that lasts. Also find out how far a web app can record a route. This is a small separate test app, not the start of Mirador.

Covers: R36, R41, R43, R63. Read: "Map facts" in [../docs/references.md](../docs/references.md), and D6 and D8 in [../docs/decisions.md](../docs/decisions.md).

## Which device answers which question

Anton expects to switch to an Android phone, which will be in hand on the street and on the trail. The iPad is for calm planning at home or in a hotel. The iPhone stays supported.

| Device | What it decides here |
|---|---|
| Android phone (in repair, 2026-12-23) | Recording, position outdoors, battery. The real answer, once it is back |
| Boox Tab X C (Android, e-ink) | Installing, downloading, offline, storage, "Open in Google Maps", a first try at recording. It can't settle smoothness, colours or recording on the phone |
| iPad | Map quality, globe, hills, smoothness, storage |
| iPhone | That everything works, one recorded walk, and its limits |

## Steps

**Prepare**
- [x] Cut out three areas as map files: central London, Box Hill, the Chamonix valley. Note the size of each at zoom levels 13, 14 and 15. Add a world overview for the globe, and height data for the two hilly areas.
- [x] Download areas into the device's storage in pieces, so that an interrupted download resumes.
- [x] Show the map from the stored files: MapLibre, several areas on one map, a globe when zoomed out, and fonts and icons shipped with the app.
- [x] Hill shading and height lines, each with a switch.
- [x] Add about 500 invented markers, a public GPX route, my position, and "Open in Google Maps".
- [x] Add a route recorder that keeps the screen on when asked, and saves points as it goes, so that a crash loses little. It logs gaps in time.
- [x] Add a report of the measurements that can be shared, without coordinates.
- [x] Prove it offline on the Mac, with the server stopped.
- [x] Serve it over HTTPS on a private address, since installing, offline use and location all need it.

**Try on the iPad, the Boox and the iPhone** (the checklist is in `experiments/offline-map/README.md`)
- [ ] Install it, download the areas, switch on airplane mode, close it fully and open it again. The map, labels, markers and route must be there.
- [ ] Pan and zoom: is it smooth? Are paths and small streets visible enough for walking? Are names in other scripts readable? Is the globe pleasant? Do hills help?
- [ ] Location in the installed app and in Safari, on the iPhone. Two developers [report](https://developer.apple.com/forums/thread/804381) that installed apps on iOS 26 and 27 are sometimes refused location while Safari works.
- [ ] Position: how quickly it appears and how exact it is, also in airplane mode.
- [ ] Record a walk of 15 minutes or more: with the screen on, with the screen locked, and with another app in front. Note the gaps and the battery used.
- [ ] Storage: how much the device allows, whether persistent storage is granted, and whether the files are still there after a restart.

**Can't finish in this session, and don't hold up session 02**
- [ ] The walks with the Android phone, once it is repaired → brief 12.
- [ ] Whether the files are still there after several days → brief 09.

**Close the session**
- [ ] Put the results from the devices in `docs/references.md`; what the Mac could show is already there.
- [ ] Update D6 and D8 in `docs/decisions.md`, and record the globe, how areas are chosen, and the role of each device. D8 stays open for recording until the Android phone has been tested.
- [ ] Update `docs/requirements.md` and `plans/README.md`, carry the two open checks into briefs 09 and 12, and delete this brief.

## Decide with Anton

- Is the map good enough? Do hill shading and height lines help on trails?
- Is MapLibre's globe good enough, or should another one be tried?
- Route recording: in the web app, by importing GPX from a tracker, or with a small Android wrapper?
- How areas are chosen: by country, by region, or by drawing a box.

## Done when

The measurements are in `docs/references.md`, D6 and D8 are updated, and the test app is in `experiments/offline-map/`. What wasn't tried is listed as not tried.
