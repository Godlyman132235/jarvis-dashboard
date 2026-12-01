# Build log

One line per session: date, phase, what changed, anything learnt.

- 2026-11-22 — Phase 0, sub-step 1: created the code folder (app/worker/mcp/jobs/tauri),
  CLAUDE.md, .gitignore, README, and split note 08 Part B into docs/spec/ (00-core + phase-0..9,
  with the round 3 answers folded in). No app code yet.
- 2026-11-23 — Phase 0, sub-steps 2-3: pushed `jarvis-dashboard` to GitHub (private);
  created private `jarvis-data` with the B3 skeleton (empty, nothing invented);
  added 15 JSON Schemas + `npm test` (6 tests) that also validate the real data repo.
  B3 left `market/quotes`, `market/history`, `market/fx` and `schedule/template`
  undefined — shapes chosen in `schemas/README.md`. Payments rule confirmed as written.
- 2026-11-23 — Phase 0, sub-step 4: Cloudflare Pages project created and hello page
  deployed to https://jarvis-dashboard-bew.pages.dev (200, verified). Stayed on legacy
  Pages rather than Workers static assets so Access can lock a `.pages.dev` host for free.
  Access policy is Sahaj's own dashboard step — the page is public until he does it.
- 2026-11-24 — Phase 0, sub-step 5: Cloudflare Access dropped (Zero Trust needs a card). Added a free
  password lock: `functions/_middleware.js` (HMAC-signed 400-day `__Host-` cookie, fails shut without
  secrets) + 10 tests. `SESSION_KEY` set; `SITE_PASSWORD` set by Sahaj. Learnt: Pages Functions need
  `compatibility_date` in wrangler.toml or the upload fails ("node:stream"). **Phase 0 marked done**
  at Sahaj's request; his two lock checks in docs/spec/phase-0.md still to tick.
- 2026-11-24 — Phase 1, all sub-steps in one session at Sahaj's request: Vite/React/TS/Tailwind/Motion app in
  `app/` (home grid 18/32/32/18, phone order Now→To-do→Portfolio→Finance→Map→World, honest placeholders,
  shared-element full pages, To-do tabs/quick add/repeat/subtasks/sections/labels/saved filters, habits with
  streaks, Settings, GitHub sync to jarvis-data with 3-way merge, PWA + offline). Schemas widened
  (todos.items custom fields, new todos.settings). 20 Todoist tasks staged in gitignored `app/public/seed/`,
  imported only when Sahaj taps "Import all". 22 app tests + 16 schema tests pass. Not yet deployed.
- 2026-11-24 — Phase 1 fix: tasks are now created only in one "New task" section (top of the home To-do
  rail; full form: name, description, date, time, priority, categories, repeat, labels; Q opens it). Quick-add
  boxes removed. Every task row shows an "Edit" button on hover (always shown on touch) that opens the editor.
  Creating and editing share the same pickers (`app/src/todo/fields.tsx`). Installed skill
  vercel-labs web-design-guidelines (reviewed: text rules only). 25 app tests pass.
- 2026-11-25 — Phase 2 (2a–2d in one session at Sahaj's request): `mcp/` jarvis-mcp server with the 10
  spec tools (SDK v2, Keychain token, schema-checked safe writes with clash retry, reuses app/src/lib
  logic), `jobs/snapshot.ts`, card validator + `docs/spec/cards.md`, requests schema, Ask Jarvis
  bubble (iPhone keyboard lift from research, offline queue, request list with answers), registered
  in Claude Code (connected) and `~/Roamies/Data/mcp.json`, Roamies skill `jarvis-requests`. Faint
  text raised to #83849A for WCAG AA. Verified: 16 schema + 25 app + 17 server tests, stdio smoke
  test, live read/write round-trip on jarvis-data, browser E2E against a fake GitHub. Not done (need
  Sahaj): Keychain token, deploy (blocked by permission check), Roamies restart.
- 2026-11-25 — Phase 3 (3a, 3b, 3c, 3e in one session): FullCalendar 7.1.5 week/3-day/day/month page
  (drag create/move/resize, repeats with this/following/all, routine faded+hatched, Google keys
  c/t/j/k/d/w/m/z), pins on blocks/times/days + filter, standard week, hours-per-category chart, Today
  and Now strips with real blocks, Settings → Schedule, schemas widened (+pins, marks), sync of 5
  schedule files, jarvis-mcp list_blocks/add_block/move_block/delete_block/find_free_time + snapshot.
  Verified: 16 schema + 45 app + 24 server tests, build, smoke, live read, browser run. 3d (Reconnect)
  blocked: no Compass calendar linked in Reconnect. Not deployed.
- 2026-11-26 — Phase 4 (4a–4d + MCP; 4f started): price/filings proxy in worker/src/proxy.js served as a
  Pages Function at /api/* behind the password lock (Yahoo chart, Frankfurter FX, SEC EDGAR facts/filings/
  Form 4, House disclosure index) and inside `npm run dev`; holdings maths in cents (AUD at buy-date vs today's
  rate, totals from summed dollars), Settings → Holdings, Portfolio terminal page (command bar, NDX/SPX/XJO/
  AUDUSD strip, benchmark chart 1D–Since buy with time-weighted "Mine" line, holdings table), home 1D chart,
  watchlist by industry + research run (5 major + 3 emerging each, SEC industry code / Yahoo listing date
  as source; found Anthropic listed on Nasdaq 19 Nov 2026), stock page (price+volume, P/E, P/S, market cap,
  current/quick ratio, avg volume/value traded, P/E and liquidity history, 5y statements, 8 quarters EPS,
  Form 4 insiders, filings), Congress panel (House PTR index), jarvis-mcp get_quote/get_stats/watch_ticker/
  add_lot + portfolio in snapshot. lightweight-charts 5.2.0 added (spec chart library). Verified: 24 root +
  74 app + 30 mcp tests, smoke (19 tools), builds, live browser run 390/1440. Not built: 30-min price job
  (4e), estimates/next earnings (needs free Alpha Vantage key), 13F holders, supply chain parsing, Congress
  trade lines (PDF reader package blocked pending Sahaj's OK). Not deployed.
- 2026-11-26 — Phase 5 (news): 50 outlets with MBFC ratings read that day (4 not rated, 7 questionable:
  hollow dot, never count toward Confirmed), feeds checked live (49/50 working; Guardian AU 403). Plain-code
  pipeline in app/src/news (RSS/Atom parse, grouping with name veto + 2-headline rule, majority-vote region/
  topic, sport/celebrity skipped, badges per skill, neutral headline/description pick, ranking with holdings
  boost, id carry-over), Alpha Vantage NEWS_SENTIMENT path (per-ticker first) used when a key is set.
  jobs/news.ts + hourly GitHub Actions workflow write news/stories.json + news/meta.json (skips unchanged);
  `npm run dev` builds the same stories live at /api/news. App: home Finance panel (holdings/watchlist/
  economy, click a chart line to filter, news marks on lines) and World panel (India/Australia/USA/World/
  Geopolitics), full News page (7 sections, topic chips, lead + grid), story page (summary or feed
  description, left/right framing, large bar with rater names, headlines left→right linking out).
  jobs/summaries-prompt.md (24 lines). Jarvis snapshot adds top headlines. Verified: 92 app + 24 root +
  31 mcp tests, smoke, builds, data check, live browser run 390/1440. Incident: Phase 4 test lots had
  synced to real jarvis-data via the Playwright browser's token; deleted (jarvis-data 97066e9).
  Not done: job secrets + first run (Sahaj), summary cloud task schedule (Sahaj's OK), Alpha Vantage key.
- 2026-11-26 — Phase 6 (H1, H2, 6a–6e): H1 news-job guard (<70% feeds keeps last good, stale), Alpha
  Vantage once a Perth day, stable compact files, >1 MB raw reads + 304 conditional sync, day-file
  summaries (7-day prune), summary/snapshot trust boundary, CSP _headers, SW ok-only caching, Todoist
  seed out of builds, ci.yml. H2 ErrorBoundary + lazy pages (main 692→445 KB), stale/source on portfolio
  totals, tappable rater dots + caption, storage-full guard, phone input/tab/sheet fixes, chart zoom kept,
  story overlay history/inert. 6a maplibre-gl 6.19.0 (lazy, worker via setWorkerUrl), map core + real
  fixtures (USGS, GDACS, EONET, NWS, IODA, adsb.lol, GDELT), gazetteer (429 places), story geo, map
  schemas, /api/map/live, jobs/map.ts + map.yml. 6b–6e map page (layers rail with freshness/limits,
  24H/48H/7D, search, globe, pin card, what changed, hotspots with parts, holdings overlay, licences),
  home map (desktop live, phone SVG), pin ↔ story links, economic layer, Jarvis get_map_events /
  get_hotspots + snapshot lines. Verified: 25 root + 105 app + 37 mcp tests, smoke (21 tools), builds,
  data check, live dry run of the map job (10/11 layers; bases over 900 KB → capped), browser 390/1440.
  Needs Sahaj: merge to main + JARVIS_GITHUB_TOKEN secret, first runs. 6f waits for AISStream/FIRMS keys.
- 2026-11-27 — Phase 8 (8b–8e, finished after a usage cut-off on 26 Nov): widget.json (schema widened, pure
  buildWidget/fit/pickPortfolio in jobs/widget.ts, writeWidget at the end of the news and map jobs and in
  Jarvis's refreshSnapshot, the app's WidgetWriter), Status board (healthOf in app/src/lib/health.ts,
  Settings → Status, `written:` line in snapshot.md), Glance page `#/glance`, Tauri 2 Mac app in tauri/
  (opens the live site, fallback page, hide-on-close, window memory, single instance, links to the
  browser, menus, Cmd+1…6, menu-bar item reading widget.json with the Keychain token in Rust, Glance
  window, open at login), Scriptable widget widgets/jarvis.js, guides docs/mac-app.md and
  docs/widget-setup.md. Audit fixes: widget writer timer never fired while open, old portfolio kept after
  lot changes (now a lots fingerprint; no holdings clears), GitHub errors shown as "not set up yet", asks
  past 25 files not counted, Glance partial totals, news "Stopped" every morning, "tomorrow" for blocks
  days away, Esc/Q in Glance, no retry, writes from a not-yet-synced device, price-only writes every
  minute (now 15 min), tray menu rebuilt every minute. /code-review (9, all fixed): app wrote an old
  schedule and old "all ok" health (now rebuilt and re-checked at save), jobs saved widget.json without a
  clash check (DataClient.rewrite), menu bar never said "(old)" for a 6 h old file, news "Late" because
  meta.json is re-saved every 2 h (news ok now <4 h), edits waited behind a 15-min price timer, Glance
  hid GitHub errors, "Open Status" did nothing when already on that hash, price time now shown in the
  menu bar and on the iPhone widget. /security-review could not run (no origin/HEAD); reviewed by hand.
  Found live: the site redirects to Cloudflare
  Access although the docs say it was dropped; the Mac app now allows that one login host. Verified:
  31 root + 117 app + 47 mcp + 6 Rust + 6 widget-script tests, both typechecks, app build, mcp smoke
  (21 tools), screenshots 390/1440 and Glance 330 (writes blocked). Not done (needs Sahaj): 8a (merge/push, JARVIS_GITHUB_TOKEN, deploy,
  remove Access), OK for @tauri-apps/cli then `npm run mac:install`, iPhone setup. Overview of the whole
  project: vault note "overview.md".
- 2026-11-27 — Hosting moved from Cloudflare Pages to Vercel Hobby (free, no card): password lock
  ported to root `middleware.js` + `api/_lib/lock.js` (same HMAC check, same `__Host-jarvis` 400-day
  cookie, renewal, 1.5 s wrong-password wait, /__logout, fails shut); price proxy moved unchanged to
  `api/_lib/proxy.js` (Cloudflare `cf` fetch hints dropped) behind `api/price.js`, with `/api/:path*`
  rewritten to it so the app's calls are unchanged and good answers cached on Vercel's CDN for their
  own max-age; `vercel.json` (build app/, output app/dist, SPA fallback, CSP/security headers from the
  old `_headers`). Removed wrangler.toml, functions/, worker/, app/public/_headers. Live address is a
  placeholder `https://jarvis-site.invalid/` (Mac app, fallback page, iPhone widget, docs) until Sahaj
  gives the Vercel address; the Cloudflare Access exception is gone from the Mac app. docs/deploy.md is
  now the click-by-click Vercel setup (SITE_PASSWORD, SESSION_KEY). Flag: Vercel Hobby crons run once a
  day, so Phase 7's 5-minute reminders need a decision (note in phase-7.md). Verified: 38 root (lock,
  proxy, api/price, vercel.json) + 117 app + 47 mcp + 6 Rust + 6 widget tests, both typechecks, build.
  Not done: first Vercel deploy (Sahaj, after merging the PR), real address swap.
- 27 Nov 2026 · Mac app bundles the built app (app/dist at tauri://localhost) instead of opening the live site; `/api/*` goes to a local Node price helper (tauri/proxy/server.mjs, same proxy code, 127.0.0.1:47321, Jarvis window only, stops with the app); page gets no IPC permissions; fallback page removed; spec/skill/guide updated. Verified: 43 root (5 new helper) + 120 app (3 new) + 8 Rust (2 new) tests, typecheck, `npm run mac:install`, real window's chart loaded through the helper (Origin tauri://localhost), helper exits when the app quits.
- 27 Nov 2026 · "[NO DATA: connect jarvis-data]" diagnosed: the Mac app's Sync isn't connected (own storage), and news/map never ran: no jarvis-data token exists (no Keychain item jarvis-mcp/github, no Actions secret JARVIS_GITHUB_TOKEN); manual runs 45943273789 (news) and 45943277959 (map) failed on the empty token; no prices job exists (Phase 7a), live prices come from the Mac helper. Added `npm run token:actions` (Keychain → Actions secret, refuses empty), Actions-specific missing-token message in the jobs, tests for it and for reading news/map from jarvis-data; guide step 3 now click by click. Verified: 43 root + 133 app + 50 mcp tests, typechecks. Needs Sahaj: make the token (mac-app.md step 3), then rerun the jobs.
- 27 Nov 2026 · Portfolio chart hover (redo): a gray guide on every line at that line's own % at the hovered time, with its % on the axis, plus a legend of real price/value, % change and exact Perth time (idle: latest + own time); daily bars match by trading day (ASX/US stamps differ), intraday stays exact so a closed market says [NO DATA: no price at this time]; daily axis shows the date only. Verified: 136 app + 43 root tests, typecheck, 1440px 1M hover screenshot (no holdings in the test browser, so Mine is unit-tested only; date-only axis label not re-shot).
- 28 Nov 2026 · Vercel install fix: `vercel.json` installCommand now `npm ci --omit=dev --no-audit --no-fund && cd app && npm ci --no-audit --no-fund` and buildCommand `cd app && npm run build` (Vercel build failed on `npm ci --prefix app` with "can only install with an existing package-lock.json"; the lock is committed and `npm ci --prefix app --dry-run` passes locally). Verified: JSON parses, dry run clean; real proof is the next Vercel deploy.
- 29 Nov 2026 · Part 1c: placeholder `jarvis-site.invalid` replaced by the live address `https://jarvis-dashboard-1389.vercel.app` (widget SITE, lock/proxy tests, Mac app not-allowed test, deploy guide, 00-core, phase-8, CLAUDE.md); live address answers with the Locked page (password set). Verified: 58 root tests pass.
- 29 Nov 2026 · Part 1a/1b: triage on main (Mac app rebuilt with `npm run mac:install`; 1440 px shots): week fits with no scroll, Esc closes only the popup, chart hover shows no cursor % (all already fixed); still broken and fixed now: block repeat Ends "Never" -> "Forever" (stored value unchanged), task repeat chip "Never" -> "Doesn't repeat", New task "Close" -> "Cancel", block editor gets a Cancel beside Save, New task form no longer spills over Habits at xl (scrolls inside the To-do panel), Due date/Time row fits. Country borders faint, left for Part 5. Verified: typecheck, 322 app + 58 root + 8 Rust tests, 390/1440 shots.
- 29 Nov 2026 · Part 2 (backend go-live): 2a `prices` run by hand (run 46245707277): 76 quotes ok, 0 failed, fx + 45 history files; weekend so alerts skipped every ticker "market closed (weekend)". 2b new `test_alert` tick-box on the prices workflow (ALERTS_TEST=1: one TEST message to #alerts, no ticker/price/mentions, no data read or written; `testAlertMessage` + test); run 46245914646 posted it. 2c Worker `jarvis-reminders` deployed to Sahaj's Cloudflare (camposv12026), KV provisioned, cron */5, `/health` answers `{"lastRun":null}`; waits for Sahaj's two secrets (DISCORD_WEBHOOK_URL_2, JARVIS_READ_TOKEN), then terms + test reminder. 2d cloud scheduled task "Jarvis daily news summaries" (trig_01X1U3kUFa1Jq4BEP7yu9eKj, 23:00 UTC = 07:00 Perth, Sonnet, no connectors, no web); first run wrote 2026-11-29.json (25 long, 95 short) but 16 finance items had fields shifted (sentiment in framing, no sources): repaired from the run's own values + story articles (jarvis-data a28e9cd), schema ok; added `jobs/check-summaries.mjs` (no packages) + 4 tests and made the prompt/task run it before pushing. Verified: 62 root + 323 app + 87 mcp + 11 Worker tests, typecheck, story page shows the summary and "Claude's read".
- 29 Nov 2026 · Part 3 (task/habit Discord reminders): 3a rules in 00-core B3 + phase-7 'Reminders' (+ plan, discord-pings skill, CLAUDE.md); 3b planReminders: to-do `remind` {time}|{before}|null (+ every 15/30/60 = repeat until done, free time only, max 12 a day, stops at sleep, unfinished tasks restart next day), per-habit `remindAt` (null = none) with shared times in one message, new wording '⏰ Laundry, not done yet (due today)'; 3c chips in New task / Edit task / habits, one-time 'Add a Discord reminder?', 'remind 5pm' quick add, held-to note, default times in Settings → Alerts; 3d jarvis-mcp remind_at / remind_before_min / remind_none / repeat_every_min; 3e reply 'done' under a ping ticks it (read-only Discord bot reads replies, sha-safe write with JARVIS_WRITE_TOKEN, '✅ Laundry ticked.'), npm run secrets asks for the new optional secrets. Verified: app 357, mcp+worker 111, root 63 tests pass; typechecks clean; Worker bundle 25 KB; 390/1440 shots of New task. Sahaj: bot setup + deploy (docs/reminders-setup.md 'Reply done to tick').
- 29 Nov 2026 · Part 3 finish-step: /code-review (5 important fixed: KV write churn, replies past 100 messages, 'done it' matching, 13h-before cap, plus repeat-at-due-time and required-secret nits; habit-time migration not needed, no alerts/settings.json in jarvis-data so all habits were 18:00) and /security-review (no findings; leave DISCORD_OWNER_ID unset only while the server is private). Tests: app 359, mcp+worker 113, root 63. Next: Sahaj sets up the bot + deploys the timer, merge to main, then Part 4.
- 29 Nov 2026 · Part 4a (current wars): checked GDELT actor fields (present: country + type per side), tuned on 14 days of real files (15–29 Nov, 1,345): wars between countries are reliable, civil wars are not (US police/crime news outranks Sudan), so with Sahaj's OK the layer shows Wikipedia's 9 Major wars (jobs/wars.json, rev 1388618680, theatre FIPS + party codes) while GDELT has combat there in the last 14 days, plus auto-detected country pairs (10+ of 14 days, 30+ outlets, 50+ combat events; drops after 14 quiet days). Combat = CAMEO 183/194/195/196/20 or 19 with an armed actor. Cells are per war; old gdelt-cells dropped; first run after merge backfills 14 days (~1,345 files). Hotspots use war events only (US no longer #1). Real run: 9 wars current, 265 dots (was 1,191), layer 222 KB, state 78 KB. Verified: app 375, mcp+worker 113, root 63 tests, typechecks; in-memory job run against live GDELT. Not run against jarvis-data yet (main's old job would misread the new cells): runs after merge.
- 30 Nov 2026 · Part 4b (importance): app/src/map/importance.ts gives every dot importance 1–5 = 1 + people + economy + other (each 0–2 in halves; our rule, popup says so) with a 'why' of plain reasons; people = USGS PAGER (wins when present) or biggest Natural Earth city in reach capped by the event's own level, country population (outages), combat reports (wars); economy = country GDP rank only when a 1M+ city is in reach, chokepoint within 300 km, a ticker from your list (news); other = source level, last 24 h, a current war within 300 km (aircraft, bases, plants); hotspots by rank. Unknown parts score 0 with [NO DATA: …]. Job rates every layer (static layers re-rated each run, written only on change); live quakes/aircraft rated in the app (gazetteer in its own chunk). Calibrated on a live in-memory run: an M5.0 PAGER-green quake near LA was 5/5, now 3. Bases capped 2,200 → 2,000 most important (900 KB limit). Verified: app 419 (42 new), mcp 113, root 63 tests, typechecks, 390/1440 popup shots (dev server).
- 30 Nov 2026 · Map colours: natural disasters were painted orange below GDACS Orange / M6 (same as severe weather); now always red (#e5484d), smaller ones fainter, severe weather stays orange (#ff8a3d). Verified: typecheck, 390/1440 shots (dev server).
- 30 Nov 2026 · Part 4 finish-step: /code-review (5 fixed: GDELT cursor now saved inside map/wars-state.json and written before the cells, so a crash later in the job can't count files twice; only a 404 GDELT file is skipped, 429/5xx/timeouts stop and retry next run; kept weekly layers are re-capped and recounted (live bases file had 2,200 unrated pins, so its importance refresh was failing the 900 KB check); auto-detected wars need two real countries (state had region pairs like EUR-RUS, AFR-ZAF, none shown); live dots fall back to unrated if the rating chunk fails; war reason says "within 300 km" so kept layers aren't rewritten every run. Not fixed: 14-day backfill timeout (real run took ~2 min)) and /security-review (no findings). Mistake: checking the job bundle with `npm run map` ran the new job twice against jarvis-data (02:42 and 02:45 UTC: 14-day backfill, 9 current wars, no errors), so main's old 6-hourly map job must not run before this branch is merged. Tests: app map 95, mcp 116 (3 new map-job), root 63; typechecks. Next: merge, then Part 5.
- 30 Nov 2026 · Part 5 (borders; plan text for Part 5 not found, so only the known item from Part 1): country borders were OpenFreeMap's 1 px blurred near-black (#333548) and land was painted #0b0b10, darker than the sea, so coastlines vanished; now borders #5a5e7c, no blur, 0.6→2.2 px by zoom (phone SVG preview same colour, 0.6), land #1a1b26 (spec land), water #0d0e15; values in app/src/map/style.ts with contrast tests (borders > 2.2:1 on land/sea, still dimmer than every data colour). Verified: map tests 99, typecheck, 390/1440 shots (dev server; first shots were stale browser cache, re-shot in a fresh browser).
- 30 Nov 2026 · Part 5 finish-step: /code-review (1 important + 7 nits, all fixed: checked globe view, space stays dark (the worry didn't happen) but sea = space colour hid the globe edge, so sea #0e0f16; land #262838 so land/sea ≥ 1.3:1 (was 1.13); borders #62668a; buildings #2e3042 (were invisible, same as land); straight sea-border lines across oceans hidden (maritime=1); phone preview uses LAND/WATER; BORDER_PAINT typed with satisfies; tests blend line opacity, loop over every layer colour, spec line fixed) and /security-review (no findings: fixed values only). Verified: map tests 100, typecheck, 390/1440 + globe shots (dev server). Next: Sahaj merges the PR; Part 5 plan text still needed for anything beyond borders.
- 30 Nov 2026 · Schedule 12-hour time (Sahaj's ask): week/day hour labels (FullCalendar slotHeaderFormat meridiem short), block times '7pm–9pm', Today strip hour labels/clock/'Next 7pm'/'until', compact bar labels, pin toasts; block editor From/To now a 12-hour dropdown in 15-min steps (an off-grid time like 10:07 stays selectable), since the built-in time picker follows the Mac's 24-hour setting. Stored times unchanged (HH:MM), so reminders, Jarvis and sync are untouched. Helpers prettyTime (24:00 -> 12am), timeRange, QUARTER_HOURS, clock12Perth in lib/dates.ts + new dates.test.ts. Not changed: header clock, to-do and Settings time pickers. Verified: app 427 tests (4 new), typecheck, 390/1440 shots + editor; all Today labels fit. Next: Phase 9a (needs Sahaj's go).
- 30 Nov 2026 · Fix-up Part 1 (Sahaj's list: map, prices, bugs): map — hotspot rings went black after any pick (selection repaint gave every layer a black outline; now strokeOf keeps each layer's own), home map shows all the layers and time range picked on the full map, framed on Australia, full map always opens fitted to every country (saved view dropped; a phone is too narrow to fit all of it); prices — Yahoo sends fulldayChange 0 for many US stocks near the close and we trusted it (RTX/GD 0.00% on +1.17%/+0.86% days), now previousClose first, zero fulldayChange falls back to yesterday's daily bar, else [NO DATA]; small chart no longer stacks clipped value tags; sweep (helper model, each finding checked): story popup inert lock, quick-add time/31 feb/29 feb, custom repeat lost on Enter, sync re-render + reminder rewrite every 45 s, bad request file blocking sync, quote race, news summary cache, 10 h shown as 1 h, double-tap untick, habit created before 8am Perth, day % with a missing previous close ([NO DATA] in app, Jarvis, widget). /code-review (7: all fixed, incl. a regression where repeating to-dos stopped ticking) and /security-review (no findings). Verified: app 433 tests, mcp 116, root 66, typechecks, 390/1440 shots (dev server). Not done: GitHub folder listing ETag cache, Alerts tab stale check, Today strip double-mount (minor). Next: Part 2 (blue theme) after Sahaj's go.
- 30 Nov 2026 · Fix-up Part 2 (blue HUD theme) + schedule hours: cyan #1ccbe8/#67e8ff on blue-black #04080c, faint grid + slow scan line (off on phones and with reduced motion), cards with corner brackets (reach out on hover), mono capital titles, orb = core with a turning dashed ring (spins up while typing), page open sweeps a scan line, cards wipe in on scroll (scroll-linked, no clip left after), news tabs slide; map basemap and iPhone widget retinted; data colours kept (map layers, categories, priorities), stale/errors use amber warn #ff8a3d; phase-1 spec tokens updated. Schedule: default hours now the whole day (06:00 start hid overnight sleep), old-default devices migrate, a picked range stays. /code-review (7, all fixed: leftover orange glows, permanent card clip, phone motion, warnings looked like links, Mine line vs teal holdings, spec tokens, map outline); security: styling/ids/a local default only, no new inputs or network. Motion capture tool can't run with the ambient loops; checked with Playwright instead (sweep and wipe finish, reduced motion stops scan/sweep/wipe/spin). Verified: app 434 tests, root 66, typecheck, 390/1440 shots. Not changed: schedule-blocks side colour bars (category convention, pre-existing).
- 1 Dec 2026 · Schedule blocks even + 12-hour header clock (Sahaj's ask, 'Everything is uneven' screenshot): FullCalendar Pulse wrapped each block in 4px padding + 2px margins + border, eating ~14px (a 1-hour block showed 6px tall) — removed by structure, so blocks fill their real time; text sized by each block's own size (container queries: tall = title up to 3 lines + time, medium = one line each, short = title then time on one line, tiny = small title only, never cut mid-line; month view one line); slotEventOverlap off + eventMinHeight 18→10 + hours at least 22px on desktop, so a 30-min block no longer bumps the next one into a half column (short windows scroll a little instead); home Today strip uses the same block text and no longer overlaps short blocks; header clock 16:35 → 4:35pm (clock12Perth always shows minutes). Verified: app 434 tests, typecheck, build, Playwright on real data at 1440x900/1280x680/390 (83 week blocks, 0 titles clipped; week, day, 3-day, month, Today strip), Mac app reinstalled. Still side by side because the data overlaps: Wed Get ready 10–11:15 / Accounting 11–12:15 / Economics 12–1:15, Fri two Ai blocks, Sat two Dinners, Sun Dinner 6:30–7:45 / Free time 7:15.
- 1 Dec 2026 · To-do and habits fit (Sahaj: 'same issue with the to-do… make everything fit'): home task rows tighter (py-1.5, leading-snug, meta closer) and titles show up to 3 lines instead of 2 (full title on hover); habit rows and the gaps between To-do / Habits / Settings tightened; full To-do page rows tighter (py-2, leading-snug). Checked on a non-syncing copy at [::1]:5173 with the 20 Todoist tasks + 4 habits at the Mac window size (1470x895): Today's 4 tasks + 4 habits now fit with no scroll and no cut titles (the 4th task was cut before); full page shows 10 of 20 (was 8), all titles whole; 390px fine. Verified: app 434 tests, typecheck, Mac app reinstalled.
- 1 Dec 2026 · Open habit squashed the to-do (Sahaj's 5.48pm screenshot): on home, opening a habit's settings (esp. Custom reminder + repeat) grew Habits until the To-do panel collapsed (New task over the tabs, no list) and the 7 day buttons widened the left column. Now the to-do panel keeps a 230px minimum (New task, tabs, at least one task), the habits list scrolls inside its own area and the open editor scrolls into view, home grid columns are minmax(0,…) so content can't widen a column, day buttons shrink to fit one row. Full To-do page habits unchanged (shown in full). Checked on the non-syncing [::1] copy at 1470x895. Verified: app 434 tests, typecheck, Mac app rebuilt and restarted.
