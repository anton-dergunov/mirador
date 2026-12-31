# Mirador: decisions

Newest at the bottom. A decision that changes is rewritten here, with the new date and reason.

## 2026-12-23

**D1. An app with its own database, instead of Markdown notes.** The country notes had grown to about 1,800 bullets, only about 90 of them linked to a note, so most places were neither searchable records nor on the map. In a database, a name-only place and a detailed one are the same thing. Visits, undated trips, nearby places and automatic grouping need connected data. An app that edits the Obsidian notes was considered, and rejected: it would keep the loose format that causes the problem. **Confirmed the same day, after session 00** tried TREK, AdventureLog and TRIP ([competitive-analysis.md](competitive-analysis.md)): none can read a library of places offline or has areas of one's own with notes. Anton also found TREK's interface overloaded with things that aren't needed here. Mirador is to have just what Anton's workflow needs, and to work well on the tablet and the phone. The three apps, their source included, may be looked at now and then for ideas; nothing depends on them.

**D2. The database is the only home** for places, countries, trails and trips. General guidance stays in Obsidian. Readable copies come from the Git backup.

**D3. Name: Mirador.** It lives in `products/`, because it is meant to be relied on and maintained for years.

**D4. Full build before real use.** The app is built to full functionality over consecutive sessions, as Anton's other apps were. There is no light version that waits to be proven on real trips.

**D5. Offline edits, and a question on conflict.** Calorie Logger's sync is the starting point: a full copy on every device, and changes queued offline. It lets the later edit win; Mirador shows both and asks instead. Acervo refuses offline edits, so its sync doesn't fit.

**D6. The map is OpenStreetMap data in our own downloadable files**, drawn by the app. Google offers no map that a web app can keep offline, and OpenStreetMap's own tile server forbids downloading for offline use. "Open in Google Maps" is on every place as well. **Confirmed the same day in session 01**: downloaded areas worked without internet on the iPad, the iPhone and the Boox, also after a restart, and Anton likes the map as it is, for hiking too. Where no area is downloaded, the map is to come from the internet, unless that is switched off (R76). The facts are in [references.md](references.md).

**D7. Google data may be stored.** Anton accepts keeping results from Google Maps in the private database, whatever Google's terms say, since the data is never shared. Two practical consequences: the API needs a key with billing, and Google could withdraw the key. So lookups sit behind one replaceable module, and Mirador keeps its own copy of what it needs. Nothing fetched from Google goes into the repository.

**D8. The app may use and record Anton's location.** Recording a route is wanted, if a web app can do it reliably. Known risk: phones are expected to stop giving a web app its position when the screen locks or another app is in front, the iPhone especially. **Still open after session 01:** the recorder is built and passes with simulated walks, but no real walk has been recorded on any device. The Android phone decides (D12), once it is repaired; the walks are in session 12's brief. If it isn't good enough, the fallbacks are importing the GPX from a tracker, or a small native Android wrapper.

**D9. The selection is Anton's.** Agents propose places, but never set a rating or a visit, and never remove or reject a place, unless asked.

**D10. No warnings about full days.** Anton sees it without help, and sometimes packs a day on purpose.

**D11. The map's look: MapLibre's own globe, hill shading, height lines, and fonts shipped with the app.** Tried in session 01, and Anton likes all of it. A globe of our own, or a second library for one, isn't needed for now. The device's own fonts would save 11 MB, but the shipped ones are good as well and look the same everywhere.

**D12. The Android phone is the one for walking.** Anton expects to use an Android phone on the street and on the trail, the iPad for calm planning at home or in a hotel, and the old iPhone only now and then. All of them stay supported. When a choice about navigation or recording has to favour one device, it is the Android phone.

**D13. One record for every place and area, in a tree.** A country, a city, a group of Anton's own, a cafe and a wish are the same record; whatever holds others opens as an area. The notes need it: a national park is a place and holds its sights, and "Lavender fields" is an activity that holds farms. Each place has one home and can also be shown in other areas, which fits a trail through three countries and a sight listed twice. Treating all its areas as equal was considered; then "where is it" would have several answers for every place. Tried on real notes in session 02 ([data-model.md](data-model.md)).

**D14. One list of categories in broad groups, and no separate kind.** Kinds and categories said mostly the same thing ("cafe", "walk"). The broad group does the job of the kind in filters. A place can have no category, or several.

**D15. One rating, one to five stars.** It says what Anton thinks of the place now, visited or not; the history keeps earlier values. **Changed the same day, in session 03:** the first idea was three positive levels and "not for me", drawn as peaks. Anton found ordinary stars cleaner, and they take less room. One and two stars now do the job of "not for me", so there is no separate negative value *(this last part is an assumption, to be confirmed)*. The old 5s and 4s keep their values.

**D16. Visited means that there is a visit**, with or without a date. No separate switch. Approximate dates (year, season, month, "about") are stored in EDTF, a standard for them.

**D17. A trip is a foldable outline, with alternatives inside it.** Options, days, headings, places and lines of text, as deep as needed. A plan without dates is a trip without dates. Separate trips for each alternative were considered; shared days would have to be edited in each. Places are never copied into a trip.

**D18. A rejected place keeps its record**, in a state that hides it everywhere else. So does an agent's proposal. Each has its own view. There is no inbox (D23).

**D19. The stack: Python, FastAPI and SQLite; React and TypeScript; MapLibre** (settles P1). The record types are defined once, in Python, and the TypeScript types are generated from them. The records are in one generic table with their content as JSON, because the model will keep growing optional fields, and sync, history and export are then written once. The details are in [architecture.md](architecture.md).

**D20. Conflicts are found field by field** (refines D5). A device sends the old and new value of each field it changed. If the server's value is still the old one, there is no conflict, even when another field of the same place was changed elsewhere. A real conflict becomes a record of its own, so any device can show it and answer. Order never asks, and lists of categories or areas are combined.

**D21. History is kept per field, with one-step undo of any change.** Watchlist keeps versions of its whole catalogue instead; here the history of a single place matters more, and the data is small.

**D22. One simple interface: text beside the map.** Two tabs, Places and Trips, and a button that shows or hides the map. The text shows one thing at a time, and the map always shows the same thing. Chosen by Anton after three richer mockups (an outline, an album, a map with panels) had each been too much: too many ways to the same thing, and list, map and place not connected. Features are added when their absence is felt. **Confirmed on 2026-12-24**, after Anton tried it: approved for the most part, and details are tuned while the app is built. The details, the research and the layouts not chosen are in [design.md](design.md).

**D23. No inbox.** Anton has one in other apps and doesn't use it: it only adds a second step. A new place goes straight to an area, worked out from what is open or from its location. If none can be worked out, it stands at the top level under "Elsewhere", with everything else that belongs to no country, and nothing marks it as unfinished. An inbox would make sense only for places that arrive by themselves; agents' proposals have their own state for that.

## 2026-12-24

**D24. The online map comes from a public service, straight to the device** (refines D6). The home server may store map areas, but is never a condition: the map has to work with internet and without the server (R76, R77). For the server, whole map files are better than collecting single tiles: the services offer them for download, and it doesn't raise the question whether collecting is allowed. Which service: both, see D42. The facts are in [references.md](references.md#where-the-online-map-can-come-from).

**D25. No separate mockups for adding, editing and conflicts.** They are designed in the app itself, in sessions 05 and 07, from the descriptions in [design.md](design.md#still-to-design).

**D26. The app's icon is "Lookout"**: peaks seen from a terrace. Chosen by Anton from eight proposals, in the original version and not the calmer one.

**D27. Devices sign in with a token each, got by typing a short code** (session 04). The server is reachable only on the private network; on top of that, each device has its own token, which names it as the author of its edits and can be revoked alone. Anton accepted this on condition that it stays very easy: `mirador device add iPad` prints six letters and digits, valid for 10 minutes, and the app asks for them once. A link alone was considered, but on an iPhone the installed app doesn't share storage with Safari, so a code typed into the app is the dependable way. The private network alone would have been enough for the data's sensitivity, but authorship and revoking one lost device need a token.

**D28. The nightly Git backup goes to a private GitHub repository**, pushed with a fine-grained token that may write only that repository's contents (as Acervo). The token stays in a local file and in the server's settings file, never in a URL, the repository or a log.

**D29. Mirador runs beside Anton's other apps on the same server, in the way Watchlist does:** its own compose project and container, a free port on `127.0.0.1`, a root helper allowed through sudo that acts on Mirador alone, and its own Tailscale Service for HTTPS. Moving to another server keeps the hostname, so installed apps keep working.

**D30. Changes made through the command line count as an agent's by default.** Agents are its main users, and Anton edits in the app. So `apply()` refuses ratings, visits, rejecting and deleting from it unless `--owner-asked` is given, which is recorded with the change. Scripts say `--author import`. An agent may undo what an agent did without that flag.

**D31. Only the app asks; agents and scripts are refused** (session 05, refines D20). Questions to Anton come only from edits made on the devices. An agent or script that sends an outdated `old` value can read again at once, so its change is refused, with a code that says what happened and how to react.

**D32. After a restore, each device asks what to do.** It shows what it has that the server is missing, and offers to put that back, to use the server's version, or to decide later, with a copy to save first. Doing any of it automatically was ruled out: after a bad import, putting everything back would bring the mistake back as well.

**D33. Deleting an area never deletes the places in it.** They move one level up, and the app says so beforehand. This also protects a place that another device added to the area in the meantime.

**D34. The app is built on the laptop by `bin/mirador deploy`**, and shipped as files. There is no Node on the server.

**D35. Until the full import (session 14), the shape of the records may change freely.** The schema version goes up, the devices fetch everything again, and no conversions are written, because until then nothing in the database is irreplaceable. From session 14 on, a change of shape needs a conversion.

**D36. Until session 09, the map comes from OpenFreeMap** (session 06). Provisional, so that the text has a map beside it, and Anton could see OpenFreeMap (D42 says what follows). It needs no key. Only `web/src/map/base.ts` and one line of the server's content policy know about it.

**D37. Search without a library** (session 06). It looks for the typed text inside words. Search libraries split texts into words at spaces, which fails for Chinese, Japanese and Thai, and a few thousand places are searched at once anyway. If misspelled words turn out to be a problem, a library can still help there.

**D38. The number above which lists are grouped is shared by all devices** (session 06), as a record in `settings`. What concerns only the look (rows or tiles, the map, the border, the theme) stays on each device.

**D39. Editing happens in place, on the page itself, after a tap on Edit** (session 07). Every part of a place or an area is changed where it stands, and each part is saved alone. There is no form with all fields. Stars, visits and my own note never need the Edit button, because they are what changes most. Tapping any part at any time was built as well, compared by Anton, and removed the same day: it made little difference, and stray taps while scrolling are annoying.

**D40. Texts are written in CodeMirror 6, as Markdown with buttons** (session 07). Anton asked for an existing component, as in his other apps, and for this as a general rule: a well-made library comes before own code, and its size is no reason against it. CodeMirror adds its styles while running, so the content policy allows inline styles. Scripts stay limited to the app's own files.

**D41. Undo in the app is an ordinary change that puts the old values back** (session 07). So it works offline and syncs like any edit. A field that has changed again since is left alone, as with the server's undo.

**D42. Both Protomaps and OpenFreeMap, with a switch in Settings** (settles the open part of D24). When one doesn't answer, the other steps in. Built in session 09. Until then the light map uses OpenFreeMap's coloured style `liberty`. **Changed the same day:** Protomaps was to be the default, but Anton likes OpenFreeMap in colour, its terrain most of all. The default is chosen when both can be compared.

**D43. A session closes its own plan** (Anton). It doesn't wait for Anton's check on the devices, because that often comes hours later, and a new session then has to read everything again only to close the old one. Feedback comes when it comes, and is done at once or put into a brief.

**D44. A calm place page** (after Anton's first feedback). Visits, my note and the description share one edge and one width, without a box; my note is no longer red, because red says that something is wrong. It is told apart by its heading. Google Maps and the web search are two icons. Everything after the texts folds. Coordinates are never shown for reading.

**D45. No arrows to the previous and the next place.** Anton doesn't need them. What concerns where a place is stands beside its path instead: move it, and add another one. Adding starts in the open area; from a place, in the area of that place, with one tap to put the new one inside it.

**D46. Whether a list is grouped can be switched on the list itself** (refines D38). The number in Settings decides until then. The choice stays on the device, like rows and tiles: a phone may want it otherwise, and a question about it after a sync would be a nuisance.

**D47. Nothing is rejected by hand for now.** Anton doesn't need "Not for me" on a place; deleting is enough, and can be undone. The state, its list and Restore stay, for proposals of agents and discovery (08, 16).

**D48. An agent only proposes, and the server holds it to that** (session 08, tightens D9 and D30). Without `--owner-asked` it can create a place only as a proposal, and can't accept one. Before, it could add straight to the collection, and only a guide told it not to.

**D49. A change can name the revision it was decided on** (session 08, refines D31). `seen 412` in a plan, or `--seen 412`: if one of its fields has another value since then, the whole change is refused. Sending only the values read at the moment of writing would have protected a fraction of a second, while a plan may wait for hours.

**D50. No personal name in the code** (Anton, 2026-12-24). It will be public, so the option is `--owner-asked`, the refusal is `needs_owner`, and a test keeps the name out of code, options and messages. The docs and plans still say Anton.

**D51. The UK's areas** (Anton, 2026-12-24): the headings of the notes, with "London & Nearby" split into London and Around London at about the M25. The list is in `private/import/uk/README.md`. A split by region throughout was the alternative. The 38 categories are used as they are; changing them has to wait for their page (19).

**D52. Pictures are shown from session 08 on**, as they came with the import, in their original size. Choosing, uploading in the app, smaller sizes and keeping all of them offline stay in session 10.

**D53. Proposals first cover new places only** (Anton, 2026-12-25). In the lists they get a switch: the collection, with proposals, or only proposals, so that a place proposed for a city is seen where it would stand. That comes with session 11. Proposed changes to places that are there already are wanted perhaps, and only use will tell: they have a brief of their own, [20](../plans/20-proposed-changes.md). Until then an agent's edit is saved at once, with history and undo.

**D54. The vegan places that the notes give only as account names came in as one page** on their city (Anton, 2026-12-25). It is an exception, not a pattern: ideas like these are to be places of their own. First Anton wants to choose among them, and to see how lists with that many ideas should start ([17](../plans/17-open-questions.md)).

**D55. The UK was imported without waiting for a review** (Anton, 2026-12-25), so that the next sessions have real data. An import can be undone and run again, and the review list is there to be read afterwards. For the other countries it is asked again (14).

**D56. The map before finding places, and in two sessions** (Anton, 2026-12-25). Session 09 goes before 19 and builds the online map; downloads and the map without internet move to a new session, 21, because one session couldn't hold both. Adding a place from the map waits for 19, which builds picking a location on the map.

**D57. Map areas are chosen in two ways** (Anton, 2026-12-25, settles P2): on one of my areas, as "Keep this map on the device", whose box is its places plus a margin; and as a box drawn on the map, for anywhere else. Official regions would need borders shipped with the app, and a country is often too large (2.5 GB for the UK).

**D58. Downloaded areas hold the data of the default online map** (Anton, 2026-12-25): OpenFreeMap's weekly world file if its colour map stays the default, Protomaps' daily one if that one wins, so that offline looks the same as online. Decided once both maps have been compared side by side.

**D59. The server keeps cut areas, not the whole world** (Anton, 2026-12-25). It cuts an area when a device first asks for it, reading only the parts it needs from the public file. The whole world file (100 to 140 GB) stays an idea for later.

**D60. The list can follow the map** (Anton, 2026-12-25). After the map is moved by hand, a button "Only what is on the map" appears. Pressed, the list shows only the places in view and follows the map, until it is pressed again or another page opens. A list that always follows would lose the area's own list; one that never does leaves the map only for looking.

**D61. The Protomaps key is kept with the server's settings** (session 09). Anton keeps it in a private file, which deploy reads like the backup token; the server hands it to signed-in devices, and each device keeps it, so that the map works with internet and without the server (R77). It is never in the repository. A key for maps in a web app always reaches the browser: Protomaps limits it to named sites instead of keeping it secret.

**D62. North stays up by default** (session 09, R75). Turning the map by accident while zooming is what R75 is about; the setting can turn it off.

**D63. A changed content policy gives the map's worker a new file name** (2026-12-25). A worker obeys the policy that its own file was delivered with, and devices keep files under `assets/` for good. After session 09 the devices that already had the app kept a worker that was allowed to reach only OpenFreeMap, so Protomaps showed nothing but hills on grey. The build now puts a checksum of the policy into the worker's name. A new address for the map or a search goes into `src/mirador/policy.txt`, and nothing else has to be remembered.

**D64. OpenFreeMap is the default map, and Protomaps stays fully supported** (Anton, 2026-12-25, after comparing both; settles D42 and D58). OpenFreeMap looks nicer: more natural and varied colours, a sense of relief, countries that look good from far out, and better names. Protomaps isn't bad, only simpler, and Anton may prefer it at times; it also helps when something isn't drawn right on the other. So both stay in Settings and are kept working, and the code treats them alike: one description per map, and nothing else asks which one it is. Downloaded areas hold OpenFreeMap's data.

**D65. Photon finds the places, straight from the device** (session 19, 2026-12-25). It has OpenStreetMap's data, is made for searching while typing, needs no key and answers any web app, so it works with internet and without the server (R77). Nominatim, which Obsidian's Map View uses, forbids searching while typing on its public server. Photon stands behind one module (`web/src/lookup/`), because it promises nothing about being available, and session 11 adds other sources.

**D66. Area and category are guessed by rules, and a small model comes only if use shows the need** (Anton, 2026-12-25). The rules run on the device, offline and at once, and the card shows the guess with one tap to change it. The open area is the start. It gives way when the place is in another country, or when its city or region is another of my areas: tried with real data, a castle in Edinburgh otherwise went to London because London was open. The model (`POST /api/suggest`) stays in the brief of session 23.

**D67. A spot on the map is confirmed, not just tapped** (session 19). "Pick on the map" has its own "Use this spot" and "Cancel", because a map is moved with the same finger that sets the pin. A long press on an empty spot is the way to a new place from the map; a tap there does nothing, so that moving around stays safe.

**D68. A place has its own position in every list that shows it** (Anton, 2026-12-25). Dragging it in one list and seeing it move in another would look like a bug. The home area uses `position`, any other `alsoPositions`. Few places are in two lists (14 of the UK's 333), and Anton may tidy those, so nothing more was built around it.

**D69. Categories are found by what they mean, and keep their former names** (session 23). The rules took the first category whose name fitted, so with the real list every park became "Attractions & theme parks", and any new order would have changed the guesses. Former names were chosen over a hidden key, because agents' plans can use them as well.

**D70. Lists are dragged with dnd-kit** (`@dnd-kit/react`, MIT, session 23). It works by mouse and finger and in grids, and is maintained; its predecessor `@dnd-kit/core` had no release for two years. It is still below version 1, so its version is pinned, and only `web/src/ui/order.tsx` knows about it. The arrow keys are our own: one press, one step, without picking up first.

**D71. A shared link can go to a place that is there already** (session 23). Reels are often about places that are in the collection, and adding would have made a double.

**D72. No model for the guesses for now** (Anton, 2026-12-25). The rules work better than expected, and Anton wants to test them more. The idea has a brief of its own, [24](../plans/24-guesses-by-a-model.md).

**D73. The world overview goes to zoom 6, about 121 MB** (Anton, 2026-12-25, session 21). It comes along with the first area that a device keeps, and can be had alone in Settings. The brief's 45 MB were Protomaps' data; OpenFreeMap's take 112 MB, and its styles, icons and relief 9 MB. The app says how much room everything takes.

**D74. One button on the map keeps a part of it** (Anton, 2026-12-25, refines D57). The box starts around the open area's places, or in what is in view, and its corners can be dragged. So there is one way for my areas and for anywhere else.

**D75. What was seen online stays on the device, from both services** (Anton, 2026-12-25). 200 MB unless changed: Off, 100, 200 or 500 MB, or 1 GB, with the room used and a button to clear it. We looked whether the services allow it: neither OpenFreeMap nor Protomaps says that it is allowed, and neither forbids it ([what we found](references.md#keeping-maps-on-the-device)). This is a personal app that asks only for what somebody looks at, so it is done, and nobody is written to. Both services, because it isn't clear which one will last.

**D76. Age never deletes a stored tile, only size does** (Anton, 2026-12-25). Up to 30 days old it is drawn without asking the internet, which also saves mobile data. An older one is drawn at once and renewed behind. Without internet any age will do, because an old map is better than none. What was used longest ago goes first when there is too much. Kept areas show the date of their map, and offer "Update" when one at least 30 days newer is out. Nothing large is downloaded by itself.

**D77. An area shows its places; without any, its border; then its own location; then what is above it** (Anton, 2026-12-25, session 18). The places have a margin of 15% on each side. Of a country only the main part is framed: the largest piece, those at least 30% as large, and whatever is within 200 km of these, step by step. So France comes without Guiana and the USA without Alaska. There is no switch between the whole country and my places (D22). A few countries on the first page are shown whole too.

**D78. The open area is highlighted by a spotlight** (2026-12-25, the look was left to the agent, then tuned by Anton). The area keeps its colours, everything else lies under a thin veil, and a line with a soft glow follows the border. In dark the area is lifted a little as well, because a veil hardly shows on a black map. On e-ink there is only a black line. The line is kept faint: clear enough to see which country it is, and no more (Anton, after trying it). A region or group without a border of its own ("Around London") highlights what is above it. A town without one (Winchester) has no highlight, and neither has a small spot with its own location, because the whole country in light looked strange there (Anton). The first page colours my countries, with a switch in Settings (Anton).

**D79. Disputed areas belong to nobody** (Anton, 2026-12-25). They are cut out of every country, and no line is drawn where a country meets one. Which areas those are says Natural Earth's own list of 99, so that nobody here decides case by case: Crimea, Kosovo, Taiwan, Western Sahara, Northern Cyprus, the West Bank, Kashmir and so on, but older claims too, so Malaysia lacks Sabah and Guyana its west. Left as they are: Israel and Belize, which are on the list as whole countries, and entries that are no dispute about ownership. These exceptions stand in `web/scripts/borders.json`, as data. Taiwan or Kosovo, when opened, is framed but not highlighted. The lines of the map service underneath aren't ours and stay.

**D80. The borders of countries ship with the app; those of towns and regions are fields of the record** (session 18). Natural Earth is in the public domain and small enough (2.5 MB, 0.9 MB on the way), so no service has to answer, and the map works offline. A town's border comes from OpenStreetMap, is thinned to at most 400 points, and syncs like any field; it never asks, and the later one wins. A town whose official border is a district much larger than the town (Winchester, Colchester) gets only a location.

**D81. Two searches that agree are no proof** (session 18). Nominatim and Photon read the same data. Filling in 175 locations, their agreement gave a street for a ship, a lock gate for a restaurant, and the wrong branch of a cafe. So an agent looks at every candidate, and what isn't clear goes on a list for Anton.

**D82. Pictures from the internet are stored as WebP, at most 800 pixels on the longer side** (Anton, 2026-12-25). They are looked at as previews, so about twice the old 320 pixels is enough, and 800 is the widest a page gets. Measured on 12 landmarks, that is 90 KB each on average, so 1,000 places take about 90 MB on every device and in the Git backup; originals of 5 to 12 MB would have outgrown it. What Anton uploads stays as it is on the server, and devices get a copy of the same size. One size serves lists and pages.

**D83. One picture for each place, and "none" is an answer** (session 10). Choosing another deletes the old record and makes a new one in one change, so one Undo brings it back, and two devices choosing at the same time never lead to a question about checksums. "No picture" is remembered with the place.

**D84. The small pictures of the notes get a round of their own** (Anton, 2026-12-25). 83 of the UK's 86 are under 400 pixels. They are the right ones, so the same photo in a larger size is offered first, and "Keep it" isn't asked again.

**D85. The web search for pictures is Bing** (Anton, 2026-12-25). DuckDuckGo turns automated searches away, and small cafes are on neither Wikipedia nor Commons. So Microsoft gets the name and area of a place whose picture is looked for, and Wikimedia gets them too, with its position after "More". Nothing else is sent, and nothing without somebody looking.

**D86. Wikimedia is told how to reach the owner** (Anton, 2026-12-25), because it answers an unknown program only 10 times a minute, about three places. The contact is a public page, set in the deploy profile, and no other site gets it.

**D87. What a model read keeps a mark** (Anton, 2026-12-25). Facts and the visit length carry `byModel` until somebody edits or confirms them, because Anton checks them again before a real visit. A summary has no mark: nobody misses a train because of it. Two versions that differ only in the mark lead to no question, and the one without it wins.

**D88. Google's free calls are divided in advance** (2026-12-25). Anton's limit is 1,000 a month, never more. The server takes at most 900, `mirador serve` on the Mac 40, and experiments and agents 50, so nobody has to know what the others used. This replaces the idea that the server's counter starts from the sum of the experiments. Settings show the total and what is left, and a switch turns Google off (Anton).

**D89. Opening times are ticked only when nothing speaks against them** (Anton, 2026-12-25). OpenStreetMap's were the same as the site's for 5 of 11 places, so alone they are shown and not ticked. Where two sources differ, or can't be compared because one names a season, all are shown and none is ticked.

**D90. Only the app looks things up** (Anton, 2026-12-25). A plan of an agent, an import or accepting a place asks nobody: what is in them is exact already. Agents use Google's API only when Anton asks for it.

**D91. An approximate position is no proof of the right place** (session 11, 2026-12-26). The server accepts only what is within 200 m of a position, so an approximate one would turn down the right place too. It isn't sent. OpenStreetMap and Google then have to agree on the spot, and the app offers nothing if that is more than 10 km from the approximate one.

**D92. A pasted link gives names, and nothing else** (session 11, 2026-12-26). The model lists the places that a page is about, and code keeps only names that stand there. Facts from an article or a caption aren't taken: they are often old, and the place's own site is looked up anyway once it is added. So the worst that can happen is a name that nobody wants. Each place is still looked for and approved one by one.

**D93. "Getting there" says nothing about driving** (Anton, 2026-12-25). There is no car, and no known starting point. The driving times at eight places were removed as one change. Eight others say only how long it takes from London, without how, and stay.

**D94. A name in another language is also searched for in English** (Anton, 2026-12-26). The search on the internet knows few names in Russian: of eight tried, it found nothing for three and wrong places far away for five, while the English names all led to the right town or site. So the model gives the English name and area too, and both names are looked for, the English one's results first. This is the one thing that it may know from memory, because it is only a text to search with: the page says what was looked for, and Anton sees the result before anything is added. The name on the page still has to stand there (D92).

**D95. No rule against long texts** (Anton, 2026-12-27). It stood in the requirements and in the guide for agents, and was misleading: Anton wants as much text as the task needs. A trail's guide is the first case.

**D96. A catalogue, not a tracker** (Anton, 2026-12-27). Mirador holds the routes, shows them with my position, and hands them on. Navigation, recording, the watch and long battery life belong to dedicated apps and to the eTrex. Recording became an optional session at the end ([27](../plans/27-recording-a-route.md)), and D8 waits with it.

**D97. Variants, stages and detours** (Anton, 2026-12-27). A route record is one variant: a way to do the trail, with its stages in order. "Version" would have read like v2.2. A detour is a line that doesn't count in the length. The stages are a list inside the record and not records of their own, because a variant is added, ordered and removed as a whole.

**D98. The original is kept, and devices get a light copy** (Anton, 2026-12-27), as with pictures. A recorded day has 17,000 points with heart rate and times, 3.5 MB; the line, its heights and its named points are 35 KB, and never more than 3 m off. So every device can hold every route. The 24 GPX files of the test set went from 20 MB to 650 KB.

**D99. GPX, KML and KMZ, and nothing else** (Anton, 2026-12-27). FIT and TCX are mostly recorded workouts, and the services that make them export GPX as well. Whatever went in, GPX and KML come out. GPX is written as tracks, never as a "route": the eTrex 30 is reported to take 10,000 points in a track but only 50 in a route.

**D100. Adding a route file needs the server** (session 12), like finding a picture: one place reads the files, instead of one on the server and another in the app. Looking at routes, sharing and converting them work offline.

**D101. Motorcycle routes and car routes are two categories** (Anton, 2026-12-27), because they are different things to do. The kind of a route is its place's category, and the route itself has none.

**D102. The server reads route files with a reader of its own** (session 12). `gpxpy`, the usual library, reads only GPX and holds a whole file in memory; half of the work, KML and KMZ, would still be ours, and the container has 512 MB. The reader works on a stream and is behind `defusedxml`, because the files come from strangers.

**D103. What several files are together is worked out once, on the server** (session 12), for the app and the command line. It only proposes: the person sees it before anything is kept, and can switch between stages and variants.

**D104. All routes are measured on the terrain** (Anton, 2026-12-27). Files say very different things: three of the same trail climbed 2,400, 2,900 and 3,950 m, and on the terrain all three 2,900 m. Where a good device recorded the height, both agree to about 1%; [the numbers](references.md#how-much-a-route-climbs). So variants can be compared, and files without heights get them. The original file stays as it is. What was recorded before was measured anew in one change.

**D105. A trail's guide stands open, with its headings on top to jump to** (Anton, 2026-12-27). It is the first long text of anything with a route or in the categories for walking, cycling and driving. It comes last on the page, because links and places nearby would be lost below a long text.

**D106. My places near a route stand in the order along it** (Anton, 2026-12-27), because that is how days and stops are planned. How near depends on the length and on how one travels: 2 km for every route would have listed half of London beside a walk of 5 km.

**D107. A route appears on an area's map once it is large enough to be told apart** (session 25): 60 pixels on the screen, worked out for each route. One zoom for all would show long trails too late or short walks as dots. Only the first variant is drawn, because the others mostly lie on the same way.

**D108. A route found by an agent goes onto its place at once** (Anton, 2026-12-27), as a change of its own with its source, and is undone if it isn't wanted. The app can't mark a route as proposed, and a line is judged best on the map. This holds for routes of places that are in the collection already, not for places.

**D109. There are two kinds of guide, and an overview is the normal one** (Anton, 2026-12-27, after reading the first guide). An overview answers "should I go there?" in a page: why go, when, how many days, and what people insist on. A detailed guide, 2,500 words at most, is for a trail that is really being planned. Guides are written when Anton asks for one, not for every trail, because each costs model use and nobody wants to keep hundreds up to date. Both leave out what is obvious or goes stale; the rules are in [agent-places.md](agent-places.md#guides).

**D110. A guide says in its first line who wrote it, when and from what** (Anton, 2026-12-27). That is enough to tell a model's text from his own: no field, no sign in the app. His own words about a place are in its `note`, which agents don't touch. He edits guides without marks in the text, so that they stay nice to read, and may say in the first line what he changed. An agent keeps those edits.

**D111. A long journey is one trip made of stops** (Anton, 2026-12-27): a town and its nights each. The nights set the dates of what follows, and a stop can have a fixed date, from which the count goes on. Countries and their dates are worked out. Trips inside trips were considered, but dates wouldn't move along from one to the next. The mark for it is a kind of its own, `stop`, and no longer a heading with nights.

**D112. A tick in a trip is a visit, and gets its date by itself** (session 13): today while the trip is under way, else the day's date or the span of the stop. If a trip is over and the place has only a bare "Visited", that visit gets the date, because it is most likely the same one. A visit with a note is never removed by unticking without a question. The field for a word about it opens on a tap and not by itself, so that the rows stay where they are while several are ticked.

**D113. Alternatives are for the whole trip, and there are none within a town** (Anton, 2026-12-27). There, "if there is time" does the job. A place outside the collection is a line of text with its own tick, and can become a place later. A past trip keeps what was planned and not done. No photos on visits for now.

**D114. What to know before a trip stands on the country, and what to do is a checklist** (Anton, 2026-12-27, to try out). The topics (visa, SIM card, money, taxi …) are practical details of the country under these names, or a long text with the same title, so the next trip there has them too. The checklist is copied into a trip as lines of its own, so changing the standard list doesn't change old trips. Both lists are settings, because which passports somebody has doesn't belong in the code. (A topic "Avoiding smoke" was tried and removed on the same day, D116.)

**D115. Places from the owner's own trip notes come in as normal places** (Anton, 2026-12-27, with the plan of session 13), because the owner picked them. Only ticks make visits. A ticket shows that a journey took place, not what was seen, so it gives a trip its date and nothing more.

**D116. Mirador is for non-smokers, and generic advice stays out** (Anton, 2026-12-27, after reading Vietnam's "Before you go"). A long page on avoiding smoke was no use: it was true for every country, would have been written again for each one, and missed the only place where there had been trouble. It is removed, and so is the topic. What is worth knowing about smoke and other dangers gets a plan of its own ([28](../plans/28-safety-when-travelling.md)). A line about vapes at the border had come in with the visa rules, because the agent had searched for it; no rule had asked for it, and none had forbidden it. Now one does: nothing for smokers, anywhere. "SIM card" became "Phone reception", because which network reaches where is useful, and which SIM card to buy isn't.

**D117. A large import takes its locations from open data, not from the public search services** (2026-12-31). After some hundred names Nominatim and Photon refused to answer, and the app's own lookups need the first of them. Overture Maps and the dump of Wikivoyage are published for use in bulk, have addresses and sites as well, and nothing about the places is sent anywhere. For this import the owner also allowed the rest of December's free calls to Google, and up to 600 in January 2027.

## Proposed, not settled

**P2. Map areas by region.** From the sizes measured in session 01: a region or a small country is a comfortable download at full detail (100 to 600 MB), a large country isn't (2.5 GB for the UK). **Settled by D57** on 2026-12-25: my own areas, and a box drawn on the map.
