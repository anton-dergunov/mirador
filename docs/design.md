# Mirador: how the interface works

Chosen with Anton in session 03, on 2026-12-23, after three richer mockups had turned out to be overloaded. The concept below is what the second mockup shows ([../prototype/](../prototype/README.md)). **It still has to be confirmed on the devices.** Colours, type and spacing are written down here once it is.

## The concept

1. **Text on one side, the map on the other.** The text shows one thing at a time: a list, a place or a trip. Tapping a place puts it where the list was. Back returns to the list, where it was left. With enough width the map is on the right, otherwise above the text.
2. **Two tabs, Places and Trips, and a Map button.** The button shows or hides the map for whatever is open. Without the map the text gets all the room. Each device remembers it.
3. **The map always shows what the text shows.** An area is framed; a place is centred and marked, among its neighbours. Tapping a pin opens that place in the text. A place without a location says so on the map.
4. **A tap on a name opens it. The small arrow before a heading only folds.** There are no other arrows in lists. The path above a title leads up.

**The rule for adding anything:** start with the least that works, and add a control only when its absence was felt. One way to each thing, not three.

## The screens

| Screen | What it shows |
|---|---|
| Places | A search field, then countries by continent, each with its flag and the number of places. What belongs to no country comes last, under "Elsewhere" |
| A country or area | Its name; the trips that go there, or to anything in it; "About", folded; then its areas, and its places, grouped by category when there are many |
| A place | Picture; name with five small stars beside it; main category, then "also …"; visits; my note; description; links; practical details, folded; trips; my places nearby. Arrows at the top lead to the previous and the next place of the list |
| Trips | Planned (by date), Ideas (no date), then past trips by year. Each is one line: name and date |
| A trip | Its alternatives as a choice at the top, then the foldable outline. The map shows the chosen alternative |

- **Rows or tiles** is one switch for all lists, as in Watchlist. Rows are an outline that folds in place; tiles show one level, and an area is a tile that opens. Within a list every item has the same shape: without a picture it shows its category's icon.
- **A row:** picture, name, one line of text, and at the right end the stars and the visited mark.
- **An area never borrows a picture from a place in it.** It made unclear which of the two was meant. A country shows its flag; a characteristic picture for each may come later (session 10).
- **The filter** applies to list and map together: type of place (a broad group, which can be narrowed to its categories), visited, rating. What is filtered stands above the list, with a way out.
- **Pictures show no credits.** This is a private collection. The source stays in the record. The map keeps its small OpenStreetMap credit.
- **Walks and trails are places.** They stand in every country they belong to, and the type filter finds them.

## Still to design, in round 3 of session 03

- **Adding a place.** A search comes first, not a form. The result brings its location, and with it the area and a likely category; both can be changed on one card. The open area is the default. The area is picked in a tree with a search field, never in a long drop-down list. When nothing is found, the name alone is enough.
- **Editing.** One Edit button for a place, an area or a trip, which makes every field editable.
- **A visit** gets its date and note directly, the first one included.
- **A conflict** has one screen for every kind of field: the field's name, both versions, keep one.

## Why: what the research found

Looked at on 2026-12-23.

| Source | Finding | Used for |
|---|---|---|
| [Baymard, split view](https://baymard.com/blog/accommodations-split-view) | On hotel sites that showed a list first, many never found the map. After zooming the map, 75% of Expedia's users returned to a list that ignored it | List and map together, showing the same places |
| [Apple, tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) | "Use a tab bar to support navigation, not to provide actions." Fewer tabs are easier | Two tabs; Map, Filter and later Add are buttons |
| [Apple, split views](https://developer.apple.com/design/human-interface-guidelines/split-views) | Let people hide a pane, and keep the selection highlighted | The Map button; the last opened place is marked in the list |
| [Android, canonical layouts](https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts) | Where only list or detail fits, Back brings the list back | Back returns to the same spot in the list |
| [Nielsen Norman Group, bottom sheets](https://www.nngroup.com/articles/bottom-sheet/) | Not for long content, never stacked; the grab handle is easy to miss | On the phone the screen is divided, without a sheet to drag |
| Help pages of [Google Maps](https://support.google.com/maps/answer/7280933) and [Apple Maps](https://support.apple.com/guide/ipad/organize-places-with-custom-guides-ipad77efe3c9/ipados) | A place is found first, then saved to a list | Adding starts with a search |

Limits: Baymard studied hotel booking and doesn't cover phones. Wanderlog's help pages couldn't be read. None of the sources tested a private collection of places, so Anton's own use decides.

**Considered and not chosen:** the list always on the left, with either the place or the map on the right (place and map are then never seen together, and the list takes room while reading); three columns (only fits the large iPad); the map as a third tab (one has to leave the list to see where something is).
