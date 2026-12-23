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

## Proposed, not settled

**P1. Stack:** Python, FastAPI and SQLite on the server; React and TypeScript in the browser, as in Acervo; MapLibre for the map. Settled in session 02.

**P2. Map areas by region.** From the sizes measured in session 01: a region or a small country is a comfortable download at full detail (100 to 600 MB), a large country isn't (2.5 GB for the UK). Settled in session 09.
