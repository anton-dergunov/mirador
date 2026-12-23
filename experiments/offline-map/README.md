# Offline map test

A small test app for session 01, not the start of Mirador: downloadable map areas, a globe, hills, places, a route, my position and a route recorder, all without internet. What came out of it is in [docs/references.md](../../docs/references.md).

## Run it

Needs Node, Caddy and `pmtiles` (all from Homebrew).

```sh
npm install
npm run maps      # cuts the areas out of the public map files into maps/ (90 MB)
npm run build
scripts/serve.sh start    # also: stop, status
```

`npm run assets` fetches the fonts and icons again; they are in the repository. Protomaps removes most of its daily builds after a while. When this one is gone, pass a newer date, for example `npm run maps -- 20270115`, and build again.

**HTTPS for the devices.** Installing, offline use and location need it. Port 8445 is one that nothing else uses here; check with `tailscale serve status` first, and never use `tailscale serve reset`, which would remove the other apps' ports.

```sh
tailscale serve --bg --https=8445 http://127.0.0.1:8791    # then open https://HOST.TAILNET.ts.net:8445
tailscale serve --https=8445 off                           # remove only this one
```

**Tests.** `npm test` checks the rules (tiles, downloads, gaps, GPX). `npm run e2e` runs the app in Chrome and in WebKit, Safari's engine: it breaks off a download, stops the server, opens the app again without network, and simulates a walk with a refused location.

## What is still to try

The iPad, the iPhone and the Boox were tried on 2026-12-23: [the raw reports](results/2026-12-23-devices.md). Keep the app installed on them, and this folder in place, until the rest is done.

**On each device, after several days:** Report → Check the files.

**Android phone, once it is repaired: the walks that decide about recording**
1. Open the address in Chrome → menu → Install app, and open it from the icon. Maps → Download all.
2. Airplane mode on, close the app fully, open it again: is the map there?
3. Airplane mode off again, but Wi-Fi and mobile data off, outdoors: "Locate me". How quickly does it find the position, and how exact is it in a street and in a wood? Then once in airplane mode, to see whether it works there too.
4. Record → a walk of 15 minutes, three times: "Screen on", "Screen locked", "Another app in front".
5. If there are gaps, the same walks with battery saving off for Chrome (Settings → Apps → Chrome → Battery → Unrestricted).
6. Report → Share the report.

**If there is time:** the same walks with the iPhone (type in the battery before and after), and "Locate me" in Safari against the installed app.

Recorded walks and exported GPX files are private: keep them in `private/`. The shared report holds no coordinates.

## Where things come from

| What | Source | Licence |
|---|---|---|
| Map data, and the two routes in `public/routes/` | [OpenStreetMap](https://www.openstreetmap.org/copyright), cut from the [Protomaps](https://protomaps.com) builds; the routes through Overpass | ODbL |
| Height data | [Mapterhorn](https://mapterhorn.com/attribution): Environment Agency (England), IGN (France), swisstopo, Valle d'Aosta, Copernicus | Open Government Licence, Licence Ouverte 2.0, open data, CC BY 4.0, free and open |
| Fonts in `public/fonts/` | Noto Sans, from [basemaps-assets](https://github.com/protomaps/basemaps-assets) | SIL Open Font License, in `OFL.txt` |
| Map icons in `public/sprites/` | basemaps-assets, derived from tangrams/icons | MIT |
| App icon, places | Made for this test; the places are invented | |
