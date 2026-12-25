# Session 22: the map in 3D

**Comes last**, after everything that matters in the app (Anton, 2026-12-25). Not a high priority.

## Goal

A place can be looked at in 3D, as an option: zoom in, tilt, and go around it to see it from the other side. Good for exploring somewhere I haven't been, such as Athens.

Covers: R80. Read: D11, D62 and D64 in [../docs/decisions.md](../docs/decisions.md), and "The online map" in [../docs/architecture.md](../docs/architecture.md#the-app).

## How it is now (tried on 2026-12-25, in Chromium)

- With Settings → Map → Turning → Free, the map turns and tilts up to 60°, with the right mouse button or two fingers. A compass shows, and turns north back up.
- OpenFreeMap's colour map then has buildings in 3D from zoom 14, as part of its own style (`building-3d`). In Athens they are plain blocks with heights, and nothing has to be added for them.
- Protomaps' style draws buildings flat. The hills are shading only, on both maps: the ground itself is flat.
- So the drawing is mostly there. What is missing is an easy way in and out, and good navigation. OpenFreeMap's own website doesn't offer the latter.

## Steps

- [ ] A button on the map for 3D, and back. It tilts the map and lets it turn, whatever the setting for north says (R75), and going back puts north up and the map flat. Turning by accident must stay impossible outside 3D.
- [ ] Navigation: go around the point in the middle, tilt, zoom, by touch, mouse and keys. Perhaps a slow turn around a chosen place by itself.
- [ ] The ground in 3D from the heights that are there for the hills (Mapterhorn, MapLibre's `terrain`). Try it in mountains, with the pins, the globe and the shading together.
- [ ] Buildings in 3D for Protomaps too, if its data has heights; otherwise say that 3D needs OpenFreeMap.
- [ ] The dark map, and E-ink: probably no 3D on E-ink.
- [ ] How smooth it is on the iPad, the phone and the Boox.

## Decide with Anton

- Is 3D remembered, or does the map always start flat?
- Are blocks with heights enough for famous places, or is a link to Google Maps' 3D view the better answer there?
