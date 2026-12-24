# Session 05: installable app and sync

## Goal

Mirador installed on every device, holding all the data, and safe to edit offline. The interface can be plain here.

Covers: R35, R37, R38, R63, R65, R77. Read: "Sync" and "The app" in [../docs/architecture.md](../docs/architecture.md), Calorie Logger's sync document and Rumbo's conflict code, both listed in [../docs/references.md](../docs/references.md).

## Steps

- [x] The app's frame in the chosen design, with the Lookout icon (D26; `prototype/public/icon.svg`, and `prototype/e2e/icons.mjs` draws the PNG files), installable on iPhone, iPad and Android; updates wait for a tap.
- [x] A full copy of the data on the device; every read comes from it.
- [x] Changes made offline wait on the device and are sent later. What is waiting is visible.
- [x] Merging field by field on the server, in `apply()`: lists combined, order never asked about, a conflict only for the field in question.
- [x] A real conflict shows both versions and asks which to keep, on any device, in one screen for every kind of field ("Still to design" in [../docs/design.md](../docs/design.md)). Neither is lost, whichever is chosen.
- [x] Tests for the difficult cases: long offline periods, edits on two devices, a deletion against an edit, two moves that would put areas inside each other, an answer that got lost, a second edit while a question is open, a restored server, an outdated app.

## Check on the devices

All steps are built, tested and deployed. The live database holds four invented places for this check. What is left:

- [ ] Install and sign in on two devices: `bin/mirador device add NAME`, once for each.
- [ ] Airplane mode on both, change the note of Harbour Castle differently on each, reconnect, answer the question on either.
- [ ] Internet, but the server can't be reached (R77): switch Tailscale off. The app opens and works without delays or error messages, and syncs when Tailscale is back.
- [ ] Restore the empty database, which also tests the question about a restored server and removes the invented places: `bin/mirador restore mirador-20261224T104913Z-manual-s1.db`, then choose "Use the server's version" on each device.
- [ ] Then delete this brief and mark 05 done in the index.
