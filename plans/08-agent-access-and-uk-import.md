# Session 08: agent access, and the UK as a trial import

## Goal

A coding agent can work with the data safely, and the UK notes are in the app, so that every later session has real content. Probably two sessions.

Covers: R58, R59, R67 to R73. Read: "For the import" in [../docs/data-model.md](../docs/data-model.md#for-the-import), "Command line and agents" in [../docs/architecture.md](../docs/architecture.md), the samples and `leftovers.md` in `private/samples/`, and Watchlist's plan files and its guide for agents, listed in [../docs/references.md](../docs/references.md).

## First: remove the test data of session 06

The live database holds 888 records from the mockup (461 places, without pictures), loaded as one change so that browsing could be tried. They are not the import. Agree the list of categories first if it helps to see it in the app, then remove them: `bin/mirador undo ir9japkh6weqwhu --author import --anton-asked`. If they were edited meanwhile, the undo leaves the edited fields alone and says so; then restore the empty database instead: `bin/mirador restore mirador-20261224T180044Z-manual-s1.db`, and choose "Use the server's version" on each device. Ask Anton before either whether anything typed since then should be kept.

## Steps

**Agent access**
- [ ] Plan files: add, change and move places in a readable text file, with a dry run, one-step undo, and the agent named as the author.
- [ ] `bin/mirador edit` sends the `old` values it has read, so that an edit made meanwhile refuses it (`stale`) and isn't overwritten. So far only `apply` with a file can do that.
- [ ] Proposals: suggested places are marked as such, and Anton accepts or skips them in the app.
- [ ] `docs/agent-places.md`, with the rules from `AGENT-GUIDE.md`: never set ratings or visits, never remove or reject a place.

**Trial import: the UK**
- [ ] Copy the notes at a known commit of the vault, and record that commit.
- [ ] Scripts for the structured parts (properties, links, pictures); an agent for the free text. Existing `visited`, `rating` and `review` values are carried over, because they are Anton's: a visit without a date, with the review as its note.
- [ ] Merge the London notes in.
- [ ] Strip the star marks from the wildlife list. They become neither text nor ratings.
- [ ] Copy pictures as they are. Don't open or check them.
- [ ] Check locations by script, and list the doubtful ones.
- [ ] The check for lost content: every source line is in a record or on the list of leftovers. Compare each line with the records made from it; comparing with all words of the collection, as `private/samples/check.py` does, is too weak.
- [ ] Show that the import can be run again after the notes have changed, without duplicates and without undoing edits made in the app.

## Decide with Anton

The areas for the UK and the list of categories, before anything is applied; then the leftovers and the doubtful locations.
