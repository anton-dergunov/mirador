# Plan 17: open questions to settle by testing

Not a session of its own. These are questions that can't be answered on paper, only by using the app. A session that builds the thing in question picks it up from here, and Anton answers after trying it. An answered question moves to [../docs/decisions.md](../docs/decisions.md) and is removed here.

## The rating scale

**Now (D15):** one to five stars, with one and two for a place that turned out not to be for me.

- **Try:** rate about 30 real UK places; they are in the app since 08.
- **Look for:** do one and two stars really say "not for me", or is a separate mark missing? Are three stars used, or do they feel too low for a place that was picked by hand? With two days somewhere, do five stars leave a useful number of places?

## One rating

**Now (D15):** one rating, for visited and unvisited places alike.

- **Try:** after the first visits are logged (13), look at places that were very good but don't need a second visit.
- **Look for:** do they get in the way when choosing where to go? If the filter "not visited" solves it, nothing is missing. Otherwise a second value, "go again", can be added without touching the first.

## Long lists of ideas

**Now:** a grouped area opens with all its groups unfolded. The vegan places that the notes give only as account names are one page on their city (D54).

- **Try:** browse the largest area of the UK, on the tablet and on the phone.
- **Look for:** should an area with many places start with its groups folded, and from what number on? Should ideas ("one of forty cafes") be told apart from places worth a journey, or do rating and category do that?
- **Then:** Anton chooses among the vegan places, and those become places of their own.

## The categories

**Now:** the first list in [../docs/data-model.md](../docs/data-model.md#category), about 38 entries. Since session 23 they can be changed in Settings → Categories.

- **Try:** browse the UK's places, imported with this list (08).
- **Look for:** categories with one or two places, places that could go in three, and whether "Good for" works as a second category or should be something else.
- **The number above which a list groups itself** (R17, 30 to start with): it can be changed in Settings since 06. Since 07 each list also has its own button for it. Is the number still needed then? Try it on the tablet and on the phone.

## Conflicts

**Now (D20):** asked about field by field. Long texts are not merged.

- **Try:** a few weeks of normal use after session 05.
- **Look for:** how often a question appears, and whether it is ever about two additions to the same note. If so, merge texts that changed in different lines, as Rumbo does.

## The word "Ideas"

**Now:** trips without a date stand under "Ideas", between "Planned" and the past ones.

- **Try:** trips in the app.
- **Look for:** does it fit a trip that is planned in detail but has no date yet?

## Trips

**Now (D111 to D114):** stops with nights, a thin strip above them, days only when asked for, and "Before you go".

- **Try:** plan a week with three cities on the iPad; tick a place in airplane mode on the phone; read Vietnam's "Before you go".
- **The strip:** does it help to see how the days are divided, or is it only decoration?
- **The checklist:** is one list for every trip right, or does each country need its own? Does it repeat what the topics say already?
- **Avoiding smoke:** are these the steps that help on the spot? What did you do that isn't there?
- **After a tick:** is it right that the field for a word about it waits for a tap?
- **Tick all:** useful, or too easy to press?

## How editable parts are marked

**Now:** a soft tint, or a dashed outline: Settings → Edit marks. Both have even spacing and move nothing. E-ink always has the outline.

- **Try:** both, on the iPad and on the phone.
- **Then:** remove the other one: `marks` in `web/src/core/prefs.ts`, its switch in `web/src/ui/settings.tsx`, and its rule in `web/src/styles/edit.css`.

## Do the guesses fit?

**Now (D66):** rules choose the area and the category of a new place.

- **Try:** add places as they come, at home and outside.
- **Look for:** how often the area or the category has to be changed, or is missing, and for which kind of place. That decides about the small model ([24](24-guesses-by-a-model.md)). Until session 23 every park and garden was guessed as a theme park; that is mended.

## Do these earn their place?

- **Practical details** (opening times, prices, access). Anton isn't sure they are needed beside note and description. They are folded, and there only when a place has some. The import has filled them for the wildlife parks and a few others: look again.
- **The large text editor.** Is it needed, or is writing in place enough?
- **"What's on".** Is the list of programmes used?

## The highlight of a country

- **Is it too much, too little, or right?** On each device: light, dark, and e-ink on the Boox. Anton found the first line too strong, so it is fainter now. The strengths are a few numbers at the top of `web/src/map/MapView.tsx`.
- **Is the room around the places enough** (15% on each side)?
- **The colours on the first page:** do they stay on?

## Pictures

**Now (D82):** at most 800 pixels on the longer side, one size for lists and pages.

- **Is it sharp enough** on the iPad without the map, where the picture is widest?
- **Do long lists scroll well on the Boox?** If they stutter, a second, smaller size for lists helps.
- **Are the first few found usually enough,** or is "More" needed for most places? That says whether the words that are looked for should change (`wordsFor` in `web/src/lookup/pictures.ts`).

## Looking up details

**Now (D89):** opening times are ticked beforehand only when nothing speaks against them. On the five places tried, the sources always differed, if only by a note such as "and bank holidays", so none was ticked.

- **Try:** look up ten places that you know.
- **Look for:** is that too careful, so that you tick nearly the same thing every time? Then small differences could count as agreement.
- **Pasted links:** paste or share the reels and articles you would save anyway. Are the right places offered? Do long lists of buttons get in the way?

## Not checked on the devices yet

Left from session 10: a photo from the phone's camera added in airplane mode, then online again, seen on the other device.

Left from session 07: typing on the Boox; an edit in airplane mode, then online again; browsing in airplane mode.

Left from session 21, the map without internet:

- **Keep a small area** on the iPad, the iPhone and the Boox. Then airplane mode, close the app and open it: are the area, the coarse map around it, and the names there? Names are drawn with the device's own fonts; if they are missing somewhere, the packed fonts of the test app come in (D11).
- **Internet, but not the server:** map, places and edits, also in an area never opened before.
- **From the globe to a street on the old iPhone:** is the pause of up to 0.9 s gone?
- **Do the files stay for days?** In the installed test app of session 01: Report → Check the files.

## Routes in other apps

**Now (D99):** GPX is written as tracks, and "Save file" stands beside "Share" (session 12).

- **Try:** on the iPhone and on Android, share a stage from Mirador to the apps in use, and save one and open it from there. Copy one to the eTrex 30, whole and as a single stage.
- **Look for:** does each app take the file, and does the eTrex show all of a long trail? If it cuts one off, a file for it needs fewer points.

## A trail's page

**Now (D105, D106):** the guide is the last thing on the page, and near the route means 5% of its length, from 500 m to 2 km on foot and to 5 km on wheels.

- **Try:** plan a day or two of the West Highland Way with its page, and decide by the overview whether to do the Ha Giang Loop.
- **Look for:** is the guide found at the end, or should it stand right below the route? Are places missing from "near the route", or are there too many? Do the thin lines help on the map of a country, or get in the way?
