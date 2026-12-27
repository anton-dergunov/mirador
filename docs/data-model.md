# Mirador: data model

What the app stores. It was tried on about 740 lines of Anton's real notes on 2026-12-23, before any code: they became 892 records, with every line accounted for. The reasons for the main choices are in [decisions.md](decisions.md) (D13 to D21), and how the records are kept and synced is in [architecture.md](architecture.md). All examples here are invented.

## In short

- **One kind of record for everything that is somewhere, or could be:** a country, a region, a city, a cafe, a walk, a wish. They form a tree.
- **Only a name is required.** Everything else is optional, and nothing nags about what is missing.
- **What can be worked out isn't stored.** Whether I have been somewhere follows from the visits. Whether a trip is over follows from its dates.
- **My words and other text are separate fields.** Filling in details never touches what I wrote.

## The records

| Collection | One record is |
|---|---|
| `places` | a country, region, city, group of my own, sight, cafe, walk, trail, activity or idea |
| `categories` | one entry in the list of categories |
| `links` | one reference: a site, article, programme, reel or video |
| `pages` | one long text attached to a place or trip |
| `pictures` | one picture of a place, visit or trip |
| `routes` | one variant of a route, with its stages, for a place, visit or trip |
| `visits` | one time I was at a place |
| `trips` | one trip, planned or done |
| `tripItems` | one line in a trip's outline |
| `conflicts` | one question left by sync: two versions of the same field, or "delete or keep?" |
| `settings` | one setting shared by all devices |

**Every record** also has `id` (15 lowercase letters and digits, made by whoever creates it), `createdAt`, `editedAt`, `editedBy` (a device, an agent, an import), `deleted` and `revision` (given by the server). Records are never erased, only marked as deleted.

### Place

| Field | Meaning |
|---|---|
| `name` | my name for it, short and meaningful to me. The only required field |
| `otherNames` | official name, name in the local script, former name. Search finds them all |
| `parentId` | its home: the area it is listed in. Empty means top level |
| `alsoIn` | other areas that show it too |
| `categoryIds` | none, one or several. The first one groups it in lists |
| `state` | empty = in the collection; `proposed` = suggested by an agent; `rejected` = out of the way |
| `stateReason` | why it was rejected, or why it is proposed |
| `summary` | what it is, in a line or two. May be pasted, generated or looked up |
| `note` | what I think of it, Markdown. Only I write here |
| `rating` | see [Rating](#rating) |
| `locations` | a list, the main one first. Each has any of: `label` ("Old Town"), `address`, `lat` and `lon`, `precision` (exact, approximate), `source` |
| `border` | for a region or a town: its outline as `polygons`, longitude before latitude, and its `source`. Looked up, never typed. A country has none, because the app knows it by `countryCode` |
| `season` | `months` for filtering, `text` for the details ("peak in early July") |
| `duration` | how long it takes: `min`, `max`, in hours or days; `byModel` as for a fact |
| `distanceKm`, `ascentM` | what was typed for a walk, trail or other route. A route file has its own numbers, and what was typed wins in lists. In the parts of a route, `ascentM` is measured on the terrain and not taken from the file (D104) |
| `facts` | practical details by name: `opening`, `price`, `booking`, `access`, `transport`, `facilities`, or any other. Each has `text`, `source` and `checkedAt`, and `byModel` if a model read it on a page and nobody has edited or confirmed it since |
| `countryCode` | for a country: gives the flag, and the continent |
| `position` | order among its neighbours, in its home area. Without one it comes last |
| `alsoPositions` | the same for each area of `alsoIn`, by its id: every list has its own order (D68) |

- **Facts are text, not structured hours and prices.** Real entries read like "Fri to Sun, closed in snow" or "half price after four". Only what is filtered or added up has a structure: season, duration, distance.
- **Several locations** are for chains and for places with several entrances. A label is enough: "Old Town" without coordinates is already useful.
- **A note or a summary can mention another place** as a link, `[the museum](place:ID)`, for "combine it with". It survives a rename.

### Category

`name`, `group` (the broad group, which does the job of a "kind" in filters), `icon`, `position`, `otherNames`. Anton can add, rename, merge and reorder them in the app.

- **`otherNames`** holds the names it had, and those of categories merged into it. The rules that guess a new place's category and the command line still find it by them (D69).
- **`icon`** is the name of one of the icons in `web/src/ui/icons.tsx`. Without one, the name decides. A rename stores the icon that was shown, so it stays.
- **The broad groups are fixed**, because each has a colour of its own.

Four are built in, because the app treats them specially: **Country**, **Region**, **City or town**, and **Group**. A Group is only a heading of mine, such as "Further away": it is never on the map, never counted as a place and can't be visited.

The first list, made from the vault's own headings and category note. Agreed on 2026-12-24 and imported with the UK; changed since then in the app:

| Group | Categories |
|---|---|
| Areas | Country, Region, City or town, Group |
| Sights | Castles & palaces, Museums & galleries, Landmarks & views, Streets & old quarters, Temples & churches, Ruins & ancient sites, Villages, Attractions & theme parks |
| Nature | Gardens & parks, Landscapes & natural landmarks, Beaches, Wildlife & zoos |
| On the move | Walks, Trails, Cycling routes, Motorcycle routes, Car routes (both since session 12, D101), "Scenic trains, roads & boats" (one category) |
| Food & drink | Cafes, Coffee shops, Tea houses, Restaurants |
| Shopping | Markets, Shops |
| Going out | Theatres & shows, Cinemas, Concerts & clubs |
| Activities | Activities, Classes & workshops, Swimming & spas, Seasonal fields & picking, Experiences & festivals |
| Good for | Photography spots, Working or studying, Vegan |
| Staying | Places to stay |

The "Good for" group is mostly a second category: a coffee shop that is also good for working.

### Link, page, picture, route

- **Link:** `url`, `title`, `kind` (official, programme, article, video, social, map, booking, other), `note`, `position`, and the place or trip it belongs to. With a `categoryId` it is about one part of an area: an article on a city's coffee shops belongs to the city and appears above its coffee shops.
- **Page:** `title`, `body` (Markdown), and its place or trip. For a timetable, a packing list for one trip, visa rules, practical notes for a long trail.
- **Picture:** `file` (its checksum), `caption`, `source`, `credit`, `position` (the first is the cover), and its place, visit or trip. `keepSmall` says that a small one was looked at again and kept. A place has one picture: choosing another deletes this record and makes a new one, in one change. A place that is to have none has `noPicture`, so that it isn't asked for again (D83).
- **Route:** one variant, which is one way to do it (D97): `name` ("Eight stages"), `note`, `source`, `position` (the first is shown first), `parts`, and its place, visit or trip. Each of the `parts`, in order, is a stage or a detour: `file` (its checksum), `line` (which line in that file, counted from 0), `name`, `distanceKm`, `ascentM`, and `detour` for an extra that doesn't count in the length. A route in one piece has one part. What kind of route it is, is the category of its place.

```json
{"placeId": "…", "name": "Two days", "note": "The hut has to be booked", "source": "https://trails.example/tarn", "position": 1, "parts": [
  {"file": "89a8…", "name": "To the hut", "distanceKm": 15.2, "ascentM": 710},
  {"file": "17c2…", "name": "Over the pass", "distanceKm": 17.4, "ascentM": 690},
  {"file": "17c2…", "line": 1, "name": "By the lake", "distanceKm": 3.1, "detour": true}]}
```

### Visit

`placeId`, and optionally `date`, `note` and `tripId`. Photos are pictures that belong to the visit.

- **Visited = has a visit.** "I was there, no idea when" is a visit without a date. So one tap on "Visited" is enough, and there is no separate switch that could disagree with the log.

### Trip

`name`, `date` (a day or a span, may be approximate), `areaIds` (the places it is about, which show it on their pages), `note`, `outcome`.

- **Its state follows from the dates:** none = an idea or a plan; ahead = planned; around today = under way; past = done. `outcome` is only for what the dates can't say: `done` without a known date, or `dropped`.

**Trip items** are the trip's outline, nested as deep as needed. Each has a `kind`:

| Kind | Use | Fields |
|---|---|---|
| `option` | an alternative for the whole trip; one without anything in it is only a line, such as one of three places for lunch | `text` or `placeId` |
| `stop` | a town or base and its nights; what is seen from there stands in it | `placeId` or `text`, `nights`, `date`, `arrival`, `skipped` |
| `day` | a day or a span of days | `day`, `days` (how many, when more than one), `text` |
| `heading` | anything else that groups: "Evening", "Farther away" | `text` or `placeId` |
| `item` | a place, a line of text ("Leave home"), or both ("evening walk" at a place) | `placeId`, `text`, `done` |
| `todo` | a line of the checklist | `text`, `done` |

All of them can have a `note`, `time` and `timeEnd`, and `ifTime` for "if there is time".

- **A long journey is one trip made of stops** (D111). Its nights say when the next stop begins. A stop with a `date` of its own, such as a booked flight, starts the count anew. Countries, their dates and the length of the trip are worked out and never stored. Calculations are in [trip.ts](../web/src/core/trip.ts).
- **`arrival`** is the way to a stop: `by` (plane, train, bus, car, boat, bicycle, foot, other) and a word about it (`text`). **`skipped`** is a stop that was planned and not made: it stays, and its nights don't count.
- **Days are numbers, not dates.** They count from the start of their stop, or of the trip where there are no stops. So moving a stop moves its days, and an undated plan simply shows "Day 3". `days` took the place of `dayEnd`, so that two devices can't make a day that ends before it begins; `dayEnd` is still read, for the history before 27 December 2026.
- **Ticking a place in a trip creates the visit**, with the trip and a date: today while the trip is under way, otherwise the day's date or the span of the stop (D112). A place that has only a bare "Visited" gets the date and the trip on that visit, once the trip is over. Unticking removes the visit, and asks first if it has a note. Only a line of plain text keeps its own `done`.
- **A past trip doesn't make its places visited.** What was planned and not ticked stays as it is: a plan usually holds more than the trip did.
- **A place is never copied into a trip.** The item points to it, so an edit shows everywhere.

## Rules

**The tree**
- Anything can hold anything. A national park is a place and holds its sights; an activity such as "Lavender fields" holds the farms.
- Whatever has children opens as an area. A country that is one city simply holds its places directly.
- At the top level, countries come first, by continent. What is tied to no country ("Cruises") follows.
- An area shows its own children and those that are "also in" it. Counting and filtering look at everything below, each place once.
- A place can't be inside itself, at any distance.
- **Season is inherited:** a farm without its own season has that of "Lavender fields", its home or any area it is also in.
- Deleting an area asks what happens to what is in it. The usual answer: it moves one level up.

**Grouping** (R17): a list longer than the number in Settings groups itself by each place's first category. Shorter ones stay flat. Places without a category come last, without a label that calls them unfinished.

**States:** only places without a state appear in lists, on the map and in counts. Proposals and rejected places each have their own view. A rejected place keeps everything it had, and new proposals are compared with it by name and location.

### Rating

One rating: what I think of it now, whether I have been there or not. The history keeps earlier values.

Stored as 1 to 5, and shown as that many stars. Empty means "not rated yet", and is never read as low. One and two stars are for a place that turned out not to be for me.

The old notes use 5 and 4, which keep their meaning.

### Dates

Visits and trips use a small part of EDTF, the standard for uncertain dates. A date that doesn't exist, such as 30 February, is refused.

| Entered | Stored |
|---|---|
| 2015 | `2015` |
| about 2015 | `2015~` |
| summer 2015 | `2015-22` (21 spring, 22 summer, 23 autumn, 24 winter) |
| July 2015 | `2015-07` |
| 14 July 2015 | `2015-07-14` |
| 14 to 26 July 2015 | `2015-07-14/2015-07-26` |
| I don't remember | nothing |

They sort by their earliest possible day. A season is counted from March, June, September or December.

## Examples

Short form, without ids and the fields every record has. `parent` stands for `parentId`.

**A country with my own groups, and a place that is only a name**

```yaml
- {name: Norland, category: Country, countryCode: XX}
- {name: Capital & Nearby, category: Group, parent: Norland}
- {name: Lower Lakes, category: Region, parent: Norland, duration: 3-4 days, note: Best by car.}
- {name: The Tin Museum, parent: Capital & Nearby}
```

**A place with everything**

```yaml
name: Harbour Castle
otherNames: [Slottet ved Havnen]
parent: Capital & Nearby
categories: [Castles & palaces, Gardens & parks]
summary: Sea fort of 1540 with a walled garden.
note: Go for the garden, not the rooms. Combine with [the Tin Museum](place:…).
rating: 5
locations: [{lat: 60.1, lon: 5.2, precision: exact, source: OpenStreetMap}]
duration: {min: 2, max: 3, unit: h}
facts:
  opening: {text: "Tue to Sun, 10 to 17", source: "https://…", checkedAt: 2026-12}
  price: {text: "12 EUR, garden free"}
```

**A season, and one farm in two lists**

```yaml
- {name: Lavender fields, category: Seasonal fields & picking, season: {months: [6, 7], text: peak in early July}}
- {name: Sunflower fields, category: Seasonal fields & picking, season: {months: [8]}}
- {name: Hill Farm, parent: Lavender fields, alsoIn: [Sunflower fields]}      # in season June to August
```

**A trail through three countries, and a wish without a place**

```yaml
- {name: Three Passes Trail, parent: Norland, alsoIn: [Osterland, Westmark], category: Trails, distanceKm: 140, duration: 9-11 days}
- {name: "Cruise to the far south", category: "Scenic trains, roads & boats"}      # no parent: top level
```

**Visits**

```yaml
- {place: Harbour Castle}                                           # visited, no idea when
- {place: Harbour Castle, date: 2015-22~, note: With the garden in bloom.}
- {place: The Tin Museum, date: 2026-05-02, trip: Capital weekend}
```

**An undated trip with alternatives**

```yaml
trip: {name: Lower Lakes, areas: [Lower Lakes]}
items:
- option: Two days, by train
  items: [Old Mill, Lake steamer, evening ghost walk]               # the last one is only text
- option: Five days, by car
  note: Hire the car on arrival.
  items:
  - {day: 1-2, items: [Old Mill, Lake steamer]}
  - {day: 3, items: [Upper Falls, {item: Glass Village, ifTime: true}]}
  - {stop: Fishing Village, nights: 2}
```

**A journey through two countries**

```yaml
trip: {name: North and west, date: 2027-01-13/2027-01-27}
items:
- stop: Capital
  nights: 4
  items: [Harbour Castle, {item: The Tin Museum, ifTime: true}, a boat on the river]
- stop: Lower Lakes
  nights: 3
  arrival: {by: train, text: in the morning}
  items:
  - {day: 1-2, items: [Old Mill, Lake steamer]}                     # of this stop
- {stop: Glass Village, date: 2027-01-20, arrival: {by: plane}}      # the flight is booked, so the date is fixed
- {todo: Money and the exchange rate}
```

**A timed day**

```yaml
trip: {name: Day in Seaport, date: 2024-06-09}
items:
- {item: Leave home, time: 06:55}
- {item: Walking tour, time: 10:30, timeEnd: 12:30}
- heading: Lunch
  items: [{option: Green Fork}, {option: Harbour Kitchen}]
- {item: Baths, time: 18:00, timeEnd: 20:00}
```

## What the samples changed

The first draft came from the requirements and Anton's answers. Writing real notes as records changed these points:

- **`locations` became a list**, for chains such as a cafe in four districts, and a label alone is valid.
- **`officialName` became `otherNames`**, because places have a local-script name, a former name and an "also known as".
- **Links can be about one category of an area**, because references stand under each section of a long note.
- **`nights`**, because journeys are planned as bases ("seven nights here, two there"). Since session 13 a base is a kind of its own, `stop`.
- **Options at any level**, because a single lunch has three candidates.
- **`timeEnd`**, for visits with an entry slot and for journeys.
- **Season is inherited** from the area that has it.

Settings in use: `checklist` and `countryTopics`, both lists of texts for "Before you go" (D114), beside those of the map and the lookup.

Not tried, because the notes have no example: `routes` (there is no GPX file in the vault), `conflicts` and `settings`. Session 04 added them to the model: a route belongs to a place, a visit or a trip, like a picture; a setting has a `key` and a `value`, one per key, and its id is made from the key, so that two devices creating the same setting offline make one record; a conflict (as built in session 05) names the record and the field, its kind (`field` or `delete`), and holds two sides, `present` and `other`, each with value, author and time.

## For the import

- A tick in a country note, or a place under "Visited", becomes a visit without a date. An old `review` becomes that visit's note.
- A bullet's text becomes the `summary`, unless it is clearly Anton's own thought. When in doubt: `summary`.
- "Worth it? Yes" and stars in generated text are not ratings.
- **A place in a past trip is not a visit.** Anton plans more than gets done, to have options (said on 2026-12-23). Only a tick, a "Visited" list or Anton's word makes a visit.
- **A town is an area** (City or town), so it isn't counted as a place and has no pin of its own, even with nothing in it. A village is a place.
- **A place that stands in two lists** is one record with the texts of both, one below the other, and `alsoIn` where the lists are two areas.
- **Checking for lost text by single words is a good first test**: on the samples it found four lines that had been forgotten. It is too weak alone, because a common word may stand in another record. So the import compares each line with the records made from it ([how](architecture.md#command-line-and-agents)).

## Requirements covered

| Requirement | Where |
|---|---|
| R4 my own names | `name`, `otherNames` |
| R5 my own note | `note`, apart from `summary` |
| R8 one kind of record | `places` |
| R9 flexible areas, R10 London like the rest | the tree, and the Group category |
| R11 introductions and notes | `summary`, `note` and `pages`, on any area |
| R12 references | `links`, for a whole area or one category in it |
| R13 long plans | `pages` |
| R14 kinds of entries, R17 categories | `categories` with broad groups |
| R15 venues | links of kind `programme` |
| R16 no single location, season | `locations` is optional; `season`, inherited |
| R18 structured details | `facts`, `locations`, `links` |
| R19 several countries | `parentId` and `alsoIn` |
| R20 rating | `rating`, from 1 to 5 |
| R22 visited, and when | `visits`, with or without a date |
| R23 rejected | `state: rejected` |
| R24 how long it takes | `duration` |
| R50 visit log | `visits`, with pictures and an optional trip |
| R51 trips of every size and state | `trips`; the state follows from dates; `tripItems` of kind `stop` |
| R53 alternatives | `tripItems` of kind `option` |
| R54 trail, and a trip on it | a trail is a place, a trip points to it |
| R74 trip notes as input | three of them were among the samples |
