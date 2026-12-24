# Mirador: architecture

How Mirador is to be built. Designed on 2026-12-23 in session 02; nothing of it exists yet, apart from the offline map test. The records are in [data-model.md](data-model.md), the reasons in [decisions.md](decisions.md).

## Overview

```
 iPad, iPhone, Android, laptop                    the server (Docker)
┌──────────────────────────────┐             ┌────────────────────────────┐
│ the app (PWA)                │             │ FastAPI                    │
│  screens ── read ── records  │  one round  │  sync ─┐                   │
│     │              IndexedDB │ ◀─ trip ──▶ │  API ──┼─ apply() ─ SQLite │
│     └─ edit ─▶ waiting ──────│             │  CLI ──┘                   │
│  pictures, GPX, map areas    │ ◀─ files ── │  pictures, GPX, map areas  │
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

Expected layout: `src/mirador/` for the server and the command line, `web/` for the app, `deploy/`, `tests/`.

## Storage on the server

One SQLite file. The records are in one generic table; the rest is only on the server and never synced.

| Table | Holds |
|---|---|
| `records` | collection, id, revision, deleted, and the record itself as JSON |
| `changes` | every change: id, time, author, message, revision, and which change it undoes |
| `change_fields` | per change: collection, record, field, value before, value after |
| `dataset` | the dataset's id, the revision counter, the schema version |
| `files` | checksum, type, size, dimensions |
| `devices` | name, token, last seen |
| `imports` | which file, line and vault commit a record came from, and the values last imported |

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

**Who may write what:** the author is part of every change (`device:…`, `agent`, `import`). For `agent`, `apply` refuses ratings, visits, rejecting and deleting, unless the call says that Anton asked for it (D9). A rule in the code holds better than one in a guide.

## Sync

One request, `POST /api/sync`, sends what waits and brings what is new.

```
→ schemaVersion, datasetId, device, cursor,
  changes: [{id, at, message, ops: [{op, collection, id, fields: {note: {old, new}}, seen}]}]
← datasetId, cursor, records (everything newer than the cursor),
  results: [{id, status: applied | partly | refused, conflicts, reason}]
```

- **The cursor is a counter, not a clock.** The server numbers each change. A clock would miss a record written while a request is on its way.
- **Edits carry the old and the new value of each field**, never the whole record.
- **A change has its own id.** If the answer got lost and the device sends it again, the server returns the first result.
- **One bad change doesn't block the rest.** It is refused alone, stays on the device, and is shown.
- **When:** after an edit (with a short wait), when the app opens or gets focus, when the network returns, and every minute while visible. One at a time.
- **An edit and its place in the queue are one transaction** on the device. Pulled records never overwrite a value that still waits: the waiting value is shown on top.

### Merging

For each field in a change, the server compares its present value with the `old` one:

| Case | What happens |
|---|---|
| present value = `old` | the new value is stored |
| present value = `new` already | nothing to do |
| a list of ids or names: `categoryIds`, `alsoIn`, `otherNames`, `areaIds` | additions and removals from both sides are combined |
| `facts` | each fact is a field of its own |
| `position` | the later one to arrive wins. Order is never worth a question |
| anything else | **a conflict, for this field only** |

Links, visits, pictures, pages and trip items are records of their own, so adding some on two devices never conflicts. That is a reason for keeping them apart from the place.

### Conflicts

- The server keeps its present value and stores a `conflicts` record: the record, the field, both values, both devices, both times. The rest of the change is applied.
- Conflicts sync like other records. So **any device can show the question and answer it**, not only the one that caused it.
- The question shows both versions side by side (R38). Answers: this one, that one, or edit a combination. The answer is an ordinary change, and both versions stay in the history.
- Until then the place works normally, with a small sign.
- If the same device sends another edit of that field in the meantime, its side of the open question is updated. No second question.

**Deleting against editing.** A deletion says which revision the device had seen (`seen`). If somebody else has changed the record since, or an edit arrives for a deleted record, the record **stays visible** and the question is "delete or keep?". Adding something to a deleted area counts as an edit of the area.

**Two moves that would put areas inside each other** can't both apply. The second is a conflict on `parentId`.

### When the server is not the one the device knows

- **Another `datasetId`** means that the database was restored or replaced. The device stops syncing and asks. It shows how many changes wait and what it has that the server doesn't. Nothing is overwritten or sent by itself. Restoring a backup must therefore create a new `datasetId`, and the restore command does it.
- **Another schema version** means that the app is outdated. Sync waits for the update; reading and editing go on, and what waits is kept. This is needed only when a field is renamed or changes its meaning. A new optional field needs nothing: an old app sends only the fields it edited, so it can't wipe one it doesn't know.

## Files

- **Pictures and GPX files** are stored by their checksum, so the same file is stored once and never changes. A record names the file; the file travels separately, and may arrive later.
- **Pictures:** the server keeps the full size and makes smaller ones. Each device downloads the size that suits its screen for all pictures, so that they are there offline (R35). The full size is fetched when wanted.
- **A picture added offline** waits on the device with its record.
- **Map areas** aren't records and don't sync. The server offers a list of areas with sizes, and each device chooses. Files, pieces of 4 MB and checksums work as in the [offline map test](references.md#learned-from-the-offline-map-test).
- **A piece of map is looked for in this order** (R76, D24): on the device; on the server, if it can be reached; on the internet, from a public service, unless switched off. Otherwise the coarse overview stays. A server that doesn't answer must not slow the map down.

## The app

- **Start:** draw from the device's copy, then sync. No network before the first picture.
- All records are held in memory while the app runs. Lists, filters, "near me" and search work on them. A tree of children, visits per place and the like are computed, not stored.
- **Search** runs on the device, over names, notes, summaries, pages and links, in any script and without regard to accents (R31).
- **IndexedDB can hang on iPhones** after long sleep, so every call has a time limit and the database is reopened, as in Rumbo.
- The app asks for persistent storage after the first sync.
- **Updates wait for a tap.**

## Command line and agents

`bin/mirador` talks to the API, so a change made there appears in the app at once: `serve`, `deploy`, `status`, `list`, `show`, `add`, `edit`, `apply`, `undo`, `export`, `snapshot`, `restore`.

**Plan files** are text files with one command per line, after Watchlist's `server/plan.py`: written by an agent, readable by Anton, tried with `--dry-run`, applied as one change and undone as one. Places are named by path (`Norland/Lower Lakes/Old Mill`) or id.

**Imports** remember the values they wrote. When a note is imported again, a field changes only if it still has the imported value. What Anton edited in the app since then stays, and is listed.

## Backups

| Copy | When | Where |
|---|---|---|
| Snapshot of the database (`VACUUM INTO`) | daily if something changed, at every start, and before a restore | on the server; 14 daily and 12 monthly ones are kept |
| Git repository | nightly if something changed | a private repository elsewhere |
| Every device | always | a full copy of the records |

The Git copy holds one JSON file per record, to restore from; the pictures and GPX files; and one readable Markdown file per area, for people. A snapshot from the start of a new version is what an update can be rolled back to.

Restoring is one command: it saves the present database first, puts the snapshot in place and gives it a new `datasetId`.

## What came from the other projects

| From | Taken | Left behind, and why |
|---|---|---|
| Calorie Logger | a full copy on each device, edits offline, ids made on the device, a counter as cursor, one round trip, deletion marks, `datasetId`, refusals one by one, derived values never stored | "the later edit wins" by clock: an edit could disappear without a word. PocketBase: Python does more here |
| Acervo | FastAPI and SQLite, snapshots with `VACUUM INTO`, the Git backup, stop and ask after a restore, state derived and not stored | refusing edits offline: needed here. Two hand-kept definitions of the records. One table and migration per collection |
| Rumbo | asking about a conflict with both versions on the screen, an attempt recorded before it is sent, time limits for IndexedDB, the foldable outline | GitHub as the server and merging text line by line: these are fields, not files. Merging long notes could come later if conflicts turn out to be common |
| Watchlist | one way in for every change, dry runs, plan files, the author of each change, order as fractions | versions of the whole catalogue: a history per place is worth more here |
| The offline map test | the map, its files, downloads in pieces | |

## Left to later sessions

- How devices sign in, and the private address: session 04.
- Generated types and the shape of `conflicts` in detail: sessions 04 and 05.
- Proposed changes to existing places, as opposed to new ones: a stored plan that isn't applied yet. Sessions 08 and 11.
- Which search library: session 06.
