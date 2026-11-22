# Phase 7 — Alerts + pings (Discord)

All plain code in GitHub Actions. No Claude.

**Market alerts.** After each price job: any holding or watchlist ticker with
|day move| >= 5% → Discord message: ticker, move, price, time, top matching story
("no clear reason found" if none).
**>= 15%** on a holding, a watchlist name, or a top-20-by-market-cap company in the
S&P 500 or ASX 200 (B7) → breaks quiet hours per 00-core B1.5: wakes him at night,
**never during school — held until 15:05**.
Alerts within 10 minutes are bundled into one message.

**Habit ping.** 18:00 Perth: one message listing today's unticked habits (skips if all
done; respects quiet hours).

**Schedule and to-do pings (B7).** Actions cron every 5 minutes reading
`schedule/blocks.json` and `todos/items.json`: ping a few minutes before each schedule
block starts (default 5 min) and when a to-do with a due time is due. All respect quiet
hours.

**Tests** at 21:59, 22:00, 07:45, Fri 20:00, Sat 04:00, 08:20, 15:05, 18:00, plus
school-term on/off.

**Checks (Sahaj):**
- [ ] 5% test at 23:00 arrives 07:45
- [ ] 15% test at 23:00 arrives immediately
- [ ] habit ping at 18:00 lists only unticked habits
- [ ] a block starting soon pings 5 minutes before
