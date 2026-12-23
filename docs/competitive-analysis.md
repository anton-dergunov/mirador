# Other apps: a first look at TREK, AdventureLog and TRIP

> **This is inspiration, not a specification.** What Mirador is comes from [requirements.md](requirements.md) and nowhere else. Nothing on this page is a task, a feature list or a design to follow, and "TREK does it this way" is never a reason to do it that way. A coding session doesn't need to read this page; it may glance at it when curious how someone else solved something. Looking at their source for an approach is fine; copying code is not, since TREK is AGPL and AdventureLog is GPL.

Looked at on 2026-12-23, for well under an hour: TRIP 1.50.1, AdventureLog 0.14.0 and TREK 5.3.0, each run from its official image with the same ten invented entries. It is a first impression, not a test. In the text, **seen** means it was tried in the running app, and **read** means it comes from the app's documentation or source.

## In short

**Mirador is being built** (D1 in [decisions.md](decisions.md)); this look at the alternatives confirmed it. All three are good at what they are for. None of them is a personal library of places that works without internet, and that is the centre of Mirador.

1. **The places can't be read offline in any of them** (R35, R37). TREK comes closest: its trips open and can be edited offline, but its library of places outside trips doesn't open at all.
2. **None has areas of my own with notes on them** (R9, R11). There are fixed administrative regions, tags, or one flat list per country.
3. **The places themselves are thin where it matters.** TRIP needs coordinates for every place and has no rating or visit dates (R8, R20, R50). TREK can mark a place as visited, but records when only through a trip (R22). AdventureLog treats places best, but has no offline copy.

Anton tried TREK as well, and found the interface overloaded with things that aren't needed here. AdventureLog has the best interface of the three, but Mirador has to suit the tablet and the phone, and Anton's own workflow, better than that.

If Mirador weren't built, AdventureLog would be the nicest place to keep the collection at home, and TREK the best companion during a trip.

## Side by side

| | TREK | AdventureLog | TRIP |
|---|---|---|---|
| A place with only a name (R8) | Yes (seen) | Yes (seen) | No: coordinates, an address and a category are required (seen) |
| My own groups in a country (R9) | One list per country, with labels inside it (seen) | Tags, or a folder. Countries and regions are fixed (seen) | No (read) |
| Notes on a country or region (R11) | Only as the description of a list (seen) | No; a generated text about the country instead (read) | No (read) |
| Grouping a list by category (R17) | No, filter only (read) | No, filter only (seen) | No, filter only (seen) |
| Rating (R20) | 1 to 5 stars (seen) | Up to 5 stars (seen) | Favourite or not (seen) |
| Several visits to a place (R50) | Only worked out from past trips; can't be entered (read) | Yes, each with dates and a note (seen) | Visited or not, without a date (read) |
| Trips without dates (R51) | Yes, as numbered days (seen) | Yes, as numbered days (seen) | Yes (seen) |
| Alternatives in one trip (R53) | Not found; a trip can be copied (read) | Not found; there is an "Ideas" area (seen) | Not found; an item can be "optional" (read) |
| Reading places offline (R35) | **Trips yes, the library no** (seen) | **No**, the page doesn't open (seen) | **No**, an empty screen (seen) |
| Map areas offline (R36) | The area around each trip (seen) | Not found (read) | Not found (read) |
| Editing offline (R37) | Places in a trip (seen) | No (read) | No (read) |
| Asking on a conflict (R38) | Yes, for places in a trip and packing items (seen) | In the API only (read) | No (read) |
| GPX (R42) | In and out (read) | In, drawn with a height profile; no export of places found (read) | One file per place, drawn on the map (read) |
| Access for an agent (R58) | An MCP server that covers the library; the public API only reads (read) | API with keys (seen), MCP server (read) | API (seen), MCP server (read) |
| Undo or dry run for an agent (R58) | Partly: merges and tours (read) | Not found (read) | Not found (read) |

Offline was tried in Chrome on the Mac with the network switched off, not yet on a tablet. "Not found" means the pages and source files that were read don't show it.

## AdventureLog

**Impression:** the most pleasant of the three to look at, and the closest to a collection of places. Calm colours, large pictures, generous spacing, and each place gets a real page. A picture changes a place completely; without one, the card is a grey box with an icon.

![A grid of place cards with filters on the left; cards without a picture show only an icon](images/competitive-analysis/adventurelog-list.webp)
*The list: cards, with category and status filters beside them.*

![The page of Tour du Mont Blanc: a wide picture, the name, stars, small labels, then the description](images/competitive-analysis/adventurelog-place.webp)
*A place: picture first, then name, rating, a few labels, my note. The facts stand apart on the right.*

![Three visits to the same walk, in 2018, 2021 and 2025, as a timeline](images/competitive-analysis/adventurelog-visits.webp)
*Several visits to one place, as a small timeline (R34, R50). "Visited" is worked out from them.*

![A map of Europe with places coloured by visited and planned, and a panel of filters](images/competitive-analysis/adventurelog-map.webp)
*The map: category icons in green for visited and blue for planned, with filters in a side panel.*

![A trip called York: 2 or 4 days, with four numbered days, no dates, and an Ideas area](images/competitive-analysis/adventurelog-trip-without-dates.webp)
*A trip without dates. Places that belong to the trip, but to no day yet, wait under "Ideas".*

![The Netherlands as a list of its twelve provinces with visited marks and a percentage](images/competitive-analysis/adventurelog-country.webp)
*A country is a checklist of official regions with a percentage. It counts where one has been; it isn't a place for my own groups or notes.*

**Doesn't fit:** nothing works offline. Countries and regions are fixed, and a place gets its country only through coordinates, so a name-only place has none. A visit needs a date before the place counts as visited. A lot of space goes to sharing, statistics and costs.

## TREK

**Impression:** by far the most capable, and it feels like it. There is a great deal on every screen: bookings, costs, packing, chat, a photo book. Its offline work for trips is serious. The library of places is a newer side room next to the trips.

![A list called Netherlands with a short note on top, four places with status, and a map beside it](images/competitive-analysis/trek-list.webp)
*The library: one list per country, the places in the middle, the map on the right. The cafe with only a name sits among the others. The note is the list's description; its bullet points run together.*

![A place opened over the list: picture, status, stars and a note on the left, tabs on the right](images/competitive-analysis/trek-place.webp)
*A place: status, stars and note on the left; tags, files and a history of changes on the right.*

![A trip opened without network: days on the left, a grey map, an Offline sign](images/competitive-analysis/trek-trip-offline.webp)
*Offline, a downloaded trip opens with its days, notes and map.*

![The TREK dashboard with an Offline sign](images/competitive-analysis/trek-places-offline.webp)
*Offline, opening the library leads to this instead: the dashboard. The places are gone until the network is back, also after "Download for offline use".*

![Settings with one sync conflict and the buttons Keep mine and Keep theirs](images/competitive-analysis/trek-conflict.webp)
*The question on a conflict (R38). It works, but it names only my version, not what the other one says, and it waits in Settings behind a small sign.*

**Doesn't fit:** the library is online only, which its [source](https://github.com/liketrek/TREK/blob/main/client/src/repo/placesLibraryRepo.ts) calls deliberate. A visit with its date can't be entered. Adding a place to a trip makes a copy, so ten places and three trips became 17 entries and an offer to sort out nine duplicates; York Minster's page didn't show its 2022 trip.

## TRIP

**Impression:** small, quick and clear. It starts in seconds, and the map is the whole app: everything else floats above it. The nicest example of leaving things out.

![A map with a list of places on the right and one place opened as a card at the bottom](images/competitive-analysis/trip-map-and-place.webp)
*The map fills the screen; the list and an opened place float over it.*

![A trip as a panel of three days beside a map](images/competitive-analysis/trip-plan.webp)
*A trip: a plain list of days next to the map.*

![An almost empty white screen with a few buttons](images/competitive-analysis/trip-offline.webp)
*Offline: the buttons appear, the map and the places don't.*

**Doesn't fit:** every place needs coordinates, so ideas and seasonal activities have no home. No regions, no rating, no visit dates. Visited places are hidden unless asked for.

## Interesting to look at

What these apps do that touches a requirement. These are observations. Whether any of them suits Mirador is open, and most sessions can ignore them.

| Touches | What the app does |
|---|---|
| R22, R50 | AdventureLog has no "visited" switch: it follows from the visits. This leaves no room for "visited, but I don't remember when" (R57) |
| R32 | AdventureLog shows how much a picture carries, and how empty a card looks without one |
| R40 | TRIP keeps the map in place and opens a place as a card over its lower edge |
| R28, R30 | AdventureLog's map uses the category's icon as the marker, and colour for visited or not |
| R44 | Pasting a Google Maps link into TRIP fills in name, address and coordinates (read) |
| R44 | AdventureLog and TRIP warn about a similar place while one is being added. TREK only suggests duplicates and never merges by itself (read) |
| R52 | AdventureLog's "Ideas": places that belong to a trip without belonging to a day |
| R52 | TREK can show a list on a trip's map without copying its places into the trip (read) |
| R35, R36 | TREK has one button that downloads everything and then says what is stored on the device |
| R37 | TREK has a switch to go offline on purpose, for example before a flight |
| R38 | TREK's "keep mine / keep theirs", and what is missing when the two versions aren't shown side by side |
| R58 | AdventureLog lets a client choose a record's id, and refuses a change based on an outdated version, so repeating a request is safe (read) |
| R65 | TREK shows a place's history of changes on the place itself |

## Sources

- TREK: [offline mode](https://github.com/liketrek/TREK/blob/main/wiki/Offline-Mode-and-PWA.md), [collections](https://github.com/liketrek/TREK/blob/main/wiki/Collections.md), [how visits are counted](https://github.com/liketrek/TREK/blob/main/shared/src/places-library/place-visits.schema.ts), [tours and GPX](https://github.com/liketrek/TREK/blob/main/wiki/Tours.md), [MCP tools](https://github.com/liketrek/TREK/blob/main/wiki/MCP-Addon-Tools.md), [public API](https://github.com/liketrek/TREK/blob/main/wiki/Public-API.md).
- AdventureLog: [places](https://github.com/seanmorley15/AdventureLog/blob/main/documentation/docs/usage/locations.md), [trips](https://github.com/seanmorley15/AdventureLog/blob/main/documentation/docs/usage/trips.md), [map](https://github.com/seanmorley15/AdventureLog/blob/main/documentation/docs/usage/map.md), [API](https://github.com/seanmorley15/AdventureLog/blob/main/backend/server/API.md), [MCP server](https://github.com/seanmorley15/AdventureLog/blob/main/documentation/docs/configuration/mcp_server.md).
- TRIP: [places](https://github.com/itskovacs/trip/blob/main/docs/docs/map-tracker/places.md), [adding places](https://github.com/itskovacs/trip/blob/main/docs/docs/map-tracker/places-creation.md), [what is kept offline](https://github.com/itskovacs/trip/blob/main/src/ngsw-config.json), [data model](https://github.com/itskovacs/trip/blob/main/backend/trip/models/models.py), [MCP server](https://github.com/itskovacs/trip/blob/main/docs/docs/mcp-server.md).
- The entries, notes, ratings and visits in the pictures are invented. Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- Photos, from Wikimedia Commons: [Mont Blanc massif](https://commons.wikimedia.org/wiki/File:Remote_view_of_Mont_Joly_and_the_Mont_Blanc_massif_from_L%27Alpette,_Meg%C3%A8ve,_2025.jpg) (CC0), [lavender](https://commons.wikimedia.org/wiki/File:Top_view_of_lavender_flowers_(Unsplash).jpg) (CC0), [York walls](https://commons.wikimedia.org/wiki/File:York_walls_adjacent_to_Jewbury_Jul26.jpg) (CC0), [Ruins of St Paul's](https://commons.wikimedia.org/wiki/File:Night_at_Ruins_of_St._Paul%27s_(Macau)_01.JPG) (public domain).
