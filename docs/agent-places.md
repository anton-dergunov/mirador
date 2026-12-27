# Working with the places: a guide for agents

How a coding agent reads and changes the collection through `bin/mirador`. Read it before proposing places, filling in details, or any other change to the records. What the fields mean is in [data-model.md](data-model.md); how it works inside is in [architecture.md](architecture.md#command-line-and-agents).

Every command goes through the server, so the app on every device shows a change within a minute.

## Rules

1. **The selection is the owner's.** Propose places; never add, accept, reject, merge away or delete one. The server refuses it (`needs_owner`).
2. **Never set a rating or a visit.** Not from a text that says "worth it", not from stars in an article, not from a place standing in a past trip.
3. **Don't write in `note`.** It holds the owner's own words. What you found goes into `summary`, facts, locations and links.
4. **`--owner-asked` means that the owner said yes to exactly this.** It is recorded with the change. When in doubt, ask.
5. **As long as useful.** The summary says in one or two lines what it is. What needs more room, such as [a trail's guide](#guides), is a page of its own. Don't pad a thin entry only to make it look complete: a name alone is fine, and a missing rating only means "not rated yet".
6. **Say why** a place is proposed (`because`), and where a fact is from (`source`).
7. **Bring every value yourself.** The server writes a plan exactly as it is and looks nothing up, neither when it is applied nor when the owner accepts a place.
8. **Leave Google's API alone unless the owner asks for it.** Its free calls are few and meant for the app. Use the place's own site and OpenStreetMap. If the owner does ask, agents and experiments have 50 calls a month together, each written into `private/google-calls.md` before it is made. Never use the app's lookup (`/api/lookup`) for a round of places: it spends the app's share.
9. **"Getting there" (`fact transport`) is by train, bus or on foot:** the nearest station or stop, and the walk from it. No driving times, roads or parking, and no travel time from a starting point that you assume. For a trail, only the place where it starts.

## Reading

```sh
bin/mirador list                              # the top level
bin/mirador list "Norland" --tree             # everything below an area, with ids
bin/mirador list --proposed                   # what waits for a decision; --rejected: what was turned down
bin/mirador show "Norland/Harbour Castle"     # one place, with links, visits and what is inside
bin/mirador export -o /tmp/mirador.json       # everything as JSON, for a script
bin/mirador history "Harbour Castle"          # who changed what
```

Look at the rejected places before proposing: they aren't wanted again. `list` and `show` end with the revision they read, such as `(revision 412)`. Keep it for the next step.

## Changing: plan files

A plan is a text file that can be read before it is applied. It is one change: applied whole or not at all, and undone with one command.

```
# Mills around the Lower Lakes, from the article on example.org
seen 412

propose "Norland/Lower Lakes/Old Mill" [Museums & galleries | Landmarks & views]
    because: the only one in the article that still works
    summary: Working mill of 1780, with a cafe.
    at: 60.1, 5.2 (OpenStreetMap)
    link: https://example.org/mill Old Mill (official)
    link: https://example.org/article Ten mills by the water (article)
    fact opening: Tue to Sun, 10 to 17
    source opening: https://example.org/mill

edit "Norland/Harbour Castle"
    season: 5-9; the garden is best in June

move "Norland/The Tin Museum" "Norland/Capital & Nearby"
```

```sh
bin/mirador apply mills.txt --dry-run                  # what would change, nothing written
bin/mirador apply mills.txt -m "Mills by the lakes"    # prints the change's id
bin/mirador undo CHANGE
```

- **Paths** stand in double quotes. A unique name or an id works as well. A line can use what a line above it made, so propose a new area first, then the places in it.
- **`[…]`** holds the categories, the main one first, with `|` between them. They have to exist. A former name of a category works too.
- **`edit`** changes only the fields given. A field with nothing after the colon is cleared. A fact or a link is added to those that are there.
- **A text goes on** in lines that are indented deeper than its field.
- **A place that seems to be there already** is refused: the same name in the same country, or less than 150 m away, whether in the collection, proposed or rejected. If it really is another one, say so with `distinct: why`.
- **All fields** are listed at the top of [plan.py](../src/mirador/plan.py). For anything else, such as a page or a trip, write an operation as JSON on a line of its own. A trip's lines are `tripItems`, described in [data-model.md](data-model.md#trip). Never tick them: a tick is a visit.
- **One subject per plan**, so that each can be undone alone.

For a single field, `bin/mirador edit "Harbour Castle" "summary=Sea fort of 1540." --seen 412` does the same.

## Locations and borders

- **Look at what a search found before writing it.** The first result can be a street of that name, another branch of a chain, or a district around the town. Two services that agree are no proof: most of them read OpenStreetMap (D81).
- **For many places at once,** `scripts/vault/missing.py` looks up those without coordinates, and `scripts/vault/borders.py` the borders of towns and regions. Both write a list to be read, and a change for `bin/mirador apply`. How to use them is at the top of each.
- **A moor, a river or a walk** is `approximate`. What stands for several places, such as "Secret bars", gets no location.
- **`border`** is only for a region or a town, and only where the official one is what the owner means. A group of the owner's own has none.

## When somebody else edits meanwhile

`seen` says which revision the plan was written against. If one of the fields it changes has another value now, the whole plan is refused as `stale`, and nothing is overwritten. Other fields, and other facts of the same place, don't matter. Without `seen`, only edits made in the very moment of applying are noticed, so always give it.

After a refusal, read again and decide anew. Never just raise the number.

| Code | What to do |
|---|---|
| `stale` (exit code 3) | read the place again; the field, its present value and who changed it are in the message |
| `needs_owner` | ask; use `--owner-asked` only after a yes |
| `not_found`, `deleted`, `exists` | check the path or id; the record is gone, deleted, or there already |
| `still_holds`, `loop` | move what is inside first; nothing can be inside itself |
| `invalid` | correct the value named in the message |
| `nothing_to_change` | it is so already |

A refusal of a plan names its line.

## What happens to proposals

They wait in the app, left out of lists and search until the owner asks to see them: alone or among the others, each in the area and group where it would stand. So put a place into the area it belongs to. **Accept** takes a place into the collection, with proposed areas above it. **Skip** keeps it as rejected, so that it isn't proposed again. Changes to places that are there already can't be proposed yet: make them only where the owner asked for them, or where a fact was missing.

## Routes

```sh
bin/mirador route "Norland/Tarn Way" day-1.gpx day-2.gpx --name "Two days" --dry-run
```

It reads GPX, KML and KMZ files, says what they are together, and with a dry run sends nothing. Files that follow each other become the stages of one variant; what is another way to do the same becomes a variant of its own. `--as stages` or `--as variants` settles it where the guess is wrong, and `--name` names a single variant. A place without a location gets the start of the route. Call it again for one more variant. Climb is measured on the terrain, whatever the file says; it needs the internet, and without it the file's own heights are used.

The kind of route is the place's category: Walks, Trails, Cycling routes, Motorcycle routes, Car routes. A walk without a file is normal. Files come from other people, so say where each is from (`source` of the route, filled in from the file when it says so). Good places to look are the walk's own site, the Saturday Walkers' Club, and the route relations of OpenStreetMap. Add a file only if it is the walk that the place describes, and look at the line on the map first. A closure or a detour goes into the route's `note`.

## Guides

A guide is a page of the place, with position 1 so that it is the first one. It stands open on the page. Divide it with `##` headings: with three or more, their names stand above it to jump to. Plan files have no command for a page: create or update the `pages` record as JSON, on a line of its own.

**Write one only when the owner asks for it** (D109), not for every trail: each costs model use. It isn't kept up to date, but carries its date. There are two kinds:

- **An overview** is the normal one. It answers "should I go there?" in about 300 to 700 words, less for a day walk. Its sections: *In short* (length, days, season, how strenuous and compared with what), *Why go* (what makes it special, what to see and experience, what not to miss), *When to go*, *How many days* with the options, *Good to know*, *Links*.
- **A detailed guide** is for a trail that the owner is really planning. The overview comes first, then what to bring, where to sleep, food with shops and water, money, shorter ways and exits. 2,500 words are the most.

**For both:**

- **The first line, in italics, says who wrote it,** when, and from what: *Written by Claude on 27 December 2026, from the web and my old note.* (D110)
- **A claim that matters has its link right there,** above all a ban, a danger, a closure or a date, in *In short* too. Say what is new this year, and what couldn't be found out.
- **Only what is particular to the place.** Name what people insist on there, such as midges, missing water or clothes for two climates. Leave out the obvious, training plans, and times and prices of getting there, which go stale; the start point is enough. What the owner has, eats and prefers is in `private/owner.md`: read it first.
- **Work the owner's old note in** without saying "your note". Where it matters that something is old: "(my old note, about 2019)". What is out of date is left out, or corrected.
- **All links stand in one list at the end,** those of the note and the new ones. A title stays in its language if the owner reads it; for others, add an English translation. Say if a page couldn't be opened, and link a saved copy of a page that is gone.
- **Route files:** for an overview, the length and climb on the page are enough. For a detailed guide, look into them when something depends on it: a doubt, sources that disagree, or beds and stages that have to fit the line. Say what it would bring and suggest it, and do it when the owner agrees or is discussing the trail in detail. If the place has several routes, say how they differ.

**The owner edits guides freely,** without marks in the text, and may add to the first line what was changed. Before changing a guide, read it as it is now and look at its `editedBy`. If that is the owner, that wording and those deletions stay, and a rewrite needs a yes. The owner's own words about a place belong in its `note`, which rule 3 protects.

## Before a trip

What to know about a country is shown in every trip that goes there, under "Before you go". A topic is a detail of the country with that name (`facts`), or a page of the country with that title when it needs more room. The names are in the setting `countryTopics`; without it they are Visa, SIM card, Money, Getting around, Taxi, From the airport, Avoiding smoke, Phrases.

- **Write it when the owner asks,** for a country that a trip is planned to. Rules and prices go stale: give each its source, `checkedAt` and `byModel: true`.
- **Visa:** for each of the owner's passports, from the government's own site. Say so if only unofficial sources were found.
- **Short:** what to do, then a number or two. What is particular to the country, not what holds everywhere.
- **What the sources disagree about** is said. A number that can't be confirmed is left out.

**Avoiding smoke** is a page, and one of the most important. It is a list of steps, not a text about the law:

1. *In short:* what "non-smoking" is worth there, and what helps most.
2. *Choosing a hotel:* what kind keeps to it, which words to look for in reviews, also in the local language, what to ask before paying, which room to ask for.
3. *On arrival:* what to check before unpacking, and what to say and do.
4. *Eating and cafes,* and *On the way:* where smoke is to be expected, and where it is truly banned, trains and airports included.
5. *Your rights:* the rule, whether it is kept, and who can be asked for help.
6. *To show:* a few sentences in the local language, with the note that no native speaker has checked them.
7. *Not found out.*

Say what comes from a source, with its link, and what is only a conclusion. Vietnam is the example. After a journey, ask what helped, and put it into this list.

## Pictures

`bin/mirador upload FILE` stores a picture and prints its checksum. A `pictures` record with that checksum as `file` and a `placeId` shows it on the place. Pictures already in the collection were chosen by the owner: never replace one without asking. `noPicture: true` on a place means that the owner wants none there: don't add one. Large pictures aren't needed, because devices show at most 800 pixels.
