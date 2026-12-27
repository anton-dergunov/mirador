# Mirador: requirements

What the app must do, as Anton described it on 2026-12-23. "I" and "my" mean Anton. Each requirement names the sessions that build it ([../plans/README.md](../plans/README.md)); "all" means it holds in every session.

- **Numbers are stable.** A new requirement takes the next free number, wherever it stands on the page.
- *(proposed)* marks an idea that came from the agent, not from me. It can be dropped freely.
- *(later)* and *(low priority)* mean exactly that. They are wanted or welcome, and never bans. What is really ruled out is under [Ruled out](#ruled-out).
- Status: built so far: the server, its command line and backups (session 04), the installable app with offline edits and sync (session 05), browsing (session 06), editing in place (session 07), plan files, proposals, pictures, repeatable imports and the UK's places (session 08), the online map with its settings, my position and what is near (session 09), finding and locating places (session 19), the order of lists, the categories and links as a start (session 23), choosing pictures (session 10), looking up details and reading pasted links (session 11), routes with their variants and stages (session 12), the page of a trail for planning (session 25), and trips with their stops, ticks and preparation (session 13). Mark a row ✅ or ◐ after its text when that changes.

## Purpose

| # | Requirement | Sessions |
|---|---|---|
| R1 | A personal, curated selection of places kept for years, not a catalogue of everything. It holds places I may visit, places I have visited, and places I only want to look up out of curiosity, even if I never go | all |
| R2 | **Every place is there because I picked it.** Some descriptions were pasted or generated, but never the choice of place. What I didn't like was never added, or was deleted. A missing rating means "not rated yet", never "unselected" or "unimportant" | all |
| R3 | A name and a location are enough for an entry, and thin notes are fine and not a problem to solve. Where there is more to say, a text is as long as it needs to be (changed on 2026-12-27: a rule against long texts was dropped, D95) | all |
| R4 | My own names for places, short and meaningful to me, even where the official name differs ✅ | 02, 07, 14 |
| R5 | My own note on a place: what I think of it, why it is interesting, best season, what to combine it with ✅ | 02, 07 |
| R6 | Built around my workflow and owned by me, for one user. The code may be public; the data is private and is never shared | all |
| R7 | General travel guidance (packing, gear, hints) stays in Obsidian. An extra copy of Mirador's data there isn't needed, but would be fine | 14 |

## Places and areas

| # | Requirement | Sessions |
|---|---|---|
| R8 | One kind of record for a place, whether it has only a name or full details. No question of whether something "deserves" its own entry | 02 |
| R9 | A country splits flexibly into regions, cities, or my own practical groups ("London & Nearby", "Further Afield"), and only into those that interest me. A country that is in effect one city (Macau, Hong Kong) needs no levels ✅ | 02, 06 |
| R10 | London and the UK work like everywhere else, only in more detail. There is no separate London section: its cafes, restaurants and study places are merged in | 02, 14 |
| R11 | Every country, region and place can have an introduction and free formatted notes, lists included. For a country this also covers practical information: transport, vegan food, season, visas ✅ | 02, 06, 07 |
| R12 | Every country, region, place and trip can have references: named links about it, or the article a list of places came from ◐ | 02, 07 |
| R13 | Long free-form plans can be attached where I need one, for example a timetable for the Flam Railway day ◐ | 02, 07 |
| R14 | Different kinds of entries: sights, museums, gardens, nature, wildlife, photography spots, markets, cafes, coffee shops, restaurants, places to work or study, walks, trails, cycling routes, activities, experiences (cultural ones included) | 02 |
| R15 | Venues (theatres, cinemas, concert halls), where a visit makes sense only when something is on: the link to the programme is what matters, and I can go through such links to see what is on ✅ | 02, 06 |
| R16 | Activities and experiences may have no single location (sailing, northern lights), and may have a season (lavender, fruit picking) | 02 |
| R17 | Categories for places. A list groups itself by category once it is longer than a number set in Settings (about 30), and stays flat below it. A button on the list switches that list by itself ✅ | 02, 06 |
| R18 | Structured details: precise location, links (official site, Instagram reels, articles), ticket cost, opening times, access rules and other practical facts. They are stored in full, and stay out of the way until I open them ✅ | 02, 06, 11 |
| R19 | An entry can belong to several countries (Tour du Mont Blanc) | 02 |
| R20 | **A rating**, optional. In practice it runs from mildly to highly positive; it also supports negative. All the places I have now count as positive ✅ | 02, 06, 07 |
| R21 | Ratings help me choose by situation: at home an ordinary park is fine, but with two days somewhere unique I want only the most interesting places ✅ | 06, 09, 13 |
| R22 | **Visited or not, and when.** This stands on its own, without a trip ✅ | 02, 07, 13 |
| R23 | A list of rejected places, kept apart from everything else and empty at the start. A rejected place isn't suggested again *(this last part: proposed)*. Rejecting by hand isn't needed for now ◐ | 02, 07, 16 |
| R24 | How long a place usually takes (part of a day, a day, several days, or hours when known), filled from a source that has it; Google Maps shows it for some places ✅ (from the place's own site; Google doesn't hand it out) | 02, 11 |

## Looking around

| # | Requirement | Sessions |
|---|---|---|
| R25 | Lists in the style of Rumbo; tapping a place opens its details ✅ | 03, 06 |
| R26 | Fold and expand like Org mode in Emacs. The first version folds headings, and shows each place with its name and one line; more levels of detail only if they are missed ✅ | 03, 06 |
| R27 | Browse by country and region ✅ | 06 |
| R28 | Browse on a map, with pinch and zoom ✅ | 09 |
| R29 | See what is near me, or near a chosen place, and how far it is ✅ | 09 |
| R30 | See and filter by visited or not, kind, category and rating, in lists and on the map ✅ | 06, 09 |
| R31 | Search across everything, offline *(proposed)* ✅ | 06 |
| R32 | Visual and pleasant: pictures are prominent, because a picture tells me a lot. The interface will be iterated on a lot ✅ | 03, 06, 10 |
| R33 | Designed for the tablet, which I use most for this, and good on the phone and in a laptop browser | 03, all |
| R34 | A place shows its history as it is: visited once, twice or more, when, and on which trip ✅ | 06, 13 |

## Map and offline

| # | Requirement | Sessions |
|---|---|---|
| R35 | The whole database, pictures included, can be read with no internet and no server ✅ | 05, 10 |
| R36 | Map areas can be downloaded and used offline ✅ | 01, 21 |
| R37 | Adding and editing work offline and sync when the device is online again ✅ | 05, 07 |
| R38 | If two devices changed the same thing, the app shows both versions and asks which to keep. This will be rare ✅ | 05 |
| R39 | **"Open in Google Maps"** on every place ✅ | 06, 09 |
| R40 | The app's own map shows what Google Maps can't: my other places nearby, my notes on them, and the route of a walk or trail. I can read about a place, and add a note, while moving around on the map ✅ | 09, 12, 25 |
| R41 | Show where I am, on the map and on a route. **The app may use my location freely:** it is my own app and I control the code ✅ | 01, 09, 12 |
| R75 | **Lock the map's orientation**, as an option, for example in Settings: zooming with two fingers then no longer turns the map, and north stays up ✅ | 09 |
| R76 | **Where no area is downloaded, the map comes from the internet**, straight to the device and in full detail. The app looks on the device first, then on the server if it can be reached, then on the internet. An option turns the internet off, to save mobile data: the app then uses only the maps stored on the device. Where nothing is found, the coarse overview stays; the map never shows an error ✅ | 09, 21 |
| R77 | **Internet but no server is a normal situation.** The app then works fully, the map included, with the database saved on the device. Once the server can be reached again, both sides exchange what is new ✅ | 05, 09, 21 |
| R81 | **Opening a country or a town shows all of it on the map, highlighted.** With places in it, these are shown, with some room around them ✅ | 18 |
| R80 | **Look at a place in 3D**, as an option: tilt the map, go around it and see it from the other side. Low priority, after everything else that matters | 22 |
| R42 | **Hold the route files of walks, trails, cycling, motorcycle and car routes**, show them on the map, and hand them to other apps and GPS devices, which do the navigating. Most walks and trails will have no file, and that is normal ✅ | 12, 26 |
| R82 | **A trail can have several variants, and each can be split into stages:** the whole trail in one file, day by day, from different people. An extra detour doesn't count in the length ✅ | 12 |
| R83 | GPX, KML and KMZ files go in; GPX and KML come out, whichever went in, also offline ✅ | 12 |
| R84 | **A trail can have a guide:** why to go, when, how many days and how strenuous, as an overview to decide by. For a trail that is being planned it also says what to bring, where to sleep, food and water, shops, money and exits. It says who wrote it and when, and stands open on the page ✅ | 25, 26 |
| R85 | A small elevation profile of a route, to judge it while planning ✅ | 25 |
| R43 | Record my route as I walk or cycle, if a web app can do it reliably *(later, optional)*. Dedicated apps and devices already do it well, so Mirador doesn't compete with them (2026-12-27) | 01, 27 |

## Adding and enriching

| # | Requirement | Sessions |
|---|---|---|
| R44 | Adding a place is quick, also on the phone while I am out. It goes straight to its area, with as much as possible worked out for me; there is no inbox to sort later ✅ | 19 |
| R45 | Add from a pasted link, such as an Instagram reel or an article ✅ | 23, 11 |
| R46 | Help with filling in an entry: find its location, pictures, links and practical facts, and put them in a tidy format ✅ | 11 |
| R47 | Choose a picture from several candidates inside the app, or upload my own. A random picture isn't good enough. Full size is fine ✅ | 10 |
| R48 | Open a web search for a place or an area from the app ✅ | 07 |
| R49 | Google Maps may be used as a source, and the results kept in my private database ✅ | 11 |
| R78 | **Give a place its location by searching for its name, or by picking it on the map**, when adding it and later. Typing coordinates stays possible, as the last resort ✅ | 19 |
| R79 | **Put the places of a list in my own order** ✅ | 23 |

## Visits and trips

| # | Requirement | Sessions |
|---|---|---|
| R50 | A visit log: each visit has a date, a note, and optionally a couple of photos. It can be logged without a trip; if it was part of one, the trip is shown. The photo archive itself stays elsewhere ◐ (without photos so far) | 02, 13 |
| R51 | Trips of every size and state: planned without a date, planned with dates, under way, done. A small outing that combines two or three places is a trip, and so is a long journey ✅ | 02, 13 |
| R52 | Plans are easy to change, also during the trip ✅ | 13 |
| R53 | A plan can hold alternatives, such as York in 2, 4 or 7 days ✅ | 02, 13 |
| R54 | A trail is separate from a trip on that trail. A walk is done on foot in a day or a couple of days; a trail takes several days and dedicated equipment ✅ | 02, 12, 13 |
| R55 | Planning by day, adapted to how I plan. I see for myself when a day is full, and may pack it on purpose, so warnings are not needed ✅ | 13 |
| R56 | Adding up how long a day's places take *(low priority)* ✅ | 13 |
| R57 | Past trips, also ones from long ago, can be entered from memory, with approximate dates ◐ (the app can; five UK trips are in) | 13, 15 |

## Agents and discovery

| # | Requirement | Sessions |
|---|---|---|
| R58 | A coding agent can read and change everything through an API and a command line: search, propose places, show a dry run, apply, undo. I see the result in the app at once ✅ | 04, 08 |
| R59 | Discovery starts from my own finds (Instagram, articles) and from sessions with a coding agent that proposes places ✅ | 08, 23 |
| R60 | Discovery inside the app: choose an area, see the interesting places there and how close they are, read a little about each, and accept or skip. Good at unusual places, not only the popular ones | 16 |
| R61 | It finds articles that list places through a web search API, and a small model (Gemini Flash-Lite or similar, or one on the device) extracts the places from them. The article is kept as a reference | 16 |
| R62 | A built-in chat with a model *(later)*. Welcome; it just isn't where we start | later |

## Platform and safety

| # | Requirement | Sessions |
|---|---|---|
| R63 | An installable web app (PWA) for iPhone, iPad, Android phone and Android tablet, and any laptop browser, with one interface ◐ | 01, 05 |
| R64 | Self-hosted with Docker, and easy to move to another server ✅ | 04 |
| R65 | Everything is versioned, and a deletion can be undone: deleted entries are marked, not erased ◐ | 04, 05 |
| R66 | Backups: daily copies of the database, and an automatic copy to a private Git repository, as in Acervo ✅ | 04 |

## Moving the notes

| # | Requirement | Sessions |
|---|---|---|
| R67 | The import covers all my travel places: countries, places, walks, trails, experiences, London, the unsorted ideas. Scripts do it where notes are structured, a coding agent where they are not ◐ | 08, 14 |
| R68 | **Nothing is lost:** every source line ends up in a record, or on a list of leftovers that I review. The star marks (R70) are the one agreed exception ◐ | 08, 14, 15 |
| R69 | **Every place is kept.** The import never drops, merges away or marks down a place because its note is thin, generic or unrated ◐ | 08, 14 |
| R70 | The star marks in generated descriptions (the UK wildlife list) are stripped. They are not kept as text and are not my ratings ✅ | 08 |
| R71 | Pictures already in the notes are correct: copied as they are, without opening or checking them ◐ | 08, 14 |
| R72 | Locations are checked for precision, by script where possible, because some are not exact ◐ | 08, 14 |
| R73 | I keep adding to the notes in the meantime, so the import picks up later changes ✅ | 08, 14 |
| R74 | Trips are moved last. The current trip notes stay as they are, and serve as input for the design | 02, 15 |

## Ruled out

- Importing from Wanderlog, exporting to it, or depending on it. Its ideas may be borrowed.
- Anything that needs a paid Apple developer subscription.
- Anything for smokers, such as where smoking is allowed, or rules for tobacco and vapes. Mirador is for non-smokers (D116).
