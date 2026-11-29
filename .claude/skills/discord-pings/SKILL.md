---
name: discord-pings
description: Build the Discord alerts and reminders of the Jarvis dashboard (Phase 7): secret names, webhook payload limits and safe mentions, the quiet-hours matrix, bundling and dedupe rules, state files, where each job runs (GitHub Actions vs Cloudflare cron), and the time points to test. Use for anything in jobs/alerts.ts, jobs/prices.ts, worker-cron/, lib/alerts.ts, lib/discord.ts, lib/reminders.ts or the Alerts settings tab.
---

# Discord pings (Phase 7)

Plain code only, no Claude, no advice words. Rules win over convenience: research not
advice; never invent a number; free only; secrets never in the repo or logs.

## Secrets and webhooks
- GitHub Actions secrets: `DISCORD_WEBHOOK_URL` = #alerts, `DISCORD_WEBHOOK_URL_2` = #reminders
  (underscore before the 2), `JARVIS_GITHUB_TOKEN` (read/write jarvis-data; was missing on
  26 Nov), optional `ALPHAVANTAGE_API_KEY`.
- Cloudflare Worker secrets (`npm run secrets` in worker-cron/): `DISCORD_WEBHOOK_URL_2`,
  `JARVIS_READ_TOKEN` (read-only fine-grained token, Contents: read on jarvis-data),
  `DISCORD_BOT_TOKEN` (read-only bot for `done` replies: View Channel + Read Message History,
  Message Content toggle) and `JARVIS_WRITE_TOKEN` (Contents read/write on jarvis-data, only
  used to tick what a `done` reply names). Optional var `DISCORD_OWNER_ID`. KV namespace for
  sent ids and open pings. Never commit `.dev.vars`. Bot tokens are passwords like webhooks.
- A webhook URL is a password: never print it (log `webhook …***`), never put it in an
  error message, regenerate in Discord if it leaks. 404 from Discord = webhook deleted: stop.

## Discord payload (docs.discord.com, checked 26 Nov 2026)
POST the webhook URL, JSON. `content` ≤ 2000 chars; ≤ 10 `embeds`; embed title ≤ 256,
description ≤ 4096, ≤ 25 fields (name ≤ 256, value ≤ 1024), footer ≤ 2048, **all embed text
together ≤ 6000**. `flags: 4096` = SUPPRESS_NOTIFICATIONS (silent). **Always send
`allowed_mentions: {parse: []}`**; only the 15% wake line uses `{parse:['everyone']}`.
Strip markdown, links and `@`/`<@…>` from feed text (story titles are untrusted).
429: wait `retry_after` seconds (also header `Retry-After`), retry ≤ 3 times; read
`X-RateLimit-*` headers, don't hard-code limits. Embed colours: up `0x2BB673`, down
`0xE5484D`, plus ▲/▼ in text (never colour alone).

## Where each thing runs
- Alerts: GitHub Actions `prices.yml` every 30 min while ASX or US is open → `jobs/prices.ts`
  then `jobs/alerts.ts`. Cron is UTC and best-effort (odd minutes, never `:00`); the code
  decides market hours with `Intl` (Australia/Sydney, America/New_York) + holiday file.
- Reminders: Cloudflare Worker cron every 5 min (`worker-cron/`). Free plan: 10 ms CPU,
  50 subrequests, 5 cron triggers: read only `reminders/queue.json`, `alerts/settings.json`,
  `schedule/terms.json`.
  Also (Part 3): 1 Discord read of replies while a ping is open; on `done`, tick in
  `todos/items.json` / `habits/log.json` (sha-conditional write) and post one "✅ ticked" line. Skills: workers-best-practices, wrangler, workers-profiling.
- Actions budget ≈ 2,000 min/month; keep total ≈ 1,300 (news 2-hourly, map 6-hourly).

## Quiet hours (Perth; compute from `ROUTINE`/`routineAt`, NOT stored blocks)
sleep 22:00–07:45 (Fri from 20:00 → runs into Sat work → frees Sat 13:00); school
08:20–15:05 Mon–Fri only inside `schedule/terms.json` (from 2027-02-02); Muay Thai Mon/Tue/
Thu 19:00–21:00; work Sat 04:00–13:00. Alerts 5–<15%: held to next free time (school →
15:05). Alerts ≥15%: sent now except school (held to 15:05). Block reminders in quiet time:
dropped. To-do due: held, "(was due 10:00)". Habit (own time): held same day or dropped. Repeat-until-done pings: skipped in quiet time.

## Alert rules
Holdings + watchlist ≥ 5%; ≥ 15% also top-20 S&P 500 and ASX 200 (`market/top20.json`).
|day move| vs previous close. One message per run; held ones release as one digest;
dedupe `TICKER|dir|tier|tradingDate` (tiers 5/10/15/20). Skip `suspect` (>60%), no prevClose,
stale, closed/holiday. Content: ticker, move, price+currency, prev close, time AWST +
exchange, "delayed" (ASX), source, relation to portfolio, top story or "no clear reason
found", footer "Research only. Not financial advice."

## State and data
`alerts/state.json` (job only, write on change), `alerts/settings.json` (synced; thresholds,
lead minutes, habit time, `snoozeUntil`), `reminders/queue.json` (derived, next 48 h),
`schedule/terms.json`, `market/top20.json`, `market/quotes.json`. Each needs a schema, a
`tests/validate.mjs` MAP entry, a `tests/schemas.test.mjs` case and a
`mcp/src/validate.ts` BY_PATH line. Writes skip unchanged files (`DataClient.writeText`).

## Test times (fixtures, never live calls)
21:59, 22:00, 07:44, 07:45, Fri 19:59/20:00, Sat 03:59/04:00/12:59/13:00, Mon 18:59/19:00/
20:59/21:00, school 08:19/08:20/15:04/15:05 (in term, in a break), 18:00, DST change days.
