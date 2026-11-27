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

**News (Phase 5):** `news.outlets` items carry `id`, `region`, `desk`, `via` (rss | google-news),
`raterUrl`, `raterUpdated`, `factual`, `questionable`. `news.stories` items carry `regions[]`
(IN/AU/US/WORLD), `topic`, `first`, `last`, `score`, `blindSide`; `section` is the bar type
(`world` = far-left/far-right, `finance` = bearish/bullish). `news.meta` (new) records each job
run and feed health. `news.summary` adds `framing {left,right}` and `sentiment` + `sentimentReason`
("Claude's read", only when Alpha Vantage gave no score).

`widget.json` keys are all optional: the Phase 0 skeleton is `{}` and jobs fill it in.

**Phase 7 (alerts):** `market.quotes` is widened (`prevClose`, `name`, `exchange`, `fetched`, `delayed`,
`suspect`). `market.top20` is a list of `{ticker, name, index, rank, marketCap|null, source, asOf}`, one row
per company, source + date on every row (re-researched every 3 months). `alerts.settings` (synced; all keys
optional): `snoozeUntil`, `alertPct`, `wakePct`, `leadMinutes`, `habitTime`. `alerts.state` (written only by
the alerts job): `lastRun`, `sent` (dedupe keys), `held` (queue for quiet hours). `schedule.terms`: school
terms `{id, name, start, end}`. `reminders/queue.json` comes with step 7d.
