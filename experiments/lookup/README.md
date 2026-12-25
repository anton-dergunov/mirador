# Can a small model be trusted to read a place's own site?

An experiment for session 11 (2026-12-25). The model never answers from memory: code fetches up to four pages of a place's site, the model picks out facts and quotes the words they rest on, and code checks the quotes. The question was whether a wrong value still gets through.

**Answer: yes for most kinds of facts, if code does the checking. Opening times are the weakest kind, so the app shows a warning beside them.**

## How it was done

- Four sets of places from the owner's collection, 102 in all. The first (24) was picked by hand from less-known places and used to work out the checks. The second (30), third (24) and fourth (24) were drawn at random, and were new to the checks when they were first asked. The second and fourth include places without an official site. Google was asked about the fourth.
- Every value that passed was compared by hand with the page.
- Two kinds of traps: the pages of another place, and pages with every amount cut out.
- What was fetched and answered stays in `private/lookup/`, because it shows the collection. Only code and totals are here.

## Results

| | Second set | Third set | Fourth set |
|---|---|---|---|
| Sites that could be read and are about the place | 14 of 30 (11 of the rest have no known site, 5 refused or didn't answer) | 17 of 24 (4 refused, 3 gave no usable page) | 12 of 24 |
| Values that passed the checks of that moment | 31 | 40 | 26 |
| Wrong or out of date among them | 2 | 3 | 2 |
| Of these, caught by the checks as they are now | 2 | 2 | 2 |

The checks grew after each set, so the last row says that known mistakes are caught, not that there are no others. About one value in fourteen was wrong on places that the checks had never seen, so a warning beside these values is right.

- **Models:** `gemini-3.5-flash-lite` made fewer mistakes than `gemini-3.1-flash-lite`, which turned "book now" into "booking is advised", and gave the times of toilets as the opening times.
- **A wrong page isn't noticed.** Asked about one place with the pages of another, both models answered from them at times. `about_it` has to stop this: with every wrong pairing inside each set (1,024 in all) it let two through at first, and none now. A site that belongs to a group of places can still name one of them in its title.
- **No price was invented** when the amounts were cut out.
- **Typical mistakes:** a rule for hiring something taken for a rule for visitors, the times of a holiday week taken for the regular ones, a season that is over, a combined ticket, a missing Sunday filled in from the other days, "please book" turned into "required", a walk from a car park given as public transport, times without saying that it is only open at weekends, "the fastest way" turned into "advised". Each is a case in [tests/test_reading.py](../../tests/test_reading.py).
- **Not caught:** a shop with several branches, each with its own times on one page. This is why the app warns that a model filled them in, and ticks nothing where two sources disagree.
- **OpenStreetMap's opening times**, compared with the site for 11 places: 5 the same, 1 without its season, 5 different.
- **Google**, one question for each of the 24 places of the fourth set: 18 found, each the right one; the other 6 were not found by name and position. 10 of the 18 came with opening times. For the 7 that the site also gives, 5 are the same and 2 differ in the days. It knows sites that OpenStreetMap lacks or has out of date, and gives times where the site refuses us. A large place may be up to 500 m from the owner's pin.
- **`trafilatura`** instead of the plain text extraction would have lost the words behind 3 of 11 opening times, 9 of 24 summaries and 1 of 17 prices.
- **Limits:** the free tier answers about 15 questions a minute for each model. One lookup is one question.

## Run it

Needs `GEMINI_API_KEY` and `GOOGLE_MAPS_API_KEY`, an export (`bin/mirador export -o EXPORT.json`) and a file with one name per line.

```sh
uv run python experiments/lookup/run.py collect EXPORT.json NAMES.txt private/lookup/fourth
uv run python experiments/lookup/run.py google EXPORT.json private/lookup/fourth
uv run python experiments/lookup/run.py ask private/lookup/fourth gemini-3.5-flash-lite
```

`collect` asks Nominatim once a second and takes about half a minute. `google` asks once for each place, keeps the answers and never asks again for the same set; it stops at 50 calls a month, because the rest belongs to the app. `ask` takes about 4 seconds for each place, because of the limit.
