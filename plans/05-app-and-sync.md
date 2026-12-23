# Session 05: installable app and sync

## Goal

Mirador installed on every device, holding all the data, and safe to edit offline. The interface can be plain here.

Covers: R35, R37, R38, R63, R65. Read: Calorie Logger's sync document and Rumbo's conflict code, both listed in [../docs/references.md](../docs/references.md).

## Steps

- [ ] The app's frame in the chosen design, installable on iPhone, iPad and Android; updates wait for a tap.
- [ ] A full copy of the data on the device; every read comes from it.
- [ ] Changes made offline wait on the device and are sent later. What is waiting is visible.
- [ ] A real conflict shows both versions and asks which to keep. Neither is lost, whichever is chosen.
- [ ] Tests for the difficult cases: long offline periods, edits on two devices, a deletion against an edit, a restored server.

## Check on the devices

Airplane mode, edit on two devices, reconnect, answer the question.
