# Mirador: architecture

How Mirador is built. Designed on 2026-12-23 in session 02. The server, its command line, deployment and backups exist since session 04, sync and the installable app since session 05, browsing since session 06 (all 2026-12-24). Anton checked sync, the question about two versions, an unreachable server and a restore on two devices. The records are in [data-model.md](data-model.md), the reasons in [decisions.md](decisions.md).

## Overview

```
 iPad, iPhone, Android, laptop                    the server (Docker)
┌──────────────────────────────┐             ┌────────────────────────────┐
│ the app (PWA)                │             │ FastAPI                    │
│  screens ── read ── records  │  one round  │  sync ─┐                   │
│     │              IndexedDB │ ◀─ trip ──▶ │  API ──┼─ apply() ─ SQLite │
│     └─ edit ─▶ waiting ──────│             │  CLI ──┘                   │
│  pictures, routes, map areas │ ◀─ files ── │  pictures, routes, areas   │
│  in the private file system  │             │  snapshots, Git backup     │
└──────────────────────────────┘             └────────────────────────────┘
```

- **Every device holds all the records**, and every screen reads only the device's copy. No screen waits for the network.
- **Every edit is written to the device first**, then sent when possible.
- **On the server there is one way in for every change**, whoever makes it.

## Stack

| Part | Choice | Why |
|---|---|---|
| Server | Python, FastAPI, SQLite through the standard library | known from Acervo and Watchlist; lookups, pictures and small models are easy in Python |
| App | React, TypeScript, Vite, a service worker by `vite-plugin-pwa` | as in Acervo and Calorie Logger, and in the offline map test |
| On the device | IndexedDB through `idb`; files in the browser's private file system (OPFS) | both proved themselves in the offline map test |
| Map | MapLibre, PMTiles, `maplibre-contour` | D6, D11 |
| Record types | defined once, in pydantic. The TypeScript types are generated from its JSON Schema | Acervo keeps two definitions by hand and needs tests to hold them together |

Layout: `src/mirador/` for the server and the command line (`models.py`, `db.py`, `apply.py`, `merge.py`, `sync.py`, `api.py`, `auth.py`, `snapshots.py`, `backup.py`, `jobs.py`, `files.py`, `routes.py`, `heights.py`, `importing.py`, `plan.py`, `cli.py`, `admin.py`), `web/` for the app (below; `web/src/model.gen.ts` is written by `scripts/gen-types`, and a test fails when it is stale), `deploy/` with its [README](../deploy/README.md), `tests/` with invented records. Python packages are managed with uv.

## Storage on the server

One SQLite file. The records are in one generic table; the rest is only on the server and never synced.

| Table | Holds |
|---|---|
| `records` | collection, id, revision, deleted, and the record itself as JSON |
| `changes` | every change: id, time, author, message, revision, and which change it undoes |
| `change_fields` | per change: collection, record, field, value before, value after |
| `dataset` | the dataset's id, the revision counter, the schema version |
| `files` | checksum, type, size, dimensions of each picture, as one sees it (phones store some turned) |
| `devices` | name, kind (`app` or `cli`), the token's hash, last seen, revoked |
| `pairing_codes` | a code's hash, its device, when it expires |
| `meta` | the last backup's outcome, the day of the last daily snapshot, what a restore came from |
| `imports` | which note, lines and vault commit a record came from, and the values the notes had last time |

**Why one generic table, and not one per collection as in Acervo:** the model will keep growing optional fields. This way a new field needs no database migration, and sync, history, undo and export are written once for all collections. What it costs: SQLite doesn't check the fields, so the pydantic models do, on every write. Queries inside JSON are slower, which doesn't matter: the samples' 892 records are 166 KB, the whole collection will be a few MB, and the screens don't query the server.

## Changing data

`apply(ops, author, message, dry_run)` is the only code that writes records. The app's sync, the API, the command line, plan files and imports all go through it, as in Watchlist.

- One call is one transaction and one entry in `changes`.
- It checks each record against the model, and that references exist, that nothing is inside itself, and that dates are real.
- **A dry run** does the same work, then rolls back and returns the differences.
- **Undo** is a new change that puts back the values from before. A field that has changed again since is left alone and reported.
- **A place's history** is read from `change_fields` (R65).
- **All or nothing, except for conflicts:** an invalid operation refuses the whole change and says which one. A change from a device may be applied partly, only where a field is in conflict (below).

This differs from Watchlist on purpose. It stores versions of the whole catalogue, which suits reorganizing 12,000 videos. Here a single place's history matters, and the data is small.

**Who may write what:** the author is part of every change (`device:…`, `agent`, `import`). For `agent`, `apply` refuses adding a place other than as a proposal, accepting or rejecting one, ratings, visits and deleting, unless the call says that the owner asked for it (D9, D48), which is recorded with the change. A rule in the code holds better than one in a guide. An agent may undo what an agent did without asking.

**Operations** are `create`, `update` (new values; `null` removes a field; optionally the `old` values expected, or the revision `seen`), `delete` (optionally the revision `seen`) and `undelete`. The server sets `revision`, `createdAt`, `editedAt` and `editedBy`; a change can't. Records are stored without empty fields. A change sent again with the same id returns its first result. Deleting a place that still holds others is refused unless the same change moves or deletes them.

**Two ways to treat an outdated `old` value.** A change from an app device is merged, and a real conflict becomes a question (below). A change from anybody else is refused, because an agent or a script can read again at once (D31).

**`seen` in an update** names the revision that the change was decided on. The update is refused if one of its fields has another value now than it had then; other fields don't matter, a change that was undone since doesn't count, and of `facts` only those that it touches. So hours may pass between reading and writing.

**Every refusal has a code** beside its sentence, with the details and what to do, so that an agent knows how to react. `stale` (HTTP 409, exit code 3) says the field, its present value, and who changed it when: read again and decide anew, never just repeat. The others (HTTP 422, exit code 1) are `needs_owner`, `not_found`, `deleted`, `exists`, `still_holds`, `loop`, `invalid` and `nothing_to_change`. The list with the advice is `ADVICE` in `apply.py`.

## Sync

One request, `POST /api/sync`, sends what waits and brings what is new.

```
→ schemaVersion, datasetId, cursor,
  changes: [{id, at, message, ops: [{op, collection, id, fields: {note: {old, new}}, seen}]}]
← datasetId, cursor, records (everything newer than the cursor),
  results: [{id, status: applied | partly | refused, conflicts, code, reason}]
```

Only app devices may call it; the token says which device it is. A device without a `datasetId` yet starts at cursor 0 and gets everything.

- **The cursor is a counter, not a clock.** The server numbers each change. A clock would miss a record written while a request is on its way.
- **Edits carry the old and the new value of each field**, never the whole record.
- **A change has its own id.** If the answer got lost and the device sends it again, the server returns the first result.
- **One bad change doesn't block the rest.** Each is a transaction of its own. A bad one is refused alone, stays on the device, and is shown with "Try again" and "Discard". An error of the database itself fails the whole request instead, and the device tries again later.
- **When:** after an edit (with a short wait), when the app opens or gets focus, when the network returns, and every minute while visible. After a failure once more within seconds, because most are only a dropped connection. One at a time.
- **An edit and its place in the queue are one transaction** on the device. Pulled records never overwrite a value that still waits: the waiting value is shown on top.

### Merging

For each field in a change, the server compares its present value with the `old` one:

| Case | What happens |
|---|---|
| present value = `old` | the new value is stored |
| present value = `new` already | nothing to do |
| a list of ids or names: `categoryIds`, `alsoIn`, `otherNames`, `areaIds` | additions and removals from both sides are combined |
| `facts` | each fact is a field of its own |
| `position`, and `alsoPositions` area by area | the later one to arrive wins. Order is never worth a question, and never brings back a deleted record |
| `border` | the later one to arrive wins, because it is looked up and nobody's words |
| anything else | **a conflict, for this field only** |

Links, visits, pictures, pages and trip items are records of their own, so adding some on two devices never conflicts. That is a reason for keeping them apart from the place.

### Conflicts

- The server keeps its present value and stores a `conflicts` record: the record, the field, the kind (`field` or `delete`), and two sides, `present` (what the record holds) and `other`, each with its value, author and time. The rest of the change is applied.
- If the field is written again by anybody, `present` follows. When both sides have become equal, the question closes by itself.
- Conflicts sync like other records. So **any device can show the question and answer it**, not only the one that caused it.
- The question shows both versions side by side (R38). Answers: this one, that one, or edit a combination. The answer is an ordinary change that writes the chosen value and deletes the `conflicts` record; if the question itself has changed since the device saw it, it stays open. Both versions stay in the history, which also lists the questions about a record.
- Until then the place works normally, with a small sign.
- If the same device sends another edit of that field in the meantime, its side of the open question is updated. No second question.

**Deleting against editing.** A deletion says which revision the device had seen (`seen`). If somebody else has changed the record since, or an edit arrives for a deleted record, the record **stays visible** and the question is "delete or keep?". Adding something to a deleted area counts as an edit of the area, and deleted areas above it come back too, each with its question.

**Two moves that would put areas inside each other** can't both apply. The second is a conflict on `parentId`. Choosing it anyway first moves the other one out of the way, so that the same question can't come back.

**Deleting an area** never deletes what is in it: the places move one level up, also when the question is answered with "delete" (D33).

### When the server is not the one the device knows

- **Another `datasetId`** means that the database was restored or replaced. The device stops syncing and asks. It shows how many changes wait and what it has that the server doesn't, and offers to save a copy as a file. The answers are "Put back what the server is missing", "Use the server's version" (what waits is still sent), or later (D32). Nothing is overwritten or sent by itself. What is missing is worked out from the revisions: the restored database says which revision it went back to, so only what is newer than that is put back, and never over something newer on the server. Restoring a backup must therefore create a new `datasetId`, and the restore command does it.
- **Another schema version** means that the app is outdated. Sync waits for the update; reading and editing go on, and what waits is kept. This is needed only when a field is renamed or changes its meaning. A new optional field needs nothing: an old app sends only the fields it edited, so it can't wipe one it doesn't know.

## Files

- **Pictures and route files** are stored by their checksum, so the same file is stored once and never changes. A record names the file; the file travels separately, and may arrive later. `PUT` and `GET /api/files/CHECKSUM` take pictures (JPEG, PNG, WebP, AVIF, GIF) and routes (GPX, KML, KMZ), up to 40 MB. The bytes are kept as they came.
- **Every device keeps every picture** (R35) in one size, at most 800 pixels on the longer side (D82): `GET /api/files/CHECKSUM/view`. That is the picture itself when it is small enough, and otherwise a WebP copy, made when first asked for and kept in `files/view/`, which is in no backup. The full size is fetched when wanted. `src/offline/album.ts` downloads four at a time after a sync, goes on after an interruption, and removes what no record names any more, but only once everything else is there. The service worker answers from the same cache.
- **A picture added on a device** is stored in the same transaction as its record, and sent after the sync, so that text never waits for it. Until the server has it, the page shows the device's own bytes; another device shows the icon and asks again later. A picture that the server refuses stays on the device, and Settings says so.
- **Finding pictures** is done by the server (`src/mirador/pictures.py`), because the sources don't allow a browser to ask, and the content policy stays closed. It asks the place's own site (`og:image`), Wikipedia, Wikimedia Commons and Bing at the same time. After 4 seconds it shows what came; what is late comes with "More", and a source that failed is named. Wikimedia is asked one question at a time, and after a refusal is left alone for as long as it says. It learns how to reach the owner if `MIRADOR_CONTACT` is set; no other site does. Previews go through the server too. What was found is only in memory.
- **What is chosen** is fetched, made a WebP of at most 800 pixels, and stored; its page and author go into the record. If a site doesn't hand out the picture, the search's own copy is taken.
- **Addresses from strangers' pages are not trusted.** The server stands in a private network, so it connects only to public addresses, on the ordinary ports, and checks again at every redirect. It connects to the very address that was checked. Size and time are limited, and one picture is converted at a time, because the container has 512 MB.
- **Route files are read by the server** (`src/mirador/routes.py`), as a stream, with `defusedxml`, because they come from strangers. Tracks, "routes" and KML lines all become lines with their pauses, and named points. A KMZ is unpacked up to a limit; one that only links to a map online is refused with a message. We don't use `gpxpy`: it reads no KML, and holds a whole file in memory, which is a lot in a container of 512 MB.
- **Devices get a light copy** (D98), `GET /api/files/CHECKSUM/route`: the lines without times, heart rate and the points that change nothing, at most 3 m off to the side and 5 m in height, with length and climb. It is made when it is first asked for, kept as `files/view/CHECKSUM.route2.json`, and in no backup. The number is the form of the copy (`LIGHT` in `routes.py`, `FORM` in `web/src/offline/routes.ts`): with a new one, everything is made and fetched again.
- **Heights and climb come from the terrain** (D104, `src/mirador/heights.py`): the same height tiles of Mapterhorn as the map's hills, at zoom 12, or coarser for a file that would need more than 150 of them. The server looks at the ground every 20 m along the line, averages over 100 m to each side, and counts what goes up by more than 5 m. A file with few points gets more of them on its line, so that its profile shows the hills in between. Tiles are only in memory. Length still comes from the file.
- **When the terrain can't be asked**, the light copy has the file's own heights, or none. The server doesn't keep that copy, and says `"heights": "file"` in it; the device shows it, and fetches it again the next time the app is opened. After a failure the service is left alone for five minutes. None of this happens while a file is stored, because storing holds the database. A GPX or KML that the app writes has the heights of the terrain too; the original has its own.
- **Every device keeps the light copy of every route.** It is the album of the pictures once more, in a cache of its own (`src/offline/routes.ts`), for files that are only fetched. The profile, the places near a route and the lines on an area's map are worked out from it on the device (`src/core/route.ts`), so they work offline. Files are added while the server is there (D100).
- **What several files are together** is proposed by the server (`arrange`, `POST /api/routes/arrange`), for the app and the command line alike: files that follow each other are stages, also with one missing; a line that starts and ends at the main one and is less than half as long is a detour; the same line in another format is left out; anything else is a variant of its own. The person decides, and can say "stages" or "variants".
- **GPX and KML are written on the device** (`src/core/route.ts`) from the light copy, so it works offline. The original comes from the server.
- **Map areas** aren't records and don't sync (`src/mirador/maps.py`). The server cuts a box out of OpenFreeMap's world file (zoom 7 to 14) and out of Mapterhorn's heights (5 to 12) with [`pmtiles extract`](https://docs.protomaps.com/pmtiles/cli), which reads only the parts it needs. The world overview (zoom 0 to 6) is one more area. One cut runs at a time, in a thread of its own; one that a restart broke off starts again. An area holds at most 2 GB, and 1 GB of the disk stays free.
- **The files** lie in `ROOT/maps/` with one JSON file per area, and in no backup, because they can always be cut again. The date of the build is part of the name, so pieces of two builds never mix. The device downloads pieces of 4 MB, each with its checksum, and an interrupted download goes on after the last good one.

## Looking up details

`POST /api/lookup` finds the site, opening times, prices, access and the like for one place, and stores nothing: the app shows what was found, and what is taken is saved like any edit. Only the app asks for it. **Applying a plan, an import, a sync and accepting a proposal look nothing up**; they write what they are given.

- **Three sources at the same time** (`src/mirador/lookup.py`): OpenStreetMap through Nominatim, with Wikidata for the site (`osm.py`); Google, one Text Search (`google.py`); and the place's own site. One that fails is named, and after 45 seconds the rest is shown without it.
- **The right place or nothing.** The name has to match, and the position be within 200 m, or 600 m for a large place with exactly this name. Without a position, OpenStreetMap and Google have to agree within 150 m; then a location is offered too.
- **The own site** is read by a small model (`gemini.py`, `reading.py`). It gets the home page and at most three more, never answers from memory, and quotes the words behind each value. Code drops a value whose quote isn't on the page or lacks one of its numbers, days or months, and pages that don't name the place. [How well that works](../experiments/lookup/README.md). What it read carries `byModel`, until somebody edits or confirms it.
- **Opening times** are compared as a week (`hours.py`; OpenStreetMap's notation is read by `opening-hours-py`, MIT or Apache-2.0). `sure` in the answer says what may be ticked: not times on which sources differ, nor those that can't be compared, nor those that only OpenStreetMap gives (D89).
- **Google's calls** are counted in `data/google-calls.json` before each one is made, by the month in California, and end at 900 (D88). The file isn't part of the database, so restoring a snapshot doesn't set it back, and one that can't be read stops Google. The shared setting `googleLookups` turns it off; `GET /api/lookup` says how it stands. An answer is remembered for a day.
- **The app asks** when somebody taps "Look up details", and once by itself after a place with a location is added, so each new place costs one call to Google. An answer is kept while the app is open. What is taken becomes one change (`takeDetails` in `src/sync/edits.ts`).
- **An approximate position isn't sent** (D91): the place is then looked for as if it had none, and an exact location is offered. If that is more than 10 km away, nothing is.
- **A pasted link** is read by `POST /api/lookup/link` (`src/mirador/links.py`), which answers with the page's title and the places it names, and stores nothing. It takes all of the caption that an app puts into the title or the description, a video's whole description, and up to 40,000 characters of an article. The same small model lists the names. Code keeps one only if it stands on the page, word for word or as a hashtag, and leaves out an area that doesn't (D92). A page that can't be read is an ordinary answer that says why. Google isn't asked. In the app, `src/lookup/links.ts` decides what is offered; a name is then searched together with its area first, and alone if that finds nothing. If it is in another language, the model also gives an English name, which code can't check and which is only searched with (D94): both are looked for at the same time (`searchEach` in `src/lookup/index.ts`), and the English one's results stand first.
- **The keys** `GEMINI_API_KEY` and `GOOGLE_MAPS_API_KEY` stay on the server and travel only in headers. Without one, its source is off.

## The app

| In `web/` | Does |
|---|---|
| `src/sync/db.ts` | IndexedDB: the records, the changes that wait, and a few facts. What belongs together is one transaction, whole or not at all |
| `src/sync/replica.ts` | all records in memory, with the waiting changes on top of what the server confirmed |
| `src/sync/engine.ts` | when to sync, one exchange at a time, also with several windows open |
| `src/sync/edits.ts`, `undo.ts`, `questions.ts`, `restore.ts` | building a change, turning one back, answering a question, what a restored server is missing |
| `src/core/` | everything worked out from the records (`library.ts`: the tree, counts, seasons, filter, search), addresses, folding, dates in words, what a device remembers |
| `src/ui/` | the screens. `shell.tsx` decides what the text shows, and gives the map the same places |
| `src/ui/fields/` | editing in place: `part.tsx` (a part that opens), `draft.tsx` (what is typed and not saved yet), and the fields themselves |
| `src/map/` | the pins (`MapView.tsx`), the choice of the map under them (`base.ts`), the two styles (`styles/`) and the hills they share (`hills.ts`); where each tile comes from (`tiles.ts`, wired up in `sources.ts`), and a worker for the height lines. Loaded after the text, and stored for offline use like the rest of the app |
| `src/offline/` | the maps on the device: which areas are kept (`keeper.ts`), their files and the worker that downloads them (`disk.ts`, `download.worker.ts`), what was seen online, styles and icons (`store.ts`, `fixed.ts`); the pictures (`album.ts`, wired up in `pictures.ts`), and the routes (`routes.ts`) |
| `src/lookup/` | finding places on the internet: `index.ts` is what the app knows, `photon.ts` the service behind it; `pictures.ts` asks the server for pictures; `details.ts` asks it for the details of a place, and decides what is offered and what is ticked |
| `src/pwa.ts` | installing and updating |

- **`bin/mirador deploy` builds it on the laptop** and ships the files, so neither the server nor the image needs Node (D34). FastAPI serves them: hashed files are cached for good, `index.html` and the service worker never. A content security policy allows only the app's own files, and data from the map services (OpenFreeMap, Protomaps, Mapterhorn) and the search (Photon). Workers come only from the app's own files. Inline styles are allowed, because the text editor (CodeMirror) needs them; inline scripts aren't (D40). The policy is in `src/mirador/policy.txt`, which the build reads too: a worker obeys the policy that came with its own file, and devices keep that file, so its name carries a checksum of the policy and changes with it (D63).
- **What is typed is saved when its field goes away**, whichever way that happens, also when the app goes into the background. Only Cancel gives it up.
- **Undo in the app** builds the reverse of a change from the values it carries, and sends it like any edit, so it works offline (D41).
- **The text editor is loaded when it is first needed**, and stored for offline use with the rest. If it can't be loaded, a plain text field takes its place.
- **Each part of a page is saved alone, against what it opened with.** If another device changes the same field meanwhile, saving leads to a question and not to an overwrite.
- **Start:** draw from the device's copy, then sync. No network before the first picture.
- All records are held in memory while the app runs. Lists, filters, "near me" and search work on them. A tree of children, visits per place and the like are computed, not stored.
- **Proposals in the lists** come from a second `Library` over the same records (`withProposals`), which only lists, search and the map get. Guesses, counts and everything else ask the collection, so they can't mistake a proposal for a place.
- **Search** runs on the device, over everything written, in any script and without regard to accents (R31). It looks for parts of words and needs no library (D37). The text prepared for it is kept per record, so an edit prepares only what changed.
- **The online map is OpenFreeMap, the default, or Protomaps** (D42, D64), chosen in Settings, straight from the service to the device. The pins are drawn at once, and the map comes under them. When the chosen service doesn't answer at the start, or gives no good tile for 10 seconds while tiles fail, the other one steps in, and Settings says so; the chosen one is tried again when the app comes back to the front. Each is described by one `OnlineMap` (`src/map/base.ts`: how it is loaded, and which source tells that it still answers), with its name and whether it needs a key in `src/core/online-map.ts`; the rest of the app never asks which one it is. Each service has its own style, because their data differs: OpenFreeMap's own (`liberty`, `dark`, `positron`), and Protomaps in the look of the mockup. Both get hill shading and height lines from Mapterhorn's height tiles, worked out on the device by `maplibre-contour`, in a worker of our own, so that they come from stored heights too, and dashed paths for walking. Names are drawn with the device's own fonts. The services see which parts of the map are looked at, and the app's address, but nothing about the places.
- **A tile is looked for in this order** (R76, D24): the kept areas on the device; what was seen online; the server, only for areas it is known to have; the internet, unless Settings says "Only stored maps". Where nothing is found, the answer is "not there", and MapLibre draws the nearest coarser tile (`sparse`), so there are no holes.
- **Nothing that is slow holds the map up.** The server gets 1.5 seconds, and after a failure five minutes of rest. The internet gets 4 seconds; then the coarser tile is shown, and the late one still replaces it. After failures it rests 10 seconds, up to a minute. Tiles that were drawn coarser are asked for again when the internet is back.
- **Which look is drawn without internet:** a kept area is drawn in OpenFreeMap's look, also with Protomaps chosen (D58), unless Protomaps' own seen tiles are there. It changes only when the present look has nothing at that spot.
- **Seen tiles are in an IndexedDB database of their own** (`mirador-map`), so that nothing about maps can harm the records (D75, D76). Kept areas are files in OPFS, read with the `pmtiles` library (BSD-3-Clause).
- **What the map shows of an area, and which border is highlighted,** is worked out in `src/core/land.ts` (D77); `src/map/borders/` turns it into the veil and the line. A country's border is in `countries.json`, which the app loads with the first map and stores with its other files. It also holds the frame of each country, worked out once (`src/core/mainland.ts`).
- **The file is made by `npm run borders`** from [Natural Earth](references.md#borders), at the version named in `scripts/borders.json`, which also holds our exceptions to its list of disputed areas (D79) and frames that it lacks. The app knows nothing about disputes: it draws what is in the file. To change something, edit that list, run `npm run borders -- SHEET.png`, look at the sheet of all countries, and deploy.
- **The Protomaps key** is in the server's settings (`MIRADOR_PROTOMAPS_KEY`, written by deploy from a private file), handed to signed-in devices by `GET /api/map`, and kept on each device, so that the map works with internet and without the server (D61). Without a key only OpenFreeMap is offered.
- **Places are looked up with Photon** (D65), straight from the device, so it works without the server. It is asked while somebody types, after a pause of 350 ms; a newer text cancels the older question, a refusal is tried once more, and answers are kept while the app is open. It gets the text and a position rounded to 0.1 degrees (about 10 km), which prefers what is near; for "what is here" it gets the exact spot. Opening the field of a place without a location sends that place's name. Nothing else about the places leaves the device.
- **Area and category are worked out on the device** by rules (`src/core/guess.ts`). What a category means is read from its name in one place (`src/core/kinds.ts`), for the guesses and for its icon: the first pattern that fits is its meaning, so "Attractions & theme parks" is no park. The order of the categories never matters. A present name counts before a former one (`otherNames`).
- **Order is a number between the neighbours** (`orderOps` in `src/sync/edits.ts`), so moving something mostly changes only that one record. Only where there is no room, or a neighbour has no position, the list is numbered anew. A category that is merged goes in one change with everything that has it, so one Undo brings it back; if another device still used it meanwhile, sync asks "Delete or keep?".
- **The profile of a route** (`src/ui/profile.tsx`) is an SVG of our own; `d3-scale` and `d3-shape` (ISC) make its axes and lines. The spot that is touched is in a small store (`src/ui/pointed.ts`) that the map reads by itself, so a moving finger doesn't draw the page again.
- **Dragging** is done by `@dnd-kit/react` (D70), in one component (`src/ui/order.tsx`). Between lists, as in a trip, `@dnd-kit/helpers` and `@dnd-kit/abstract` (MIT) help.
- **What follows from a trip's outline** (dates, countries, the date of a tick) is worked out in `src/core/trip.ts` and never stored; every change to a trip is made in `src/sync/trips.ts`. A trip and what is open in it stand in the address, `#/trips/trip/ID/stop/ID`.
- **Android's share menu** opens `/share?title=…&text=…&url=…` (`share_target` in `vite.config.ts`). The app takes the link and a likely name out of it (`src/core/shared.ts`), the same way as from what is pasted. It works offline too.
- **A field and the map share one small store** (`src/ui/picking.ts`): the results, the pin, and whether a spot is being picked. The field owns it; the map only tells it what was tapped.
- **North stays up** unless Settings sets the map free (R75). **My position** is shown after a tap on the map's button, which then follows it; a refusal only greys the button. "Near me" and "near a place" sort the places held in memory by distance.
- **IndexedDB can hang on iPhones** after long sleep, so every call has a time limit and the database is reopened, as in Rumbo.
- The app asks for persistent storage after the first sync.
- **Updates wait for a tap.** A new version downloads quietly, looked for when the app comes to the front and every hour.
- **Being offline is not an error.** The Settings button shows a small number when changes have waited for more than four seconds, and a dot when something needs an answer.

**Tests:** `npm test` runs the app's own sync code on several simulated devices against the real server, with random edits, lost answers and time offline, and checks that all devices end up equal and that every text ever typed can still be found. `npm run e2e` uses the built app in Chromium and WebKit, browses and edits on several sizes of screen, and saves pictures of every screen on every size of device in the three themes. The map services and the searches are played by the tests, which never ask the real ones; pictures come from a folder (`MIRADOR_PICTURE_SOURCE`).

## Command line and agents

`bin/mirador` talks to the API, so a change made there appears in the app at once: `serve`, `deploy`, `status`, `logs`, `list`, `show`, `add`, `edit`, `delete`, `apply` (a plan file, or a JSON list of operations), `upload`, `import`, `undo`, `history`, `changes`, `export`, `snapshot`, `backup`, `restore`, `device`. `bin/mirador --help` lists them. Places are named by path (`Norland/Lower Lakes/Old Mill`), by a unique name, or by id; a name may contain `/`. Every write takes `--dry-run` and `-m MESSAGE`.

**Its changes are authored `agent`** (D30), because agents are its main users; `--owner-asked` lifts the agent rule and `--author import` is for scripts.

**Plan files** are text files with a command per line and a place's fields below it, after Watchlist's `server/plan.py`: written by an agent, readable by the owner, tried with `--dry-run`, applied as one change and undone as one. The command line turns them into operations (`plan.py`), so the server knows nothing about them. How to write them is in [agent-places.md](agent-places.md).

**Imports** can be run again (`importing.py`, `POST /api/imports`). `bin/mirador import FILE` sends everything a source has, as records with a key made from note and name, and uploads the pictures that the server lacks. An id follows from its key. The server compares three values of each field: what the notes said last time, what they say now, and what the record holds.

| Since the last import | What happens |
|---|---|
| nothing changed in the notes | nothing, whatever the record says now |
| the notes changed, the record didn't | the record is updated |
| both changed | the record stays, and the difference is listed once |
| the record was deleted here | it stays deleted; what is new inside a deleted area goes one level up |
| the import was undone | it comes in again |
| it is gone from the notes | the record stays, and is listed |

**From Markdown notes to that file** (`scripts/vault/`, tried with invented notes in `tests/test_vault.py`):

| Script | Does |
|---|---|
| `notes.py` | reads a note with properties, and bullets in a longer note: name, where, text, details, links, pictures |
| `records.py` | puts them together after a short description in YAML, which says what each line is: its area, category, and what the line doesn't say by itself. The format is at the top of the file. Writes `import.json`, then runs the check |
| `check.py` | compares every line with the records made from it, and every record with its lines. So a lost line and an invented word are both found. What is left out on purpose stands in `leftovers.yaml`, with the reason |
| `missing.py` | looks up places without coordinates, in the same three. Somebody reads what was found and writes the choices in `picks.yaml`; then it makes the change, and a list of what is left (D81) |
| `copy_notes.py`, `coverage.py` | for many countries at once: copies the notes, or the lines of a note that belong to a country, into their folders; and proves that every line of the vault is in a record or in the leftovers |
| `facts.py`, `overture.py` | collect what Wikipedia, Wikidata and the dump of Wikivoyage say, and find places by name in the open data of Overture Maps. Made for bulk, unlike Nominatim and Photon, which refuse whoever asks for many hundred names (D117) |
| `google_places.py` | asks Google once about each place of a large import, only when the owner allows it, and keeps the answers. Counts all calls of the month and stops in time |
| `lookups.py` | the same through the server's own lookup, for places that have a position |
| `texts.py` | makes a dossier for each place out of all that was found, and one change out of the descriptions that were written from it |
| `borders.py` | the same for the borders and locations of towns and regions, with the choices in `borders.yaml` |
| `locate.py` | compares coordinates with Nominatim, Photon and Wikipedia. More than 300 m from all of them is doubtful; for walks and large parks that is normal |

The copied notes, the YAML and the results of a source stay together in `private/import/NAME/`. A changed line in the notes needs only a new copy and the same commands. The categories are a source of their own (`categories`), so that every country refers to the same ones.

The memory of the last import isn't part of the Git copy. After a rebuild from Git, an import only fills in what is empty and lists every other difference.

## Signing in

The server is reachable only on the private network, through its own Tailscale Service. On top of that, each device has a token (D27): `bin/mirador device add iPad` prints a code of six letters and digits, valid for 10 minutes and usable once; the app asks for it and keeps the token. The token comes back in a cookie too, for pictures. `/health` and `/api/pair` are the only open addresses; wrong codes are limited to 20 in ten minutes. The command line signs itself in on first use: it asks the root helper for a code (`deploy-mirador pair`) and keeps the token in `.mirador-token`. A restore keeps the devices signed in.

## Backups

| Copy | When | Where |
|---|---|---|
| Snapshot of the database (`VACUUM INTO`) | daily at 03:00 if something changed, at every start (the newest 5 kept), on request, and before a restore | on the server; 14 daily and 12 monthly ones are kept, the others never pruned |
| Git repository | nightly at 03:30 if something changed; a failure is tried again an hour later | a private GitHub repository (D28) |
| Every device | always | a full copy of the records |

The Git copy holds `records/<collection>/<id>.json`, one per record with the deleted ones, to restore from; `files/<checksum>`, the pictures and route files; and `areas/<name>.md`, one readable file per top-level area, for people. The server runs its own timetable, so no host scheduler is needed. A snapshot from the start of a new version is what an update can be rolled back to.

Restoring is one command, `bin/mirador restore NAME`: it saves the present database first, puts the snapshot in place and gives it a new `datasetId`. `restore --git DIR` builds a new database from the Git copy instead, also with a new `datasetId`. The steps, and moving to another server, are in [deploy/README.md](../deploy/README.md).

## What came from the other projects

| From | Taken | Left behind, and why |
|---|---|---|
| Calorie Logger | a full copy on each device, edits offline, ids made on the device, a counter as cursor, one round trip, deletion marks, `datasetId`, refusals one by one, derived values never stored | "the later edit wins" by clock: an edit could disappear without a word. PocketBase: Python does more here |
| Acervo | FastAPI and SQLite, snapshots with `VACUUM INTO`, the Git backup, stop and ask after a restore, state derived and not stored | refusing edits offline: needed here. Two hand-kept definitions of the records. One table and migration per collection |
| Rumbo | asking about a conflict with both versions on the screen, an attempt recorded before it is sent, time limits for IndexedDB, the foldable outline | GitHub as the server and merging text line by line: these are fields, not files. Merging long notes could come later if conflicts turn out to be common |
| Watchlist | one way in for every change, dry runs, plan files, the author of each change, order as fractions | versions of the whole catalogue: a history per place is worth more here |
| The offline map test | the map, its files, downloads in pieces | |

## Left to later sessions

- Proposed changes to existing places, as opposed to new ones: [session 20](../plans/20-proposed-changes.md), if use shows the need (D53).
