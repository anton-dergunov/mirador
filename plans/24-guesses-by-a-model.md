# Session 24: guesses by a small model

Only if use shows the need (D66, D72). First ask Anton how often the rules' guess of area or category was wrong or missing ([17](17-open-questions.md)). If rarely, drop this.

- [ ] Only when the rules can't tell: `POST /api/suggest`, in a new `src/mirador/suggest.py`, through `httpx`. The card never waits for it, and it never replaces a choice Anton made. After 4 s, or on any error, the rules' answer stays. Only existing areas and categories are accepted as an answer. At most 100 calls a day.
- [ ] Settings: `MIRADOR_GEMINI_KEY_FILE` (the key that Watchlist uses, agreed with Anton) and `MIRADOR_GEMINI_MODELS`, a list tried in order, because the free quota of one model can be used up. Deploy copies the key as it does the backup token; it is never printed, logged or committed. Ask the service which models the key offers. Start with `gemini-3.5-flash-lite`, then `gemini-3.1-flash-lite`; Anton remembers a 3.8, which goes first if it exists.
- [ ] What it sees: the name of the new place, and the names of areas and categories. Never notes, ratings or visits.
- [ ] `.mirador-deploy.example`, `deploy/compose.yaml` and `deploy/README.md` know the new settings.
