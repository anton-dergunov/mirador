# Session 08: agent access, and the UK as a trial import

## Goal

A coding agent can work with the data safely, and the UK notes are in the app, so that every later session has real content.

Covers: R58, R59, R67 to R73. **Agent access is built (2026-12-25); the import is what is left.** For it, read: "For the import" in [../docs/data-model.md](../docs/data-model.md#for-the-import), the table under "Imports" in [../docs/architecture.md](../docs/architecture.md#command-line-and-agents), [../docs/agent-places.md](../docs/agent-places.md), D51 in [../docs/decisions.md](../docs/decisions.md), `private/import/uk/README.md` with the names that don't belong in the repository, and the samples and `leftovers.md` in `private/samples/`.

## Built

- [x] Plan files with a dry run, one-step undo, and the agent as the author.
- [x] `edit` sends the values it has read, and `--seen` or `seen` in a plan refuses what has changed since.
- [x] Proposals, accepted or skipped in the app.
- [x] `docs/agent-places.md`.
- [x] Pictures: stored, served, and shown in lists, tiles and on the page.
- [x] `bin/mirador import FILE`, which can be run again: new notes come in, edits made in the app stay. Tested with invented notes.
- [x] Deployed on 2026-12-25, and the test data removed by restoring the empty database.
- [ ] Before the import, remove the invented area "Mirador test" with its two places. They were only there to try Accept and Skip: delete the two places first, then the area, each with `bin/mirador delete … --owner-asked`, whatever was tapped.

## The UK import

**Sources:** `United Kingdom.md`; the 100 notes in `Places`, `Outdoors/Walks` and `Outdoors/Trails` whose country is the UK; the four notes in `London`; the 86 pictures they show. The list of hiking trails and two notes on trails wait for session 14, the UK trip notes for 15.

- [ ] Copy them to `private/import/uk/` at a known commit of the vault, and record that commit.
- [ ] Scripts for the structured parts: properties, links, pictures. What is general goes to `scripts/vault/`, tested with invented notes; everything with real names stays in `private/`. `visited: true` becomes a visit without a date with `review` as its note; `rating` is carried over.
- [ ] An agent for the free text, as YAML in the short form of the samples. `private/samples/records/10-uk.yaml` has a part of it already, and `load.py` there expands it. Every entry names the note and lines it came from. The output is one JSON file for `bin/mirador import`: its form is at `cmd_import` in `src/mirador/cli.py`, and ids come from `record_id` in `importing.py`. The key is made from the note and the name, never from a line number.
- [ ] The 38 categories go in first, as a source of their own. They are saved from the app in `private/import/uk/categories.json`, because removing the test data removes them too. The samples call one group "Doing"; the app, and so the agreed list, calls it "Activities".
- [ ] The areas of D51, listed in the private README. Without coordinates, the words in the note decide between London and Around London; list the borderline cases.
- [ ] 18 notes aren't linked from `United Kingdom.md`. They are listed in `private/import/uk/README.md`. They go to the area where they lie.
- [ ] A place that stands twice in the notes is one record, with `alsoIn` where it has two areas (known cases in the same file). List all that were joined.
- [ ] The three York options are one trip with three options, as in the samples. One note has lists "Visited" and "Didn't visit yet": those are places inside it.
- [ ] Strip the star marks from the wildlife list. They become neither text nor ratings.
- [ ] Copy pictures as they are. Don't open or check them.
- [ ] Check locations by script, and list the doubtful ones: the vault's `geocode_places.py` compares Photon, Nominatim and Wikipedia, and more than 300 m apart is doubtful. Missing coordinates are only listed; filling them in is session 19.
- [ ] The check for lost content: every source line is in a record or on the list of leftovers. Compare each line with the records made from it; comparing with all words of the collection, as `private/samples/check.py` does, is too weak. Also the other way round: a record's text that isn't in its lines was invented.
- [ ] Dry run, Anton's answers, then the import.
- [ ] Show that it can be run again: edit one place in the app and one line in the copied notes.

## Decide with Anton, before anything is applied

The tree with its counts, the borderline cases, what was joined, the leftovers and the doubtful locations. Also the 44 vegan places that the notes give only as Instagram names: places of their own, or one long text (the suggestion).
