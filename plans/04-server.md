# Session 04: server, command line, deployment, backups

## Goal

A server that holds the data safely, deployed, with a command line to read and change it. No interface yet.

Covers: R58 (the basis), R64, R65, R66. Read: [../docs/data-model.md](../docs/data-model.md), [../docs/architecture.md](../docs/architecture.md), and the durability, backup and deployment rows in [../docs/references.md](../docs/references.md).

## Steps

- [ ] The record types in pydantic, starting from the draft in `private/samples/model.py`, and the TypeScript types generated from them. The draft lacks `routes`, `conflicts` and `settings`.
- [ ] The database: one generic table of records, changes with the values before and after, the dataset's id.
- [ ] `apply()`, the one way in for every change: checks, dry run, undo, history of a place, and the refusal of ratings, visits, rejecting and deleting by an agent.
- [ ] The API, and tests with invented records.
- [ ] `bin/mirador`: serve, deploy, status, logs, list, show, add, edit, undo, export.
- [ ] Deployment to the server with Docker, on its own port and private HTTPS address, without touching other apps. Note how to move it to another server.
- [ ] Daily copies of the database, a copy before each update, and the nightly push to a private Git repository, with pictures.
- [ ] The restore command: saves the present database first, and gives the restored one a new `datasetId`. Restore a backup once, for real, and write down how.

## Decide with Anton

Where the backup repository lives, and access to the server for the first deployment. How devices sign in.
