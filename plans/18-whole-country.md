# Plan 18: show the whole country

Logged on 2026-12-24 from Anton's feedback on the mockup. Not a session of its own yet: session 09 picks it up, or it becomes one if it turns out to be larger.

## What Anton wants

When a country is opened, the map shows the whole country, perhaps highlighted. Today it frames the places saved there. That is a good start, and may stay as an option.

## To clarify

- **Territories overseas.** France, the Netherlands or the USA would shrink to almost nothing if all of their territory had to fit. Show the main part, the part that holds my places, or both?
- **Very large countries**, where my places are close together in one corner.
- **Whole country or my places:** a switch, a second tap, or a rule? One simple way is better than a setting (D22).
- **The highlight:** an outline, a tint, or everything else dimmed? It has to work in dark, in high contrast, and under the pins.
- **Regions and areas of my own** ("Capital & Nearby") have no official border. Do they keep framing their places?

## Technical

- The borders need a source that also works offline and has a licence that allows reuse. [Natural Earth](https://www.naturalearthdata.com) is a candidate: public domain, and small enough to ship with the app. Which borders it draws for disputed areas has to be looked at.
- Work out a frame for each country once and keep it with the borders, instead of on every opening.
