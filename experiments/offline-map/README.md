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

`npm run assets` fetches the fonts and icons again; they are in the repository. Protomaps keeps its daily builds for about a week, so `npm run maps -- 20270115` takes a newer date; build again afterwards.

**HTTPS for the devices.** Installing, offline use and location need it. Port 8445 is one that nothing else uses here; check with `tailscale serve status` first, and never use `tailscale serve reset`, which would remove the other apps' ports.

```sh
tailscale serve --bg --https=8445 http://127.0.0.1:8791    # then open https://HOST.TAILNET.ts.net:8445
tailscale serve --https=8445 off                           # remove only this one
```

**Tests.** `npm test` checks the rules (tiles, downloads, gaps, GPX). `npm run e2e` runs the app in Chrome and in WebKit, Safari's engine: it breaks off a download, stops the server, opens the app again without network, and simulates a walk with a refused location.

## What to try on the devices

Install it: Safari → Share → Add to Home Screen, or Chrome → menu → Install app. Open it **from the icon**; Safari and the installed app don't share their maps.

**iPad, Boox and iPhone**
1. Maps → Download all. Leave the app halfway and come back: it should go on by itself. Then "Ask to keep them", if the button is there.
2. Airplane mode on. Close the app fully, open it again. Look at the globe, Central London, Box Hill, Chamonix. Tap a place.
3. Report → Check the files → Share the report.
4. Restart the device, open the app without network, and check the files again.

**iPad: is the map good?**
- Zoom from the globe to a street and back. Report → Measure smoothness, once with the globe and once without (Layers).
- Hill shading and height lines on Box Hill and Chamonix: which of the two helps?
- Map detail 15, 14 and 13: from where on is something missing for walking? Each step halves the download.
- Names in China, Thailand and the Arab countries, with the app's own and the device's fonts.

**iPhone: location, then a walk**
- "Locate me" in Safari, then in the installed app. Again after closing it, after a restart, and the next day. Does it ask again, or refuse?
- Record → a walk of 15 minutes, three times: "Screen on", "Screen locked", "Another app in front". Type in the battery before and after.

**Boox**
- "Locate me" outdoors or at a window, with Wi-Fi off. If it finds a position, one short recording.

**Android phone, once it is repaired: the walks that decide about recording**
- The steps for all devices, then the three walks as on the iPhone.
- The same walks with battery saving off for Chrome (Settings → Apps → Chrome → Battery → Unrestricted), if the first ones have gaps.
- How quickly the position appears in airplane mode, and how exact it is in a street and in a wood.

**After several days, on each device:** Report → Check the files.

Recorded walks and exported GPX files are private: keep them in `private/`. The shared report holds no coordinates.

## Where things come from

| What | Source | Licence |
|---|---|---|
| Map data, and the two routes in `public/routes/` | [OpenStreetMap](https://www.openstreetmap.org/copyright), cut from the [Protomaps](https://protomaps.com) builds; the routes through Overpass | ODbL |
| Height data | [Mapterhorn](https://mapterhorn.com/attribution): Environment Agency (England), IGN (France), swisstopo, Valle d'Aosta, Copernicus | Open Government Licence, Licence Ouverte 2.0, open data, CC BY 4.0, free and open |
| Fonts in `public/fonts/` | Noto Sans, from [basemaps-assets](https://github.com/protomaps/basemaps-assets) | SIL Open Font License, in `OFL.txt` |
| Map icons in `public/sprites/` | basemaps-assets, derived from tangrams/icons | MIT |
| App icon, places | Made for this test; the places are invented | |
