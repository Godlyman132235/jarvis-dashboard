---
name: alerts-discord
description: Build Jarvis's Discord alerts (Phase 7) - stock moves, big world events, major company news, schedule and to-do pings, habit pings - with quiet hours and bundling, plus the click-by-click Discord setup guide for Sahaj. Use for jobs/alerts*, the Discord webhook, quiet-hours logic, or docs/discord-setup.md.
---

# Alerts on Discord

Spec: `docs/spec/phase-7.md`, quiet hours in `docs/spec/00-core.md` B1.5. All plain code in
GitHub Actions (no Claude). Thresholds and price maths: market-data-integrity skill.

## What pings Sahaj
1. **Stock moves:** holding or watchlist |day move| ≥5%. ≥15% on holdings, watchlist, or
   the top 20 by market cap in S&P 500 and ASX 200 breaks sleep/Muay Thai/work quiet hours
   (never school; held until 15:05).
2. **Major company news** for holdings/watchlist/private watchlist, even without a big move:
   CEO/founder or key exec joins or leaves (Sahaj's example: Jensen Huang returning to
   Nvidia), M&A, IPO, guidance change, major lawsuit or regulator action, earnings surprise.
   Detected from finance news stories tagged with the ticker + an event keyword list.
3. **Big world events:** war starts or escalates, major disaster (GDACS red, M7+ quake),
   economic shock (emergency rate move, currency crash, default), affecting India, Australia,
   USA or his holdings. Needs 3+ outlets (badge "Confirmed") so rumours don't ping.
4. Schedule block starting in 5 min; to-do with a due time now due; 18:00 unticked habits.

## Message format (2–3 lines, never one)
```
🔺 NVDA +7.2% · US$142.10 · 10:42 pm AWST
Why: Jensen Huang confirms return as CEO (Reuters, Bloomberg +4 outlets)
Open: <link to story> · <link to stock page>
```
World/company events use 🌍/🏢 and "Possible exposure: TICKERS". No reason found → "Why:
no clear reason found yet". Research only, never "buy/sell".

## Rules
- Quiet hours per B1.5, Perth time; school only in term (`schedule/terms.json`). Held
  alerts go out in one bundle at the next allowed time.
- Bundle alerts within 10 minutes into one message. Never repeat the same alert within a
  day unless it moves another 5%.
- Webhook URL only in GitHub Actions secret `DISCORD_WEBHOOK_URL`.
- Tests: 21:59, 22:00, 07:45, Fri 20:00, Sat 04:00, 08:20, 15:05, 18:00, term on/off;
  5% at 23:00 → 07:45; 15% at 23:00 → now; 15% at 10:00 school day → 15:05.

## Setup guide (write as docs/discord-setup.md, Sahaj has no server yet)
Click by click, with what he should see after each step:
1. Install Discord on iPhone and Mac, sign in.
2. Tap **+** → Create My Own → For me and my friends → name it "Jarvis".
3. Make channels `#alerts` (stocks, world, company) and `#reminders` (schedule, to-dos, habits).
4. Channel ⚙ → Integrations → Webhooks → New Webhook → name "Jarvis" → Copy Webhook URL
   (one per channel).
5. GitHub → jarvis-dashboard → Settings → Secrets and variables → Actions → New secret:
   `DISCORD_WEBHOOK_URL` and `DISCORD_REMINDERS_URL`. Never paste them anywhere else.
6. iPhone Settings → Notifications → Discord → Allow; in Discord set the server to "All messages".
7. Run the "Test alert" Action; a test message should appear within a minute.
