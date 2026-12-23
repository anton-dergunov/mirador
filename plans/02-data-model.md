# Session 02: data model and architecture

## Goal

Settle the records and the technical design, by trying them on real notes before any code depends on them. The model must stay flexible: Anton doesn't want to be forced to fill in or classify everything.

Covers: R4, R5, R8 to R20, R22 to R24, R50, R51, R53, R54, R74. Read: the requirements, [../docs/decisions.md](../docs/decisions.md), and the sync and durability documents listed in [../docs/references.md](../docs/references.md).

## Samples to try it on

From the Obsidian vault, `60 Travel/`; copies go in `private/samples/`, never in the repository.

- London and nearby: many places, categories, venues, seasonal activities, references per section.
- Buenos Aires: a long list with ticks, walks grouped by theme.
- Macau: a country that is one place.
- York and Cornwall: alternatives by number of days; sub-regions with their own lists.
- Banff: a destination whose sights are sections of one note.
- Tour du Mont Blanc: several countries, long practical notes.
- The Flam Railway: a timetable to follow.
- Three trips of different sizes from `Trips/`.
- The unsorted ideas: wishes that are not places yet ("cruises: Antarctica").

## Steps

- [ ] Write the samples as records by hand, and note where the model doesn't fit.
- [ ] Settle the questions below with Anton, with examples side by side.
- [ ] Write `docs/data-model.md`: the records, their fields, and the samples as invented equivalents.
- [ ] Write `docs/architecture.md`: the server, the app, sync, pictures and other files, map areas, backups, the command line. Settle the stack (P1).
- [ ] Update the later briefs where the design changes them.

## Decide with Anton

- **One rating or two:** how much I want to go, and how good it was.
- **The rating scale**, with room for negative.
- **Kinds and categories:** two things or one? The first list of categories: start from the vault's `Travel places categories` and the headings of the United Kingdom note.
- **Areas:** are a country, a region and a city the same kind of record as a place, only holding others? Can a place such as Banff hold its sights?
- **Several countries:** one main area plus others, or all equal?
- **Rejected:** a state of a place, or a separate list?
- **Visits:** how to store approximate dates ("summer 2015").
- **Trips:** how alternatives and days are stored, and whether an undated plan is simply a trip without dates.

Settle without asking, and explain in the document: ids made on the device, what counts as a conflict (a field or a whole record), deletion marks, how versions are kept, and where an imported record came from (file and line).
