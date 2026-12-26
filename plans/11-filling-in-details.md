# Session 11: filling in details

## Goal

Give a name or a link, and get a tidy entry to approve. And see what is proposed where it would stand.

Covers: R18, R24, R45, R46, R49. Read: D7, D48, D53, D81 in [../docs/decisions.md](../docs/decisions.md). The plan below was agreed with Anton on 2026-12-25.

## Context

Two gaps. What agents propose stands on a page of its own, away from where it would belong. And a new place has only name, area, category and location; everything else is typed by hand. In the UK export, 174 of 311 places have no official site and 296 no opening times.

After this session, proposals can be shown inside the lists, and a place's page can look up site, times, prices and access, to be ticked and taken.

**Decided by Anton (2026-12-25)**
- A small Gemini model may help, but only by reading pages that we fetch, never from memory. What it can't find stays empty. Code does as much as possible, and an experiment comes first.
- What the model read is marked with an icon while it is being decided on, and keeps a small warning on the place's page once it is saved. The data model may change for that.
- Google is used in the app too and its data kept, with a switch and a counter.
- Lookup is on a place's page, also right after adding. No round, no command. Few but reliable values matter more than many.
- Driving is of no interest: no car, and no known starting point. "Getting there" stays as a field.

**Measured today, on 20 famous landmarks**
- OpenStreetMap with Wikidata: a website for 19, opening times for 9, a price for none.
- Official sites: 17 of 19 could be read, 2 refused (403). Hardly any has times or prices as structured data, so they have to be read from text.
- Google: one Text Search (Enterprise) returns times and website. 1,000 a month are free, then $35 per 1,000. The month starts on the 1st at midnight Pacific time. We found no field for ticket prices or usual visit length.

## A. Proposals in the lists

Independent of the rest, so it comes first.

- [x] `Filter.proposals?: "with" | "only"` in `web/src/core/library.ts`; "only" counts as filtering, "with" doesn't. The choice is in the filter sheet (`web/src/ui/lists.tsx`), only while something is proposed, and resets when nothing is left.
- [x] **A sibling library, `lib.withProposals()`**, treats proposed places as shown. `shell.tsx` gives it to the lists, search, near me and the map. The normal one stays for guesses, "already there", pictures and counts, so nothing else has to know about proposals.
- [x] Rows, tiles and pins of proposed places get a mark (light bulb; a dashed ring on the map). Counts read "119 · 5 proposed".
- [x] The quiet line "Proposed (n)" turns on "only proposals", which shows them in their areas and groups. One tap in the note above the list changes to "with the collection" or off.
- [x] Accept and Skip lead back to the list where it was. `ProposedPage` and its address go; an old `#/proposed` opens Places.

## B. Experiment: can the model be trusted?

In `experiments/lookup/`, before any app code depends on it. About 20 of Anton's own less-known places: museums, gardens, cafes, small sites. What was fetched and found stays in `private/lookup/`; only code and totals are committed.

- [x] Compare the Flash-Lite models that the key offers (3.5 and 3.1 are listed), on pages fetched by our code. I check every value against the page. **3.5 is the better one**; the totals are in [experiments/lookup](../experiments/lookup/README.md).
- [x] Traps: pages with the prices cut out, and the page of another place. The right answer is nothing. **The model does not notice a wrong page; code has to, and now does for all 1,024 wrong pairings tried.**
- [x] Compare plain text extraction with `trafilatura` (Apache-2.0), which may lose price tables. **It loses sentences that values rest on, so it is not used.**
- [x] Google beside it on the same places: found, right place, times agree. **Useful for the site and the opening times**, also where a site refuses us; its times are not always right either.
- [x] **Bar:** no wrong value may get past the checks in C. A kind of detail that fails is left out. I show Anton the totals before going on. **Opening times are the weak kind** (a chain with several branches; OpenStreetMap is often out of date). Anton decided on 2026-12-25: they are offered like the rest, with a small warning that a model filled them in, because the details are checked again before a real visit. If two sources disagree, both are shown and none is ticked.

## C. The server

**Built on 2026-12-25.** How it works is in [architecture](../docs/architecture.md#looking-up-details); the decisions are D87 to D90.

**Never more than 1,000 calls to Google in a month: a strict limit from Anton.** The free calls are divided in advance (D88): the server 900, `mirador serve` 40, experiments and agents 50, which are written into `private/google-calls.md` (git-ignored) before they are made; read its rules before using the key.

**The warning stays with the value.** Anton checks the details again when a visit is really planned, so the place has to show then which ones a model filled in. He is happy with a change of the data model for it: a fact gets a mark that a model read it, which goes when the text is edited or confirmed by hand. It needs `models.py`, the generated types, `docs/data-model.md`, merging and export.

- [x] `src/mirador/fetch.py`: `Guarded`, `Fetch` and the page reading move out of `pictures.py`, unchanged in behaviour, so that both use the same protection against private addresses.
- [x] `src/mirador/lookup.py`: one function per source, asked at the same time as in `Pictures.search`; a failed one is named. `POST /api/lookup`.
  - **OpenStreetMap** through Nominatim, with its extra tags (one question a second), then Wikidata for the site.
  - **Google**, one Text Search per lookup.
  - **The official site:** from the place's links, else from the sources above. Home page plus at most three pages of the same site about visiting, times or tickets.
- [x] **Right place or nothing:** the name must match, and the position be within 200 m (600 m if the name is exactly the same and it is no shop, cafe or hotel, because a park is large). Without a position yet, a location is offered only if OpenStreetMap and Google agree within 150 m; one that Anton chose when adding counts as known.
- [x] `src/mirador/gemini.py`: one call through `httpx`, no tools and no search, answer in a fixed form, "nothing" allowed for every field. Limited per minute and per day.
- [x] **Checked by code, not by trust:** the model must quote the sentence for each value. A value is dropped unless the quote stands in the fetched page and every number in the value stands in the quote. Page text is data, never instructions.
- [x] **Fields:** official link, summary (only if empty, one or two lines), opening, price, booking, access, duration only if the site states it, and getting there only by train, bus or on foot. Anything about driving or parking is dropped. `note` is never touched.
- [x] **Google's switch and counter:** a shared setting (`googleLookups`), on once a key is there. The server counts its own calls by Pacific month and stops at 900. Settings → "Looking up details" has the switch and says how many calls were used and are left, as totals only (Anton).
- [x] **Keys** come from `.env` (ignored by git, not shipped), or the file that `MIRADOR_LOOKUP_KEYS_FILE` names; `.mirador-deploy.example`, `compose.yaml`, `config.py` and `deploy/README.md` follow. Without a key its source is off.
- [x] **The mark** `byModel` on facts and on the visit length. Editing or "Checked now" removes it (`FactField`, `DurationField`). It isn't shown yet: that is in D.

## D. The app

**Built on 2026-12-26.** How it looks is in [design](../docs/design.md#looking-up-details); the new decision is D91. Tried in the app with the real keys on five public places in London: the right place each time, 2 to 7 seconds, five more calls to Google (15 of the Mac's 40 are used). Opening times differed in all five, if only by a note such as "and bank holidays", so none was ticked. **To watch while using it:** whether that is too careful.

The answer of `POST /api/lookup` is `Row` in `src/mirador/lookup.py`: `sure` false means "don't tick". `closed` says that Google knows the place as closed, for good or for now, and belongs at the top of the panel.

**Tried with the real keys on 2026-12-25**, on six places with ten calls to Google. The model's values were compared with the words they rest on: all true, but one was a rule about children, which code now drops. Google first gave a museum's venue hire instead of the museum; it was not ticked, and is fixed. What it showed, for D:

- `area` has to be a real one, as in `lib.named`: "Around London" is a group, and OpenStreetMap finds nothing there.
- A site can be a page on Facebook or Instagram. The link then gets the kind "social", not "official".
- The National Trust's site lets no program read it, so its places get only what Google and OpenStreetMap know.
- A cafe that OpenStreetMap doesn't know gets nothing without a position, so the panel should then suggest setting the location first.

- [x] **"Look up details"** stands among the small buttons while a place is edited (`More` in `web/src/ui/fields/part.tsx`). After adding a place with a location it starts by itself.
- [x] **One panel** (`web/src/ui/fields/lookup.tsx`): a row per value with tick, source and, where there is one, the present value beside it. Empty fields are ticked; anything that would replace something isn't. Values read by the model have an icon and show their quote on a tap; **the small warning also stays on the place's page once they are saved.** If sources disagree, all are shown and none is ticked.
- [x] **"Take these"** saves all in one change, so one Undo takes it back. Facts get source and month. A site that is linked already isn't offered again.
- [x] Offline, or with nothing found, it says so in one line.
- [x] Settings: the switch for Google and the count. Built with C.
- [x] A visit of less than an hour reads "0.5 hours": say minutes instead (`duration` in `web/src/core/format.ts`).

## E. Pasted links

- [ ] `POST /api/lookup/link` reads the page's title, description and text (YouTube through its oEmbed). The model names the places in it; each name must stand in the text.
- [ ] One name fills the search field on the "Add a place" page, several stand there as buttons. The rest is as today: a card to approve. Nothing is added by itself.
- [ ] Instagram: a profile page could be read today, a real reel is untried. If it refuses, the link is kept and the name asked for, as now.

## F. Driving times

Clear "Getting there" on the eight places that give a driving time, as one change with one undo, after reading the live data again. Anton said yes to exactly these eight on 2026-12-25: Drusillas Park, Dungeness, Howletts, Oare Marshes, Hawk Conservancy Trust, Port Lympne, Cotswold Wildlife Park, Ashdown Forest. Eight others say only "around 50 min from London", without how; they stay unless Anton says otherwise. `docs/agent-places.md` gets the rule for agents.

## Order and stopping points

A, then B, C and D, then E, with F at any time. After each stage: tests pass, the brief is ticked, a commit message is suggested. After A and after D a fresh session can take over from the brief; I offer that if the context has grown large. When the work reaches Google and the key isn't in `.env` yet, stop and wait for it (Anton, 2026-12-25): it is coming, and nothing that needs it is built without it.

At the end: the decisions go to `docs/decisions.md` (from D87), `design.md`, `architecture.md`, `references.md` and `requirements.md` follow (R18, R24, R45, R46, R49), and the brief is closed.

## Verification

- `uv run pytest`: new `tests/test_lookup.py` with played sources. Invented numbers, false quotes, the wrong place and driving are dropped; the counter's month changes at Pacific midnight; Google is never asked when off or at the limit; no key appears in an answer or a log. `test_pictures.py` must still pass after the move.
- `npm test`: the sibling library's lists, counts and search; the normal library unchanged.
- `npm run e2e`: "proposed" rewritten for the switch, and a new "lookup" part with a played server, both in Chromium and WebKit. The parts run side by side.
- By hand with `mirador serve` and the real keys: five places, one cafe among them, and a reel, an article and a video as links.
- Then Anton deploys and tries it on the iPad and the phone.

## Needed from Anton

Done: both keys are in `.env`. For the Google Maps key: billing on, "Places API (New)" enabled, the key limited to that API, and a daily quota of about 50 requests as a second safeguard.
