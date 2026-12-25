# Can a small model be trusted to read a place's own site?

An experiment for session 11 (2026-12-25). The model never answers from memory: code fetches up to four pages of a place's site, the model picks out facts and quotes the words they rest on, and code checks the quotes. The question was whether a wrong value still gets through.

**Answer: yes for most kinds of facts, if code does the checking. Opening times need a second source.**

## How it was done

- Three sets of places from the owner's collection, 78 in all. The first (24) was picked by hand from less-known places and used to work out the checks. The second (30) and third (24) were drawn at random, and were new to the checks when they were first asked. The second includes places without an official site.
- Every value that passed was compared by hand with the page.
- Two kinds of traps: the pages of another place, and pages with every amount cut out.
- What was fetched and answered stays in `private/lookup/`, because it shows the collection. Only code and totals are here.

## Results

| | Second set | Third set |
|---|---|---|
| Sites that could be read and are about the place | 14 of 30 (11 of the rest have no known site, 5 refused or didn't answer) | 17 of 24 (4 refused, 3 gave no usable page) |
| Values that passed the checks of that moment | 31 | 40 |
| Wrong or out of date among them | 2 | 3 |
| Of these, caught by the checks as they are now | 2 | 2 |

The checks grew after each set, so the last row says that known mistakes are caught, not that there are no others. The Google comparison will use new places and measure it again.

- **Models:** `gemini-3.5-flash-lite` made fewer mistakes than `gemini-3.1-flash-lite`, which turned "book now" into "booking is advised", and gave the times of toilets as the opening times.
- **A wrong page isn't noticed.** Asked about one place with the pages of another, both models answered from them at times. `about_it` has to stop this: with every wrong pairing inside each set (1,024 in all) it let two through at first, and none now. A site that belongs to a group of places can still name one of them in its title.
- **No price was invented** when the amounts were cut out.
- **Typical mistakes:** a rule for hiring something taken for a rule for visitors, the times of a holiday week taken for the regular ones, a season that is over, a combined ticket, a missing Sunday filled in from the other days, "please book" turned into "required", a walk from a car park given as public transport. Each is a case in [tests/test_reading.py](../../tests/test_reading.py).
- **Not caught:** a shop with several branches, each with its own times on one page. This is why opening times are ticked only if two sources agree.
- **OpenStreetMap's opening times**, compared with the site for 11 places: 5 the same, 1 without its season, 5 different.
- **`trafilatura`** instead of the plain text extraction would have lost the words behind 3 of 11 opening times, 9 of 24 summaries and 1 of 17 prices.
- **Limits:** the free tier answers about 15 questions a minute for each model. One lookup is one question.

## Run it

Needs `GEMINI_API_KEY`, an export (`bin/mirador backup` or the app's export) and a file with one name per line.

```sh
uv run python experiments/lookup/run.py collect EXPORT.json NAMES.txt private/lookup/fourth
uv run python experiments/lookup/run.py ask private/lookup/fourth gemini-3.5-flash-lite
```

`collect` asks Nominatim once a second and takes about half a minute. `ask` takes about 4 seconds for each place, because of the limit.
