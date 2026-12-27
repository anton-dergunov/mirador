# Mirador: how the interface works

Chosen with Anton in session 03, after three richer mockups had turned out to be overloaded, and **approved for the most part on 2026-12-24**. Details are tuned while the app is built. [The mockup](../prototype/README.md) shows it.

## The concept

1. **Text on one side, the map on the other.** The text shows one thing at a time: a list, a place or a trip. Tapping a place puts it where the list was. Back returns to the list, where it was left. With enough width the map is on the right, otherwise above the text.
2. **Two tabs, Places and Trips, and a Map button.** The button shows or hides the map for whatever is open. Without the map the text gets all the room. **The border between them can be dragged**, and a double tap puts it back. Each device remembers both, with one size for side by side and one for map above text.
3. **The map always shows what the text shows.** An area is framed and highlighted; a place is centred and marked, among its neighbours. Tapping a pin opens that place in the text. A place without a location says so on the map.
4. **A tap on a name opens it. The small arrow before a heading only folds.** There are no other arrows in lists. The path above a title leads up.

**The rule for adding anything:** start with the least that works, and add a control only when its absence was felt. One way to each thing, not three.

## The screens

| Screen | What it shows |
|---|---|
| Places | A search field with + beside it, then countries by continent, each with its flag and the number of places. What belongs to no country comes last, under "Elsewhere". While something is searched for, the results stand there instead |
| A country or area | Its name; the trips that go there, or to anything in it; "About", folded; then its areas, and its places, grouped by category when there are many. The area's links about a category stand above that category's places, in line with them, and are edited there |
| A place | Picture; name; main category, then "also …", and five small stars; visits, with Google Maps and a web search as icons at the end of the line; my note; description; then what folds: links (open), practical details, longer texts; its route, if it has one, above the links; its address, if it has one; trips; my places nearby (folded). A walk or trail ends with its guide, which stands open. Whether links, details and nearby are open stays the same from place to place |
| What's on | Every place with a programme, by area: the link opens the programme, the name opens the place. A quiet line on Places and in an area leads there, only where there is such a place |
| Trips | Planned (by date), Ideas (no date), then past trips by year. Each is one line: name and date. Then "New trip" |
| A trip | Name, dates and nights, note; its stops with their nights, or the list of places; "Before you go"; links and long texts. The map shows the same: [how it works](#trips) |

- **One slim line above a list:** Fold all and What's on, and at its end two icons: group by category, for this list alone, and tiles.
- **Beside the path** of a place or an area stand two icons: move it to another area, and add a place (D45).
- **A heading in a list** is never larger than the one it stands under: its size follows the depth.
- **Rows or tiles** is one switch for all lists, as in Watchlist. Rows are an outline that folds in place; tiles show one level, and an area is a tile that opens. Within a list every item has the same shape: without a picture it shows its category's icon.
- **A row:** picture, name, one line of text, and at the right end the stars and the visited mark.
- **An area never borrows a picture from a place in it.** It made unclear which of the two was meant. A country can have a characteristic one of its own: on top of its page, and on its tile with the flag in the corner. Rows and headings always show the flag.
- **The filter** applies to list, search results and map together: type of place (a broad group, which can be narrowed to its categories), visited, rating, in season now. What is filtered stands above the list, with a way out.
- **What agents proposed** is left out until it is asked for (D53). A quiet line, "Proposed (n)", on Places and in an area, shows only these, each in the area and group where it would stand; the filter can also show them among the others. They carry a light bulb, and a hollow pin with a dashed ring. An area counts them apart: "119 · 5 proposed". A proposed place offers Accept and Skip, and then leads back to the list where it was left. With the last one decided, the choice goes away.
- **Search** looks at everything written: names, notes, descriptions, details, links, long texts, visits and trips. Names come first. Each result shows where it is, and which text matched when it wasn't the name. The name of an area narrows ("castle norway"), and alone finds only the area. Back returns to the results.
- **Visited** is one tap, and one tap takes it back, but only while the visit says nothing more. A visit with a date, a note or a trip is never removed that way.
- **The header** holds Places, Trips, Filter, Map, and Settings. On the phone, Filter and Map are only icons. Questions and Settings have no map; adding a place has it where it fits beside the text.
- **Near me** is a round button beside the search on Places. It asks for the position (the tap that opened it counts), and lists my places by distance, with the filter applied; the map shows them and me. **Near a place:** "All nearby, on the map" at the end of the place's "My places nearby". Areas and proposals are left out.
- **A new place from the map:** a long press, or a right click, on an empty spot sets a pin and offers "Add a place here". A tap elsewhere takes the pin away.
- **A place without a location** says so on the map, with "Set the location" beside it.
- **Only what is on the map** (D60): once the map is moved by hand, a button over the map offers it. Pressed, the list shows only the places in view, flat, and follows the map; the button then says "Show all". Another page, or the map framing the places again, ends it.
- **Settings and back** leave the map where it was, and the list with it. Only another page frames its places anew.
- **What the map shows of an area** (D77): its places, with some room around them; without a located place, the area's border; then its own location; then what is above it. A country without places is shown whole, without what lies far from its main part. So opening an area always shows something.
- **The highlight** (D78): the open area keeps its colours, and everything else lies under a thin veil. A faint line with a soft glow follows the border, and appears while the map moves there. On e-ink it is a black line and nothing else. The veil is below the map's names and my pins. A country's border fades when the map gets close, where it would no longer lie on the map's own. A town or a single spot without a border of its own has no highlight; a region or a group has that of the area it lies in. While a location is searched for or a part of the map is chosen, there is no highlight.
- **The first page colours my countries.** Settings → Map → "My countries on the globe" turns it off. Up to eight countries are shown whole; more, or those around the world, as the globe.
- **The map's own buttons**, at the top right: my position (after a tap; it then follows me), and the compass only while the map may turn. North stays up by default (D62); Settings → Map → Turning sets it free. Settings → Map also chooses the online map, and says when the other one stands in.
- **Keeping a part of the map** (D74): the button with the arrow down puts a box on the map, around the open area's places, or in what is in view once the map was moved. Its corners can be dragged, or moved with the arrow keys. The bar below has a name, says how large the download is, and holds "Keep on this device" and Cancel. The map goes on working while it downloads.
- **A route on the map** is one strong line with a pale edge, in a colour that nothing else on the maps has; black on e-ink. It lies below the pins, with a dot where each stage starts, numbered when there are several, an open one at the end, and the named points once the map is close. A detour is dashed. Opening the place shows the whole route and not just the pin, and "Keep a part of the map" starts with the box around it.
- **Routes on the map of an area** (D107) are thin lines in the same colour, one for each place that is shown and has a route: its first variant, without detours. A line appears once it is about 60 pixels long on the screen, so a long trail shows from afar and a short walk from near. A tap on it opens its place; pins come first. The filter applies to them too. Beside an open route the others are left out.
- **Directions in Google Maps** sit next to "Open in Google Maps", for a place with a location.
- **The number above which lists are grouped** is in Settings, and is the same on every device.
- **A picture** on top of a page is never larger than it is, because many of the old ones are small. On a narrow screen its height is the same with and without the map, so that nothing moves when editing starts. Its room is there before it is, so the text doesn't jump. A tap shows it as large as the screen, in full size when the server is there. Without one, or while it can't be loaded, a list shows the icon of the category.
- **Pictures show no credits.** This is a private collection. The source stays in the record. The map keeps its small OpenStreetMap credit.
- **Walks and trails are places.** They stand in every country they belong to, and the type filter finds them.

## Editing

Built in session 07. The page itself is edited; there is no form with all fields.

- **Always there, without the Edit button:** the stars, Visited, and my note. A pencil stands beside the note and beside each visit.
- **Everything else after a tap on Edit.** The parts that can be changed get a soft tint, and a tap opens that part where it stands. The mark lies over the part, so no text moves; a dashed outline is there to compare, in Settings. What is still empty stands at the end as small buttons: "+ Season", "+ Link". Done ends it, and so does leaving the page. On the phone the map makes room meanwhile.
- **Choices are saved at once, texts with Save.** Cancel or Escape gives up what was typed. Anything else keeps it: leaving the page or putting the app in the background saves.
- **After every change** a line at the bottom says what was changed, for ten seconds, with Undo.
- **Texts** have buttons for bold, a list, a heading, a link, and a link to another place. One more button makes the same editor large.
- **An area is picked in a tree with a search field**, never in a long drop-down list. Moving a place opens it from the icon beside the path, also without Edit.
- **A visit** is one tap, and a line for its date and a word about it opens under it. Dates are typed as one says them ("summer 2015", "about 2015"), with how it was understood shown below.
- **A location** is found by its name: the field starts with the place's own name and area, and shows the results on the map beside it, with the same numbers. It can also be picked on the map, taken from the device, or read from a link pasted into the same field. Numbers work there too, but nothing asks for them, and they are never shown.
- **Picking on the map:** a tap sets the pin, and it can be dragged. Nothing changes before "Use this spot". On the phone the map covers the text meanwhile, and what was typed is still there afterwards. While a location's field is open, a long press or a right click sets the pin directly.
- **The order of a list:** while an area is edited, each of its entries has a grip at its end, to be dragged by mouse or finger. On a keyboard, the arrow keys move the entry whose grip is focused. Areas move among areas, and places among places, or within their category. What is unfolded below belongs to another area and has no grips. A place that stands in several areas has its own place in each list (D68). What is new comes last.
- **"Delete this place"** stands at the very end of the page while editing, and asks once more. Rejected places, if there are any, have a quiet line on Places, and can be restored (D47).

## Routes

Built in sessions 12 and 25. A route belongs to a place, and there is no page or tab of its own for them (D96).

- **On the page:** the variants as a choice, only where there are several, each with its length; then length and climb, a word about it and where it is from; then the stages, numbered as on the map, and the detours.
- **A tap on a stage** shows it alone: strong on the map, with the rest faint, and the map goes there. A second tap shows all of it again.
- **Climb is always "about"**, and rounded. It is measured on the terrain and not taken from the file, so that variants can be compared (D104).
- **The profile** stands between the sum and the stages, and shows the chosen variant or stage, without detours. A touch, the mouse or the arrow keys pick a spot: its height and distance stand above the profile, and a dot shows it on the map, which moves only when the spot is out of view. Thin lines with the stages' numbers divide it. The height axis covers at least 100 m, so that a flat walk looks flat. On e-ink it is a line without a fill.
- **My places near the route** take the place of "My places nearby", in the order along the route: "at 12 km · 300 m off". They follow the chosen variant or stage, and so do the kilometres. Near is 5% of the route's length, at least 500 m, and at most 2 km on foot and 5 km on wheels (D106). Twelve are shown, then "Show all". With none near it, the places nearest to its start are listed as before.
- **The guide** is the first long text of a walk, a trail or anything else with a route. It stands open at the very end of the page, so that nothing short has to be looked for below it (D105). With three headings or more, their names stand above it, and a tap goes there. Other texts stay folded.
- **Adding** (Edit, then "+ Route") takes one or several files. The server reads them, and the field shows what they are together before anything is kept: stages of one route or routes of their own, each with a name that can be changed, moved, left out, or made a detour. A place without a location gets the start of the route, in the same change.
- **Editing** a variant changes its name, a word about it, its source and its stages. The arrows move it among the variants; the first one is what the place opens with.
- **Send or save** makes GPX or KML of the whole route or the chosen stage, also offline. "Share" opens the device's own list of apps. "Save file" always stands beside it, because some phones leave apps out of that list. The original file can be saved while the server is there.

## Trips

Built in session 13. A trip can be two words or a long plan, so a name is enough, and everything else shows only where there is something.

- **A short trip is a list of places**, with ticks. **A long one has stops**, one line each: number, town, dates, nights, and how many places are done. Between them stands the way there. The countries stand above their stops, worked out from the places. An opened stop shows what is to be seen from there.
- **The strip** appears from three stops on: one thin line, each stop as wide as its nights, in one shade per country. A tap goes to the stop.
- **Nights set the dates.** Changing one stop moves all later ones, unless a stop has a fixed date. If the nights and the trip's own dates differ, the line at the top says "12 of 14 nights", without a warning.
- **The map** shows the numbered stops with a line between them, or the places of the open stop, with the others faint. It works offline like the rest.
- **A tick is a visit** (D112). It appears at once, and a quiet line below says its date and offers "Add a word". The field doesn't open by itself, because the rows would jump while several are ticked. "Tick all" marks a stop that was done as planned, during the trip or after it. A visit's date stands there only if it says more than the trip or the day does.
- **Always there, without Edit:** ticks, a word about a visit just ticked, adding places, days. With Edit come the order, moving, nights, the way there, times and deleting.
- **Adding places** starts with my places in that town and those near it, on the list and the map alike. The search covers all places. What isn't there can be put in as a line of text, or as a new place. On a place's page an icon adds it to a trip.
- **"If there is time"** marks a line, and those stand last. There are no alternatives within a town (D113).
- **Days are optional.** "By day" shows the dates of the stop to drag places into, with "Any day" above them. An empty day isn't stored. A day adds up the hours of its places, as far as they are known, without judging it.
- **Moving:** by the grip, also into another list, with finger, mouse or arrow keys. "Move to", in the line's own field, does the same without dragging, for the phone and e-ink.
- **Alternatives for the whole trip** are tabs at the top, each with its own outline. "Keep only this one" removes the rest once it is decided.
- **"Before you go"**, for a trip that isn't over: what is known about its countries, topic by topic, and the checklist (D114). What is known stands on the country, so the next trip there has it too. Topics without an answer are one quiet line. The checklist is copied into the trip by one tap. Both lists are edited in Settings.
- **A past trip** shows what was ticked, and the rest folded as "Also planned". Without any tick the list stays as it was, because nothing is known.

## Adding a place

Built in session 19, reading a pasted link in 11.

- **One search field**, for a name, an address or a link from Google Maps. Below it, in this order: my own places with that name ("Already there"), what the internet found, and "Add “…” as it is", which always works, also offline. Results that arrive later never push away what stands above them. A result that is one of my places says so, and opens it.
- **A tapped result becomes one card**: name, area, category and location, each a guess that can be changed. Other likely areas stand below the area as buttons. A country that isn't in the collection yet comes along, and one Undo takes both back. Every way back from the card, the arrow at the top included, leads to the search as it was left. Add opens the new page ready for editing. Back from there passes the search.
- **The guesses** (D66): the area is the open one, unless the place is in another country or names another of my areas; inside it, the area of its city, or where my nearest places are. The category comes from OpenStreetMap's type, or from the name when the type says little. Without a certain answer there is no category.
- **"Where I am now"** and a spot on the map ask the other way round: what is there? The list shows what is around, and first "This spot", with a name of my own.
- **The search on Places ends with "Add “…”"**, so that nothing is typed twice.
- **A link that says no position**, such as a reel or an article, is kept with the place, and the server reads the page for the places it names. A single one goes into the search field by itself. Several stand below it as buttons ("Places on this page"), with a tick on those I have already, and a tap looks for one. A name in another language is looked for as it stands and in English, and a line says with which English name. What was typed is never replaced. If the page names none or can't be read, a line says so, and the name is typed. Nothing is added by itself. One of my own places tapped now gets the link instead of a double being made. A link that a place has already leads there.
- **On Android, Mirador is in the share menu**, and a shared link starts here. iPhone and iPad don't offer this to web apps, so there it is copy, then paste.

## Choosing pictures

Built in session 10.

- **On a page:** the picture is a part like any other while the page is edited; without one there is "+ Picture". What was found stands there as a grid, each with the site it is from, and a tap takes it. The words to look for can be changed.
- **Below the grid:** More, Paste an address (of a picture, or of a page that names one), My own, and No picture, which is remembered.
- **Rounds, one place after another,** start in Settings → Pictures, or in an area while it is edited: those without a picture, countries first; and those with a small one, under 400 pixels. A tap goes on to the next place at once, while the server fetches. What can't be had comes back, with the reason. Skip leaves a place for the end.
- **Small ones** show the present picture beside the others, and the same photo in a larger size comes first, with a sign. "Keep it" is remembered. Nothing is replaced without a tap.
- **Without the server** only My own and No picture work, and the page says so.

## Looking up details

Built in session 11.

- **"Look up details"** is the first of the small buttons while a place is edited. After a place with a location is added, it starts by itself. Areas don't have it.
- **One line per value** with a tick, where it is from, and "Now: …" if the place has something else already. Ticked beforehand is only what is certain and replaces nothing. Where sources disagree all are shown, none is ticked, and only one can be taken.
- **What isn't offered:** a site that is linked already, a description where there is one, and what the place says already.
- **"Take these"** saves everything in one change, so one Undo takes it back. Closing takes nothing.
- **What a model read** has an icon, and a tap on it shows the words on the page. On the place's page it keeps a small warning, "read by a model, not checked", until it is edited or "Checked now" is tapped (D87).
- **When little is found** the panel says why in a line: a source that failed, no internet, or a missing location, with a button to set it. A place that Google knows as closed says so at the top.

## The categories

Built in session 23. Opened from Settings.

- **One list by broad group**, with icon, name and how many places have it. Lists and the filter follow its order. The grip is the same as in a list.
- **A tap opens one where it stands:** name, group, icon, and "Merge into another", which says first what moves. One that nothing uses can be removed. The four built-in ones have only a name to change.
- **After a new name or a merge** the icon stays, and guesses for new places still find the category (D69).

## Settings, sync and questions

Built in session 05.

- **One round button at the top right, Settings and sync.** A small number on it counts the changes that wait, and a dot says that something needs an answer. Being offline shows neither an error nor a message.
- **The page behind it**, from the top: a new version, signing in again, a restored server, questions, refused changes, then sync, the look, and this device. What doesn't apply isn't shown.
- **Maps on this device**, in Settings: each kept part with its size, the date of its map and its progress, to pause, update or remove; what the server has cut for other devices; "Only stored maps", to save mobile data; and what was seen online, with its size, its limit and a button to clear it. The last line adds everything up.
- **Looking up details**, in Settings: whether Google is asked, one switch for all devices, and how many of its calls were used this month and are left. Only the totals: when they were made is of no interest.
- **A question has one screen for every kind of field.** Both versions stand side by side, or one above the other on the phone, each with its device and time and its own "Keep this one". In texts the differing words are marked, and "Combine them" puts both into one field to edit. "Delete or keep?" says what would happen to the places inside.
- **A place with an open question** carries a small sign in lists and a line at the top of its page. It works normally otherwise.
- **The first screen of a new device** asks for the code. In Safari on an iPhone or iPad it explains installing first, because the installed app keeps its own data and a code works once.

## The border between text and map

As in Carrel. Both sides follow the finger, and neither can be made smaller than is usable. The line is thin, with a small grip, and a finger has about 12 px on each side of it. With a mouse, that room is only on the map's side, because the text has its scrollbar there. On a keyboard, the arrow keys move it and Enter puts it back. After a drag, the map shows all the places again, unless it was moved by hand.

## The look

The exact values are in [tokens.css](../web/src/styles/tokens.css) and [shared.css](../web/src/styles/shared.css).

- **Colours:** warm paper and dark brown ink, one accent (green-blue) for what is chosen or switched on, amber for stars, green for visited. Red is only for questions and warnings (D44). Each broad group of categories has its own colour, for its icon and its pin.
- **Three themes:** light, dark, and high contrast for the Boox: black on white, lines instead of shades, no animation.
- **Type:** Literata for titles and longer texts, IBM Plex Sans for everything else. Text is 16 px, reading text 17 px, a page title 28 px. Nothing is smaller than 12 px.
- **Spacing:** buttons are 44 px high, rows at least 48 px, or 66 px with a picture. A place's text is at most 800 px wide. Corners are rounded by 10 px.
- **Icons:** Lucide, one for each category. The Google Maps icon is from Simple Icons.
- **The app's icon:** "Lookout", peaks seen from a terrace, which is what a mirador is (D26). The original is [icon.svg](../web/public/icon.svg), drawn for this project.
- **Side by side** from 900 px width, or from 640 px when the screen is wider than high. To start with, the text gets 44% of the width there, and the map 34% of the height on an upright screen.

Licences: Lucide is ISC; Simple Icons is CC0; Literata and IBM Plex Sans are under the SIL Open Font License 1.1.

## Why: what the research found

Looked at on 2026-12-23.

| Source | Finding | Used for |
|---|---|---|
| [Baymard, split view](https://baymard.com/blog/accommodations-split-view) | On hotel sites that showed a list first, many never found the map. After zooming the map, 75% of Expedia's users returned to a list that ignored it | List and map together, showing the same places |
| [Apple, tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) | "Use a tab bar to support navigation, not to provide actions." Fewer tabs are easier | Two tabs; Map, Filter and later Add are buttons |
| [Apple, split views](https://developer.apple.com/design/human-interface-guidelines/split-views) | Let people hide a pane, and keep the selection highlighted | The Map button; the last opened place is marked in the list |
| [Android, canonical layouts](https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts) | Where only list or detail fits, Back brings the list back | Back returns to the same spot in the list |
| [Nielsen Norman Group, bottom sheets](https://www.nngroup.com/articles/bottom-sheet/) | Not for long content, never stacked; the grab handle is easy to miss | On the phone the screen is divided, without a sheet over the map |
| Help pages of [Google Maps](https://support.google.com/maps/answer/7280933) and [Apple Maps](https://support.apple.com/guide/ipad/organize-places-with-custom-guides-ipad77efe3c9/ipados) | A place is found first, then saved to a list | Adding starts with a search |

Limits: Baymard studied hotel booking and doesn't cover phones. Wanderlog's help pages couldn't be read. None of the sources tested a private collection of places, so Anton's own use decides.

**Considered and not chosen:** the list always on the left, with either the place or the map on the right (place and map are then never seen together, and the list takes room while reading); three columns (only fits the large iPad); the map as a third tab (one has to leave the list to see where something is).
