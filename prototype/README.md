# Interface mockups

Three directions for Mirador's interface, to compare on the devices (session 03). Not the app: nothing syncs, nothing works offline, and changes stay on the device that made them. Built with the app's own stack, so that the screens of the chosen direction can move over.

| Direction | Idea |
|---|---|
| Outline | The whole collection is one foldable list, and reading happens beside it. After Rumbo |
| Pictures | An album: tiles and covers, and a place opens over the page |
| Map | The map never leaves the screen; lists, places and trips are a panel or a sheet over it |

## Run it

Needs Node and `uv`; for the map areas also `pmtiles`.

```sh
npm install
npm run build
scripts/serve.sh start       # http://127.0.0.1:8792; also: stop, status
tailscale serve --bg --https=8446 http://127.0.0.1:8792     # HTTPS for the devices; "--https=8446 off" removes it
```

Without private content it shows the small invented sample in `public/sample/`; `?sample` in the address does the same on purpose. A rebuild needs no restart: reload the page.

**Private content** goes to `private/mockups/`, which git ignores:

```sh
uv run scripts/content.py lookup     # pictures and coordinates; can be stopped and started again
uv run scripts/content.py routes
uv run scripts/content.py build      # writes data.json
scripts/maps.sh                      # map areas, about 280 MB; also uses those of experiments/offline-map
```

## Compare

The yellow tab at the right edge has two buttons. **The note button** saves a note about the present screen to `private/mockups/feedback.jsonl`. A line with the same `id` and `handled` or `answer` marks it as dealt with. **The flask** switches the direction, the colours (light, dark, high contrast for e-ink), the rating (three levels or five stars), real or filled-in ratings, and the number above which a list groups itself. All of it is also in the address: `?d=map&theme=dark&scale=stars&ratings=filled&group=20`. `?bar=0` hides the tab.

## Check

```sh
npm test                                          # the rules: tree, grouping, season, folding, dates
npm run use                                       # one full pass in each direction, on a tablet and a phone
npm run look -- outline ipad,iphone dark          # a picture of every screen, in private/mockups/looks/
BROWSER=webkit npm run use                        # the same in Safari's engine
```

## Where things are

`src/core/` holds the rules, without any screen. `src/ui/` holds the parts all directions share: lists, a place, a trip, quick add, the question on a conflict. `src/directions/` holds one file per direction, `src/styles/tokens.css` their colours and type. `src/map/` is adapted from the [offline map test](../experiments/offline-map/README.md).

## Licences

| What | Source | Licence |
|---|---|---|
| Icons | [Lucide](https://lucide.dev) | ISC |
| Literata, IBM Plex Sans, Onest, Source Sans 3 | [Fontsource](https://fontsource.org) | SIL Open Font License 1.1 |
| Map data and routes | [OpenStreetMap](https://www.openstreetmap.org/copyright), through [Protomaps](https://protomaps.com) | ODbL |
| Heights | [Mapterhorn](https://mapterhorn.com/attribution) | see the offline map test |
| The rating's peaks, the icon proposals, the test icon | drawn for this project | |

Photos aren't in the repository. Those from Wikimedia Commons show their author and licence at the end of a place's page.
