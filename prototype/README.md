# Interface mockup

One mockup of Mirador's interface, tried on the devices and approved for the most part (session 03). The concept is in [../docs/design.md](../docs/design.md). It only browses: adding and editing are designed in the app itself. Not the app: nothing syncs, nothing works offline, and changes stay on the device that made them. Built with the app's own stack, so that the screens can move over. The three directions of round 1 are in Git's history.

## Run it

Needs Node and `uv`; for the map also `pmtiles`.

```sh
npm install
npm run build
scripts/serve.sh start       # http://127.0.0.1:8792; also: stop, status
tailscale serve --bg --https=8446 http://127.0.0.1:8792     # HTTPS for the devices; "--https=8446 off" removes it
```

Without private content it shows the small invented sample in `public/sample/`; `?sample` in the address does the same on purpose. A rebuild needs no restart: reload the page. New map files do.

**Private content** goes to `private/mockups/`, which git ignores:

```sh
uv run scripts/content.py lookup     # pictures and coordinates; can be stopped and started again
uv run scripts/content.py routes
uv run scripts/content.py build      # writes data.json
uv run scripts/maps.py               # says how big the map around all places would be; "cut" makes it, about 370 MB
scripts/maps.sh                      # some larger areas and hills, about 280 MB; also uses those of experiments/offline-map
```

**Grey parts of the map are a limit of this mockup.** It only has the files prepared on this computer: streets within 3 km of each place, and a world overview. The app itself will load everything else from the internet (R76).

## The yellow tab

It is not part of the design. **The note button** saves a note about the present screen to `private/mockups/feedback.jsonl`. A line with the same `id` and `handled` or `answer` marks it as dealt with. **The flask** switches the colours (light, dark, high contrast for e-ink), real or filled-in ratings, and the number above which a list groups itself, and leads to the icon proposals. The switches are also in the address: `?theme=dark&ratings=filled&group=20`. `?bar=0` hides the tab.

## Check

```sh
npm test                                          # the rules: tree, grouping, filter, trips, folding, dates
npm run use                                       # one full pass, on three tablet sizes and a phone
npm run look -- ipad,phone dark                   # a picture of every screen, in private/mockups/looks/
BROWSER=webkit npm run use                        # the same in Safari's engine
```

## Where things are

`src/core/` holds the rules, without any screen. `src/app/` holds the shell (text, map and tabs) and its three views. `src/ui/` holds the parts: lists, a place, a trip, the filter. `src/styles/tokens.css` has the colours and type. `src/map/` is adapted from the [offline map test](../experiments/offline-map/README.md).

## Licences

| What | Source | Licence |
|---|---|---|
| Icons | [Lucide](https://lucide.dev) | ISC |
| Literata, IBM Plex Sans | [Fontsource](https://fontsource.org) | SIL Open Font License 1.1 |
| Map data and routes | [OpenStreetMap](https://www.openstreetmap.org/copyright), through [Protomaps](https://protomaps.com) | ODbL |
| Heights | [Mapterhorn](https://mapterhorn.com/attribution) | see the offline map test |
| The app's icon (Lookout) and the other proposals | drawn for this project | |

Photos aren't in the repository. The source, author and licence of those from Wikimedia Commons are kept in the private records.
