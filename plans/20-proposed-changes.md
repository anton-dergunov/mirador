# Session 20: proposed changes to places that are there

**Only if use shows the need** (D53). Do the switch for proposed places first ([11](11-filling-in-details.md)), let agents work with it, and ask Anton.

## Goal

An agent's change to a place in the collection, such as a better description, waits until Anton accepts it, field by field.

Covers: R58. Read: D48, D53 in [../docs/decisions.md](../docs/decisions.md), and "Conflicts" in [../docs/architecture.md](../docs/architecture.md#conflicts).

## How it is now

- A proposal is a place with `state: proposed`: the whole record, never one field of a record that is there.
- What an agent changes on an existing place is saved at once, with its author in the history, and can be undone. Ratings, visits, deleting and accepting need Anton's yes.

## The idea

An addition, not a rewrite: places, sync and the proposals of new places stay as they are.

- [ ] A new kind of record, `suggestions`: the record and the field it is about, the value proposed, the value it was decided on, the reason, the author. It syncs like any other, so it can be decided on any device, also offline.
- [ ] Not the `conflicts` records, although they look alike. A conflict has two versions that both were somebody's edit, and it asks for attention. A suggestion can wait for weeks.
- [ ] In a plan file, `suggest "Norland/Harbour Castle"` with fields below it, like `edit`. A new link, picture or page for a place needs the same.
- [ ] "Only proposals" also lists the places that have suggestions. On the page the old and the new text stand side by side, with the differences marked, as in `web/src/ui/question.tsx`, and Accept, Skip and, for texts, Edit.
- [ ] If the field has changed since, both are shown and nothing is overwritten. If it has the proposed value already, the suggestion closes by itself.
- [ ] What was skipped is remembered, so that the same value isn't suggested again.

## Decide with Anton

Whether an agent then still may edit directly where a fact was only missing, or always suggests.
