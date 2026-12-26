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
optional): `snoozeUntil`, `alertPct`, `wakePct`, `leadMinutes`, `habitTime` (default time for new habits),
`remindTimes` (the two quick-pick reminder times, default 17:00 and 20:00). `alerts.state` (written only by
the alerts job): `lastRun`, `sent` (dedupe keys), `held` (queue for quiet hours). `schedule.terms`: school
terms `{id, name, start, end}`. `reminders/queue.json` comes with step 7d.

**Reminders (Part 3):** `todos.items` gains optional `remind`: missing = ping at `dueTime` if it has one
(the old behaviour); `null` = no reminder; `{time:"HH:MM"}` = that time on the due date (works with no
`dueTime`); `{before: 0-720}` = that many minutes before `dueTime`. Either form takes optional
`every` (15, 30 or 60, or null) = ping again every N minutes until the task is done. Any other shape is
refused (for example `{time, before}` together, `every: 10`). `habits.habits` `remindAt` may now be `null`
(no reminder) and gains optional `remindEvery` (15, 30, 60 or null).

**Insider trades (written by `jobs/insiders.ts`, all optional until the first run):** `market.insiders.companies`
(`market/insiders/companies.json`: SEC Form 4 open-market buys and sales, whole US market, one row per person, stock,
side and day) and `market.insiders.politicians` (`market/insiders/politicians.json`: US House members' reports, each
trade an amount range `min`/`max`, never one dollar figure). Both are market-wide, never filtered by holdings, and shared
with the friend's Dashboard. `market.insiders.state` (`market/insiders/state.json`: `built` + `seen`, filing day to the
accession numbers already opened) is the job's own bookkeeping and is never shared. Money and share counts are `null` or
above 0 (0 is refused); the TypeScript shapes are in `app/src/finance/insiders.ts`. `market.insiders.reasons`
(`market/insiders/reasons.json`, written by `jobs/reasons.ts`: trade key to at most three public facts, each with text,
link and date; `[]` = looked up, nothing public; no key = not looked up) follows his holdings, so it is never shared.

**Chats (step J01, written by the app):** `chats.projects` (`chats/projects.json`: projects, and the name and place of every
chat) and `chats.chat` (`chats/<folder>/<chat>.json`: one chat's messages; an answer must have its `model` and `sources`, and
every source a time; its `text` is the short answer, the optional `full` is what More shows). The app checks the same rules in `app/src/chat/core.ts`; `tests/fixtures/chats.json` is tried on both, so
change all three together.

**Morning reads (step J051):** `morning.brief` (`morning/brief.json`, news job: his day and the biggest stories, no share counts or
dollar values) and `morning.latest` (`morning/latest.json`, his own Claude's morning routine: sender and topic only). The schema
holds the shape; the stricter text rules (no email text, amounts, codes, links) are in `jobs/morning-rules.mjs`, used by the
routine's checker and again by the timer before it sends. Change the schema, those rules and `jobs/morning-prompt.md` together.

**Pinned widgets (step J06, written by the app and jarvis-mcp):** `portfolio.widgets` (`portfolio/widgets.json`): settings
records and their history, one settings shape per kind. The same rules in plain words are in
`app/src/finance/widgets/core.ts` (`problem`); `tests/fixtures/widgets.json` is tried on both, so change all three together.
A wrong record is kept and shown as a small error, and never blocks the others.
