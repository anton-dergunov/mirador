# Session 10: pictures

## Goal

Every place can have a picture that Anton chose, picked inside the app.

Covers: R32, R35, R47. Read: `fetch_place_images.py`, described in [../docs/references.md](../docs/references.md).

## Steps

- [ ] Look for candidates on Wikipedia, Wikimedia Commons and the web, on the server.
- [ ] Choose one, ask for more, paste an address, upload my own, or have none.
- [ ] Go through the places without a picture one after another.
- [ ] Keep the full size on the server, stored by checksum, and a size that suits the screen on each device, available offline. A picture added offline waits with its record.
- [ ] Keep the source with each picture, in the record only: the app shows no credits.
- [ ] One characteristic picture for each country, chosen on purpose and never borrowed from a place in it.

Built in session 08: storing and serving originals (`files.py`), `bin/mirador upload`, the picture in lists, tiles and on the page, and a cache of those seen once. The page doesn't know a picture's size before it has loaded, so the text below it moves once; send width and height, which the server has, with the smaller sizes.

Pictures that came with the import are already chosen and are not offered for review.

## Known from session 03

Many of the vault's pictures are small: 195 of 349 files are under 400 pixels on their longer side, because the old script shrank them. That is enough for a list, but blurred as a cover on the tablet. They are the right pictures, so offer a larger copy of the same place, and never replace one without asking.
