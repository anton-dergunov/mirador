# Plan 17: open questions to settle by testing

Not a session of its own. These are questions that can't be answered on paper, only by using the app. A session that builds the thing in question picks it up from here, and Anton answers after trying it. An answered question moves to [../docs/decisions.md](../docs/decisions.md) and is removed here.

## The rating scale

**Now (provisional, D15):** exceptional, great, good, and "not for me". Anton expects to use this in practice, but five stars are more usual, so this isn't certain.

- **Try:** show both in the mockups (03). Then build the present choice (07), with the other behind a switch in Settings, and rate about 30 real UK places once they are imported (08).
- **Look for:**
  - Is there a place that falls between two levels?
  - Does "good" get used, or does it feel too low for a place that was picked by hand?
  - With two days somewhere, does "exceptional" leave a useful number of places: neither one nor half of the list?
  - Is one negative level enough?
- **To change it:** nothing to convert. Ratings are stored as -1 and 3 to 5; five stars add 1 and 2. Only the control and the filter change.

## One rating

**Now (D15):** one rating, for visited and unvisited places alike.

- **Try:** after the first visits are logged (13), look at places that were very good but don't need a second visit.
- **Look for:** do they get in the way when choosing where to go? If the filter "not visited" solves it, nothing is missing. Otherwise a second value, "go again", can be added without touching the first.

## The categories

**Now:** the first list in [../docs/data-model.md](../docs/data-model.md#category), about 38 entries.

- **Try:** the UK import (08), where Anton agrees the list before it is applied, and browsing (06).
- **Look for:** categories with one or two places, places that could go in three, and whether "Good for" works as a second category or should be something else.
- **The number above which a list groups itself** (R17, about 30): try it on the tablet and on the phone.

## Conflicts

**Now (D20):** asked about field by field. Long texts are not merged.

- **Try:** a few weeks of normal use after session 05.
- **Look for:** how often a question appears, and whether it is ever about two additions to the same note. If so, merge texts that changed in different lines, as Rumbo does.
