# Mirador: plans

What comes next, as sessions. What the app must do is in [../docs/requirements.md](../docs/requirements.md), and the decisions so far are in [../docs/decisions.md](../docs/decisions.md).

## How a session works

- Start from `AGENT-GUIDE.md` and this index, then read the session's brief and only the documents it names.
- Tick the brief's steps as they finish, so that a session that stops can be resumed from the ticks.
- Record new decisions in `docs/decisions.md`, with the date, and update the status in `docs/requirements.md`.
- End with what Anton should try on the devices, and a suggested commit message. Anton commits by hand.
- **A session closes its own plan** as soon as the work is built and tested, without waiting for Anton's check (D43): move what is worth knowing into `docs/`, delete the brief, and mark it done below. Git keeps the old brief. What isn't built moves to another brief, and what only use can tell goes to [17-open-questions.md](17-open-questions.md).
- **Anton's feedback can come in any session.** What is small is done at once; the rest goes into the brief where it fits, or into a new one.
- A brief that is too big for one session is split here. New ideas and feedback become new rows; the plan is expected to change.

## Sessions

⏭ is next. The table is in the order of work, which can change; a new session takes the next free number, wherever it stands.

| # | Session | What you get | Status |
|---|---|---|---|
| 00 | Try the existing apps | A first look at TREK, AdventureLog and TRIP: [the report](../docs/competitive-analysis.md). Mirador is being built | ✅ 2026-12-23 |
| 01 | Offline map test | Maps, globe, hills and routes work offline on the iPad, the iPhone and the Boox: [what was learned](../docs/references.md#learned-from-the-offline-map-test). Recording a real walk waits for the Android phone (27) | ✅ 2026-12-23 |
| 02 | Data model and architecture | [The records](../docs/data-model.md) and [the technical design](../docs/architecture.md), tried on real notes | ✅ 2026-12-23 |
| 03 | Interface design | [One simple concept](../docs/design.md), tried as a [mockup](../prototype/README.md) on the devices and approved for the most part. Adding, editing and conflicts are designed in 05 and 07 | ✅ 2026-12-24 |
| 04 | Server, command line, deployment, backups | The server runs beside the other apps, with per-field history, undo, device sign-in, daily snapshots and a nightly Git backup; a restore was done for real: [architecture](../docs/architecture.md), [deployment](../deploy/README.md) | ✅ 2026-12-24 |
| 05 | Installable app and sync | The app installs on every device, holds all the data and works offline; two versions of the same thing lead to a question: [how it works](../docs/architecture.md#sync), [how it looks](../docs/design.md#settings-sync-and-questions). Checked by Anton on two devices, also without the server and after a restore | ✅ 2026-12-24 |
| 06 | Browsing | Areas, foldable lists, grouping, the place page, search and filters: [how it works](../docs/design.md) | ✅ 2026-12-24 |
| 07 | Editing | Everything can be edited in place, with undo, and the pages were tidied after Anton's first feedback: [how it works](../docs/design.md#editing). Quick adding moved to 19, the categories to 23 | ✅ 2026-12-24 |
| 08 | Agent access and the UK import | Agents can propose and apply changes ([the guide](../docs/agent-places.md)), pictures are shown, and the UK's places are in the app: [how an import works](../docs/architecture.md#command-line-and-agents) | ✅ 2026-12-25 |
| 09 | The online map | OpenFreeMap and Protomaps with a switch and a fallback, hills and paths for walking, my position, near me, north kept up, and a list that can follow the map: [how it works](../docs/design.md), [the technical side](../docs/architecture.md#the-app). OpenFreeMap is the default (D64) | ✅ 2026-12-25 |
| 19 | Finding and locating places | A place is found by its name and brings its location, area and category; a location by name or on the map; a new place from the map: [how it works](../docs/design.md#adding-a-place), [the search](../docs/architecture.md#the-app). The order of lists and the categories moved to 23 | ✅ 2026-12-25 |
| 23 | Order and categories | Lists in my own order; a page for the categories, to rename, sort and merge them; a pasted or shared link starts a place: [how it works](../docs/design.md#the-categories). The small model for the guesses moved to 24 | ✅ 2026-12-25 |
| 21 | The map offline | Parts of the map kept on a device, a world overview, and what was seen online: the map works without internet or server, and never shows holes: [how it works](../docs/design.md), [the technical side](../docs/architecture.md#the-app) | ✅ 2026-12-25 |
| 18 | The whole country | Opening an area always shows something, a country as a whole; countries and towns are highlighted, my countries coloured on the first page; missing locations and borders in the UK filled in: [how it works](../docs/design.md), [where borders come from](../docs/references.md#borders) | ✅ 2026-12-25 |
| 10 | Pictures | A picture for every place, chosen in the app or uploaded, one place after another or on its page; larger copies of the small ones; countries too; all of them on every device without internet: [how it works](../docs/design.md#choosing-pictures), [the technical side](../docs/architecture.md#files) | ✅ 2026-12-25 |
| 11 | Filling in details | Proposals shown in the lists, with a switch; site, opening times, prices, access and location looked up, each with its source, to tick and take; a pasted link gives the places it names: [how it works](../docs/design.md#looking-up-details), [the technical side](../docs/architecture.md#looking-up-details) | ✅ 2026-12-26 |
| 20 | [Proposed changes](20-proposed-changes.md) | An agent's change to a place waits until it is accepted. Only if use shows the need | |
| 24 | [Guesses by a small model](24-guesses-by-a-model.md) | Area and category of a new place where the rules can't tell. Only if use shows the need | |
| 12 | Walks, trails and GPX | Route files go in, are shown on the map with my position, and come out as GPX or KML, also offline; several variants of a trail, each whole or in stages, with detours: [how it works](../docs/design.md#routes), [the technical side](../docs/architecture.md#files). Seven walks and trails have their routes | ✅ 2026-12-27 |
| 25 | A trail's page | An elevation profile that points at the map, the guide open on the page, my places along the route, routes on the map of an area, and climb measured on the terrain: [how it works](../docs/design.md#routes), [the technical side](../docs/architecture.md#files) | ✅ 2026-12-27 |
| 26 | Guides and more routes | Seven trails and walks have a guide, two of them detailed and five to decide by, and ten more walks have a route: [how guides are written](../docs/agent-places.md#guides) | ✅ 2026-12-27 |
| 13 | Visits and trips | A trip's page, from two words to a journey through several countries: stops with their nights, ticks that log the visit, days, alternatives, and "Before you go" with a checklist, all offline: [how it works](../docs/design.md#trips), [the records](../docs/data-model.md#trip). Five UK trips are in, and past journeys have a private timeline | ✅ 2026-12-27 |
| 14 | [Full import](14-full-import.md) | All countries, places, walks and trails moved, with nothing lost. Imported on 2026-12-31; locations, details and descriptions are next | ⏭ |
| 15 | [Past trips](15-past-trips.md) | Trips from the notes and from memory | |
| 28 | [Safety when travelling](28-safety-when-travelling.md) | What to beware of in a country, second-hand smoke included: short, from open data, and only what is particular to it | |
| 16 | [Discovery](16-discovery.md) | Places found in articles, on a map, to accept or skip | |
| 22 | [The map in 3D](22-map-in-3d.md) | Tilting the map and going around a place, as an option. Last, after everything that matters | |
| 27 | [Recording a route](27-recording-a-route.md) | Optional and late: dedicated apps do it well | |

## Open questions

- The rating scale, the list of categories and a few more can only be settled by using the app: [17-open-questions.md](17-open-questions.md) says what to try, and when. → 13, 24
- Is route recording good enough in a web app, or is a fallback needed? Waits for walks with the Android phone, and isn't urgent (D96) → 27
- What happens to the old notes once everything is moved and checked? Anton decides. → 14

## Later

- Visa rules for any passport, chosen in Settings. For now an agent writes them for the owner's own passports.
- A built-in chat with a model (R62).
- A small native Android wrapper, if route recording needs it (D8).
- The whole world map on the server (100 to 140 GB, updated now and then), so that every area is there without the internet. For now it keeps cut areas only (D59).
