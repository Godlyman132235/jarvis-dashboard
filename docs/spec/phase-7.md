# Phase 7 — Alerts + reminders (Discord)

Full plan and reasoning: vault note "Phase plans/Phase 7 Plan". Skill: `discord-pings`.
All plain code, **no Claude**. Research only, never advice words (buy, sell, hold, target).
Sub-steps: before-7a (merge to main, secrets, first job runs), 7a foundation, 7b price job,
7c alerts, 7d reminders timer, 7e settings + Jarvis + health, 7f optional extras.

## Where things run (decided by Sahaj)
> **Re-check before 7a (27 Nov 2026):** the site moved to **Vercel Hobby**. Vercel Hobby cron
> jobs run at most **once a day** (its "Schedules" at most every 15 min), so the 5-minute
> reminders timer below cannot move to Vercel for free. A standalone free Cloudflare Worker
> (no card) still works for it, separate from the site. Decide with Sahaj at the start of 7a.
- **Alerts** (price-driven): GitHub Actions `prices.yml` every 30 min while ASX or US is
  open → `jobs/prices.ts` (fills `market/quotes.json`, fx, history: the missing 4e) →
  `jobs/alerts.ts` → Discord **#alerts** via secret `DISCORD_WEBHOOK_URL`.
- **Reminders** (blocks, to-dos, 18:00 habits): **Cloudflare Worker cron every 5 min**
  (`worker-cron/`, free plan: 10 ms CPU, 50 subrequests) → Discord **#reminders** via the
  secret `DISCORD_WEBHOOK_URL_2` (**note the underscore**; the GitHub secret cannot be read
  back, so Sahaj pastes it once into Cloudflare with `wrangler secret put`). Reason: a 5-min
  Actions cron would use ~8,600 of ~2,000 free minutes. The Worker reads a tiny
  `reminders/queue.json` (next 48 h) with a **read-only** token `JARVIS_READ_TOKEN`; the
  app, Jarvis (mcp) and the news job keep the queue fresh via pure `planReminders()`.
  KV remembers sent ids. Measure real parse time in 7a; if blocks+todos parse < ~6 ms,
  read them directly instead.
- Actions budget: keep total ≈ 1,300 of 2,000 min: news every 2 h, map every 6 h, prices
  ~700. Use odd cron minutes (GitHub delays :00). Crons are UTC.

## Quiet hours (00-core B1.5, Perth) — compute from `ROUTINE`/`routineAt`, not stored blocks
`quietState(now)` → `{kind: free|sleep|school|muaythai|work, until}`; Fri 20:00 sleep runs
into Sat work, so it frees at Sat 13:00. School only inside terms (`schedule/terms.json`,
Sahaj enters his school's dates; school starts 2027-02-02).
| Message | free | sleep / Muay Thai / work | school |
|---|---|---|---|
| alert 5% to <15% | send | held to next free time | held to 15:05 |
| alert ≥15% | send | **send now** (wakes him) | held to 15:05 |
| block reminder (5 min before) | send | dropped | dropped |
| to-do due (with time) | send | held, "(was due 10:00)" | held to 15:05 |
| habit message (own time) | send | held to next free time same day, else dropped | n/a |
| repeat (until done) | send | skipped (next repeat in free time) | skipped |

## Alert rules
Holdings + watchlist ≥5% (|day move| vs previous close); ≥15% also for top-20 by market cap
of S&P 500 and ASX 200 (`market/top20.json`, research run every 3 months with source+date).
One message per price run (≤10 embeds, "+N more"); held alerts release as one "While you were
away" message (latest value per ticker). Dedupe key `TICKER|dir|tier|tradingDate`, tiers
5/10/15/20. Text: ▲/▼ ticker, move %, price+currency, previous close, quote time AWST +
exchange time, "delayed 20 min" for ASX, source, "you hold/watchlist/top-20", top matching
story (title, outlet, link; markup stripped) or "no clear reason found", footer "Research
only. Not financial advice." Skip `suspect` (>60%), missing prevClose, stale, holidays.
Market hours via `Intl` (Australia/Sydney, America/New_York) + `jobs/market-holidays.json`.

## Reminders
Block 5 min before start (not `source:'routine'`). `alerts/settings.json` `snoozeUntil`
pauses everything.
- **To-do** (Part 3, 29 Nov 2026): `remind` missing → at `dueTime` if it has one (as before);
  `{time:"17:00"}` → that time on its due date (works for date-only tasks); `{before:60}` →
  60 min before `dueTime` (follows the task when its time moves); `null` → none. Not done only.
  Held by quiet hours like before ("(was due 17:00)"). Edited after its reminder time → skipped.
- **Habits**: each habit's own `remindAt` (null = none; new habits take the Settings default,
  `habitTime`, 18:00). Habits sharing a time on a day arrive in one message (id
  `habit|date|HH:MM`). Held same day or dropped, as before.
- **Repeat until done** (`every` on a to-do's `remind`, `remindEvery` on a habit; 15/30/60 min):
  after the first send, again every N min while Sahaj is free, skipping (not holding) quiet
  times, at most 12 a day, stopping at sleep. A to-do not done keeps going each day at its
  reminder time (overdue); a habit only on its own day. Items `chain` = the first one's id,
  `n` = repeat number. Planned inside the 48 h queue like everything else.
- **Reply "done"** (Discord #reminders): a reply to a to-do/habit ping whose text starts with
  `done` ticks it. `done` alone = everything in that ping; `done laundry` = only the ones
  whose name has words starting with the words after `done` (3+ letters; shorter words like
  "it" name nothing, so `done it` = all; a name with "and" is tried whole before splitting). The Worker reads replies with a free Discord
  bot (read-only: View Channel + Read Message History, Message Content toggle on; channel
  found from the webhook itself), only while a ping is open (≤ 48 h), reading only messages
  newer than the last one it read (KV `seen`, ≤ 3 pages of 100 a run); KV writes only on change.
  On a match it ticks the to-do in `todos/items.json` (repeating ones move to their next
  date, as in the app) or the habit in `habits/log.json`, with `JARVIS_WRITE_TOKEN`
  (Contents read/write on jarvis-data only; conditional write on the file's sha, retried
  next run on a clash), remembers the chain in KV so no repeat is sent, and posts one line
  "✅ Laundry ticked." Bots, webhooks and (if `DISCORD_OWNER_ID` is set) other people are
  ignored. Ticking in the app also stops repeats (the queue is replanned).
- **Text** (no mentions, ever): "⏰ Laundry, not done yet (due today)"; repeats "⏰ Laundry,
  still not done (reminder 3)"; held "(was due 17:00)"; habits "⏰ Habits not ticked yet:
  Read, Gym"; a ping with to-dos/habits ends "Reply done to tick it."

## Discord client (`app/src/lib/discord.ts`)
`allowed_mentions {parse: []}` always (feed text must never ping); only the 15% wake line uses
`{parse:['everyone']}`; content ≤2000, embeds ≤10 and ≤6000 chars total; retry on 429 using
`retry_after` (max 3); never log the URL; 404 → stop and report. Webhook URLs are secrets.

## Data (schema + test + validator entry for each)
`market/quotes.json` (widen), `market/top20.json`, `alerts/settings.json` (synced),
`alerts/state.json` (job), `reminders/queue.json`, `schedule/terms.json` (synced).

## Tests
Quiet hours at 21:59, 22:00, 07:44, 07:45, Fri 19:59/20:00, Sat 03:59/04:00/12:59/13:00, Mon
18:59/19:00/20:59/21:00, school 08:19/08:20/15:04/15:05 (term on/off, term break), 18:00, a
DST-change day in New York and Sydney; alert thresholds 4.99/5.00/14.99/15.00, bundling,
hold/release, dedupe, suspect skip, mention stripping, 429 retry; reminders: lead time,
routine skipped, held to-do, habit only unticked, no duplicates on double trigger, snooze;
Part 3: date-only to-do, ticked on another device, held by school, edited after due, `before`
follows a moved time, two habits one time, repeats skip quiet time and cap at 12, reply
`done` / `done <name>` / other text / bot author / stranger with owner set, write clash retry.

**Checks (Sahaj):**
- [ ] 5% test at 23:00 arrives 07:45
- [ ] 15% test at 23:00 arrives immediately (and buzzes the iPhone)
- [ ] 15% test during school waits until 15:05
- [ ] several alerts in one run arrive as one message with the reason or "no clear reason found"
- [ ] a block starting soon pings 5 minutes before; routine blocks never ping
- [ ] habit ping at 18:00 lists only unticked habits
- [ ] Pause stops pings; turning the Cloudflare timer off triggers a health warning
