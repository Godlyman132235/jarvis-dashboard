# Schemas

One JSON Schema per data file in `jarvis-data` (shapes from `docs/spec/00-core.md` B3).
`npm test` checks them, and checks the real `jarvis-data` folder next door, so a
malformed data file fails loudly instead of showing a wrong number in the app.

Run on its own: `npm run validate-data` (set `JARVIS_DATA=/path` to point elsewhere).

**Shapes B3 named but did not define** — written here for the first time, so change them
here if Phase 4 needs something different:
- `market.quotes` — ticker → `{price, currency, change, changePct, asOf, source, stale}`
- `market.history` — daily candles `{time, open, high, low, close, volume}`, oldest first
- `market.fx` — pair (e.g. `AUDUSD`) → `{rate, asOf, source, stale}`
- `watchlist` (Phase 4) — adds `id`, `source` (required: who says the company belongs there),
  `sourceUrl`, `ipo` (private rows), `asOf`, `researched`, `updated`; `industry` is one of
  defence, energy, banking-fintech, ai-tech, healthcare, entertainment, other.
- `holdings.lots` (Phase 4) — adds optional `note` and `updated` (for the item merge).
- `schedule.template` — `{id, title, category, day 0-6, start "HH:MM", end "HH:MM"}`

`asOf`/`source` are required on every price and rate, because B1.2 says no figure exists
without a source and a time.

`news.stories.section` only allows `finance` and `world`, and `badges` only the three
from note 03. Adding a section means editing the enum — deliberately, so a typo fails.

`widget.json` keys are all optional: the Phase 0 skeleton is `{}` and jobs fill it in.
