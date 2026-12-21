# Plan to fix Jarvis, round 2 (updated 29 Nov 2026 with Sahaj's decisions)

Replaces the earlier two-part plan (still in git history: `git show HEAD:"plan to fix Jarvis.md"`).
Sources: Sahaj's lists, `~/Desktop/Context for Jarvis fix up` (8 screenshots, all dated 27 Nov, plus a 4.9 s recording of a
blue "Jarvis demo" HUD; 12 frames were read), and the code/data checked on 29 Nov. **Planning only; nothing below is built yet.**

**Every step (unchanged):** plan of 8 lines or fewer -> wait for "go" -> build one sub-step ->
test only changed code -> commit -> one line in `docs/BUILD_LOG.md` -> click-by-click checks.

## 0. Before you start (Sahaj, once, about 10 minutes)
1. **Install the two design skills (D1).** In Claude Code type `! npx impeccable install` and press Enter (accept the defaults), then
   `! npx skills@latest add emilkowalski/skills`. Then type `! git status --short` and send me the output. You should see only new
   skill/config files, no changes to app code. (Why: they stop the "default AI look" and give animation timing rules. Both are
   open-source: Apache-2.0 and MIT.) Do **not** run `/impeccable init` yet; Part 6 does that.
2. **Get the site address working (no domain purchase needed).** The address you sent is a one-off build link behind a Vercel login, so
   nothing can use it and it goes stale after every update. Your free permanent address is almost certainly
   `https://jarvis-dashboard-1389.vercel.app` (it answers today with "Locked: password not set up yet."). Confirm it under vercel.com ->
   Jarvis project -> **Settings** -> **Domains**, then set the two variables `SITE_PASSWORD` and `SESSION_KEY` and **Redeploy**
   (click-by-click in `docs/deploy.md`, "If something is wrong"). Send me the confirmed address; Part 1 puts it into the app everywhere.
3. **Pick the model per part** (shown in each part title) with `/model`. Cheaper model + `medium` effort for mechanical work saves the most tokens.
4. **Start every part with `/clear`**, then paste its "Kickoff" line. I answer with an 8-line plan; you reply `go`.

## 1. What I found (facts, checked 29 Nov)
- **Most of the old frontend list is already in the code.** Commits 91e2e32 (chart cursor line, New-task X button, Esc), d1ba767 (country
  borders), 57a9088 (schedule fills screen, repeat "never"), f495b19 (smoother glow) landed 28 Nov. The Mac app here was built
  28 Nov 20:07, before `fix-jarvis` merged (21:05); all screenshots are from 27 Nov. So some "still broken" items may be an
  **old Mac build**. Part 1 proves which, before anything is rebuilt.
- **Live now:** Vercel production deployed 28 Nov from main; news (29 Nov) and map (28 Nov) jobs succeed; secrets `DISCORD_WEBHOOK_URL`,
  `DISCORD_WEBHOOK_URL_2`, `JARVIS_GITHUB_TOKEN` exist. The live address is still a placeholder (`jarvis-site.invalid`) in 9 files.
- **Not proven:** the `prices` workflow has never run; `news/summaries/` is empty (daily summary task not set up); reminders Worker
  deploy and `/health` unconfirmed; map layer `outages` fails (`ok:false`).
- **Why a laundry reminder is impossible today:** to-dos only fire at their *due time* (a task with just a date never reminds), and habits
  get one shared 18:00 message because each habit's own `remindAt` is ignored (phase-7.md line 54).
- **Map data is thin:** aircraft dots carry callsign, type code (e.g. "B350"), registration, altitude, speed, heading, but no operator
  or take-off airport (ADS-B doesn't broadcast it). `conflicts` is 1,191 GDELT cells of any media-reported violence (Gaza, US...), not wars,
  and the **hotspot score uses those same events** (the US ranks #1 from 1,495 "conflict" events). No dot has an importance value.
- **Theme:** orange lives in 37 files (~39 hard-coded values): a token swap plus clean-up, not a rewrite. `motion` v14 and MapLibre 6 are installed.

## 2. The "what" and the "how"

| # | What Sahaj wants | How (no technical input needed) | Part |
|---|---|---|---|
| 1 | Pick **Forever** for a repeating block | Rename "Never" to **Forever** in "Ends: Forever / On date / After N times" | 1 |
| 2 | Whole day on one screen, no dead space (esp. monitor) | Week/Day fills the window (`height:100%`, `expandRows`); hours setting 06-24 default or full 00-24, both fit with no scroll; Today strip sizes to its panel | 1 |
| 3 | Real **Cancel** button; Esc must not close the app | Visible Cancel beside Add (New task, Block editor); Esc closes only the open popup (shared flag + test) | 1 |
| 4 | Cursor must not look like a stock % | Crosshair price line/label hidden; only per-stock guides remain | 1 |
| 5 | Discord alerts, reminders, prices, summaries working | Run `prices` once; test alert; Worker `/health`; test reminder; daily 07:00 Perth summary task (D4: yes) | 2 |
| 6 | **Ask me when a Discord reminder should go out if a task/habit isn't done** (e.g. laundry due today, remind 5 pm), **repeating until I reply "done" under the ping** (added 29 Nov) | Per-task and per-habit "remind me if not done" with time chips and "Repeat until done" (every 15/30/60 min); a reply `done` in #reminders ticks it (section 2 detail) | 3 |
| 7 | Jarvis agent | **Parked** (Sahaj does it later). Nothing built now | - |
| 8 | **Only current wars** on the conflict layer | Auto-detected current wars (rule below), everything else dropped from that layer; hotspot score fixed to match | 4 |
| 9 | Richer description per dot | Per-layer detail rows (below); unknown facts say `[NO DATA: reason]`, never guessed | 4 |
| 10 | Dot size = importance, every layer | One `importance` 1-5 per feature from a tested formula (economic + social + other); popup shows "Importance 4/5, because ..." | 4, 5 |
| 11 | Disasters vs severe weather in clearly different colours | One distinct hue per layer (11), colour-blind safe, legend matches | 5 |
| 12 | State borders only for Australia and the US | Hide all basemap state lines; small public-domain (Natural Earth) states file for AU + US only | 5 |
| 13 | **Light ice blue** Jarvis look, igloo.inc / activetheory smoothness, no sound | Part 6-7 (section 5) | 6, 7 |

**Current-war rule (D2: his named wars were examples; only what is current shows).** A war is listed only while the last 14 days of
GDELT show sustained fighting events (CAMEO fight / mass-violence groups) involving at least one state's forces and another party, in several
distinct outlets. The numeric thresholds are set in 4a from real data, not guessed. A war drops off after 14 quiet days; a new one appears
automatically with an "auto-detected" badge. Each war shows name, parties, first seen, last event, events in 24 h, linked stories. Part 4a
first checks that GDELT's files carry the actor-country fields; if not, it falls back to named theatre areas in `map/wars.json` and says so.
Sahaj sees the first detected list as a table and OKs it before any dot is removed.

**Detail rows planned per layer (free data only):**
- Military aircraft: full type name ("B350" -> "Beechcraft King Air 350", free type table), operator/country, registration, callsign,
  altitude, speed, heading, climb rate. "Took off from" = `[NO DATA: not broadcast]` unless the free adsbdb route lookup knows it.
- Natural disasters: magnitude, depth, tsunami flag, PAGER alert (USGS impact estimate), nearest populated place, GDACS level.
- Severe weather: warning type, area, start/end, severity, official advice text. Chokepoints: ships a day, change vs baseline, share of world trade only if a source states it.
- Bases/nuclear: type, operator, capacity. Wars: as above. Every dot: source and time.

**Importance (design choice in `app/src/map/importance.ts`, tested, shown in popups):** economic (trade or markets exposed, e.g. chokepoint traffic,
tie to your holdings) + social (people exposed: PAGER, nearby population, outage size) + other (source severity, recency). Weights are our rules, not facts, and are labelled so.

**Discord reminders for tasks and habits (Part 3 detail):**
- To-do gets `remind: {time:"17:00"} | null` (fires that day at that time on its due date); if a task has a due time and no explicit reminder it behaves as today.
  Habits: the per-habit `remindAt` is honoured; habits sharing a time arrive in one message.
- **"Asks me":** New task, Edit task and New habit show a row "Remind me on Discord if not done" with chips **No · 5 pm · 8 pm · 1 h before · Custom**
  (default times editable in Settings -> Alerts). After saving a task that has a due date but no reminder, one inline line asks once:
  "Add a Discord reminder? [5 pm] [Custom] [No thanks]". Quick-add shortcut `remind 5pm`. If the chosen time is a busy time
  (school, Muay Thai, sleep), the row says where it will land ("held to 3:05 pm") using the existing quiet-hours rules.
- Ticking the task or habit before the time removes the message (checked on all devices). Text: "⏰ Laundry, not done yet (due today)"; never pings anyone.
- **Repeat until done (added 29 Nov):** a "Repeat until I reply done" row (Off · 15 min · 30 min · 1 h) on tasks and habits. Repeats only in free time, max 12 a day, stop at sleep;
  an unfinished task starts again next day. Replying `done` (or `done laundry`) under the ping ticks it in the app data and stops repeats. The Worker reads replies with a free
  read-only Discord bot and writes the tick with a jarvis-data write token (new secrets `DISCORD_BOT_TOKEN`, `JARVIS_WRITE_TOKEN`; optional `DISCORD_OWNER_ID`). Full rules: phase-7.md "Reminders".
- Touches: 00-core B3 shape + schema + validator, `todo.ts`, `habits.ts`, `reminders.ts` (+tests), New task / Habits UI, jarvis-mcp `add_todo`/`update_todo`/`add_habit`,
  phase-7.md "Reminders", `docs/reminders-setup.md`. The Cloudflare Worker changes for the new wording and the `done` replies (one redeploy).

## 3. Resources (efficient, high quality, low token)
**Models/effort:** mechanical builds (Parts 1, 2, 3 build, 5): Sonnet at **medium**. Design and scoring decisions (3a, 4a-4b, 6a) and the final audit: Opus at **high**
(or Sonnet `xhigh`), one session each. Lookups/greps: Haiku subagent given exact file paths.
**Skills (in repo):** frontend-design, web-design-guidelines, schedule-todo-ui, world-map + maplibre-* (4), discord-pings, webapp-testing, market-data-integrity.
**Skills (installed in section 0):** impeccable (/polish /critique /audit /bolder), emilkowalski/skills (easing, timing, animation taste). Used in Parts 6-7.
**Tools:** Playwright MCP (one screenshot pair per UI change), Context7 for MapLibre/FullCalendar/motion (one concept per query), `gh` for Actions runs.
**Free data:** USGS, GDACS, NASA EONET, NWS, adsb.lol, IMF PortWatch, GDELT, Wikidata, Natural Earth, adsbdb. No paid keys (ACLED not used: needs registration).
**Token rules:** (1) one sub-step per session, `/clear` between; (2) read only CLAUDE.md, `00-core.md`, the phase file and this plan's one part, never the vault or old plans;
(3) Part 6a writes a <=80-line design brief `docs/spec/design-jarvis.md`, so later sessions read one small file; (4) grep then Read with offset/limit, tests `| tail -20`,
`browser_snapshot` before images, no screenshot loops; (5) commit after every sub-step.
**Size (pace your usage):** P1 small (1 session) · P2 small + clicks (1) · P3 medium (1-2) · P4 medium (2) · P5 medium (1) · P6 large (2) · P7 large (2-3).

## 4. Execution: seven separate parts (each starts with `/clear`, then its Kickoff line)

### Part 1: Triage, quick fixes, real address (small; Sonnet medium)
Kickoff: `Part 1 of "plan to fix Jarvis.md". Plan in 8 lines, wait for go.` Reads: CLAUDE.md, phase-1.md, schedule/todo files.
- 1a Rebuild the Mac app from main (`npm run mac:install`), open the live site (production address from section 0), one 1440 px shot each of: week schedule, New task, block repeat, chart hover, map. 12-line table: fixed / still broken, issues 1-4 and borders.
- 1b Fix only what is still broken, plus always-on changes: **Forever** wording, visible **Cancel** buttons, Esc test, schedule hours setting with fit-one-screen.
- 1c Swap `jarvis-site.invalid` for the real address in the 9 files (docs, Rust summary, widget script, tests); one commit.
- Done when: repeat offers Forever and shows in 2028; Cancel closes New task; Esc closes only the popup; week fits a 1440 px monitor with no scroll; chart hover shows no cursor %.
- Sahaj does: the checks only (click-by-click given at the end).

### Part 2: Backend go-live: prices, Discord alerts and reminders, summaries (small; Sonnet medium)
Kickoff: `Part 2 of the plan. Plan in 8 lines, wait for go.` Reads: phase-7.md, docs/reminders-setup.md; skill discord-pings.
- 2a Run the `prices` workflow by hand; `market/quotes.json` gets a fresh time; closed markets say `[NO DATA: market closed]`.
- 2b Test alert to Discord; run the 4.99/5/14.99/15 and quiet-hours checks from phase-7.md.
- 2c Confirm the Cloudflare Worker is deployed (`/health` ok; if not, click-by-click `wrangler login` + deploy), enter school terms, receive a test reminder.
- 2d Set the daily 07:00 Perth summary task from `jobs/summaries-prompt.md` (D4: yes); `news/summaries/` fills and story pages show it.
- Done when: test alert and test reminder arrive on Discord; `/health` ok; quotes fresh; one summary visible.
- Sahaj does: Discord and Cloudflare clicks. Jarvis agent stays parked.

### Part 3: Discord reminders for tasks and habits (medium; 3a Opus high, build Sonnet medium)
Kickoff: `Part 3 of the plan (task and habit Discord reminders). Plan in 8 lines, wait for go.` Reads: reminders.ts, todo.ts, habits.ts, phase-7.md "Reminders", 00-core B3.
- 3a Data shape and rules (section 2 detail) written into 00-core B3 and phase-7.md first; Sahaj OKs the 8-line plan.
- 3b Engine: `planReminders` for date-only to-dos, done-before-time, per-habit times, one message per shared time; tests for: date-only task, ticked on another device, held by school, snooze, edited after due, two habits one time.
- 3c UI: reminder chips in New task / Edit task / New habit, the one-time inline "Add a Discord reminder?" line, `remind 5pm` shortcut, busy-time landing note.
- 3d jarvis-mcp `add_todo`/`update_todo`/`add_habit` accept `remind` (+ `every`); schema, validator, docs updated.
- 3e (added 29 Nov) Worker: repeats + reply `done` (bot reads replies, ticks via write token, "✅ ticked" line); `npm run secrets` asks for the 2 new secrets; tests for done / done <name> / other text / bot / clash.
- Done when: "Laundry" due today with 5 pm sends to Discord at 17:00 Perth; the same task ticked at 16:55 sends nothing; a habit with its own time sends at that time;
  with "Repeat 30 min" it pings again at 17:30, and replying `done` ticks it in the app and no more pings come.
- Sahaj does: make the Discord bot (click-by-click), run `npm run secrets` + deploy, create the laundry test task, reply `done`.

### Part 4: World map data: current wars, importance, richer descriptions (medium; 4a-4b Opus high, rest Sonnet medium; 2 sessions)
Kickoff: `Part 4 of the plan (map data). Plan in 8 lines, wait for go.` Reads: phase-6.md, jobs/map.ts; skill world-map.
- 4a Current wars: check GDELT actor fields, write the rule + tests, run it on real data, show Sahaj the table to OK, then filter `conflicts`; hotspot score uses war-theatre events only.
- 4b Importance: `importance.ts` + tests for every layer; add `importance` and `why` to each feature in `jobs/map.ts`.
- 4c Descriptions: aircraft, quakes, weather, chokepoints, bases per section 2; unknown = `[NO DATA: reason]`.
- 4d Fix the failing `outages` layer; rerun the map job; every layer has data or a clear reason.
- Done when: `conflicts` shows only current wars (table OK'd); every dot has importance + why; an aircraft popup shows full type, operator, speed, altitude.

### Part 5: World map look (medium; Sonnet medium)
Kickoff: `Part 5 of the plan (map look). Plan in 8 lines, wait for go.` Reads: map/style.ts, MapView.tsx; skills maplibre-cartography + world-map. One screenshot pair at the end.
- 5a Borders: country borders everywhere; state borders for Australia and the US only; English labels.
- 5b Colours: 11 distinct layer hues (disasters vs weather clearly different); legend and panel dots match.
- 5c Dot size from `importance` (min/max pixels, zoom-aware), richer popup, "why this size" line.
- Done when: no other state lines; no two layers share a hue; big events visibly larger; popups show the new detail.

### Part 6: Light-ice-blue Jarvis look: brief, colours, Home (large; 6a Opus high, rest Sonnet high; 2 sessions)
Kickoff: `Part 6 of the plan (blue look). Run /impeccable init once, then plan in 8 lines, wait for go.` Reads: phase-1.md tokens, ui/, index.css. Skills: frontend-design, impeccable, web-design-guidelines.
- 6a Design brief (decision session): dark navy surfaces with a **light ice-blue accent** (D3; value set in the brief, contrast-checked), small mono labels with codes (e.g. FIN.03), corner brackets,
  hairline panels, faint grid, status pills, a central **arc-reactor ring** on Home driven by real numbers (day progress, to-dos and habits done, data freshness), live-ticking numbers.
  Not copied: igloo/activetheory themes, sound. Ember stays as a Settings -> Look option. Writes `docs/spec/design-jarvis.md`; Sahaj approves **one static preview**.
- 6b Tokens and shell: new colour tokens in `index.css`, remove the ~39 hard-coded oranges, new panel frame, type scale, grid background, WCAG AA check.
- 6c Home: reactor ring, today strip, portfolio panel restyled. Done when Home matches the approved preview at 390 and 1440 px.

### Part 7: Motion, every page, final audit (large; Sonnet high, audit Opus high; 2-3 sessions)
Kickoff: `Part 7 of the plan (motion and audit). Plan in 8 lines, wait for go.` Skills: emilkowalski/skills, impeccable (/polish, /audit), webapp-testing.
- 7a Motion rules (D5: add animation, and packages, wherever it improves the UI). Animate only when it (1) explains a change, (2) gives feedback, (3) shows where something came from or went,
  or (4) adds ambient life on Home and Map only. Builds: spring popups, staggered panel entrance, number tween on change, chart draw-in, hover depth, page transitions, MapLibre eased fly-to
  and marker transitions, ambient layer (slow drifting grid/particles, paused when hidden, off for reduced motion or low-power mode). **Package rule:** the 8-line plan lists each new package
  with one line of why; each must be free (MIT/Apache), maintained, lazy-loaded if not needed for first paint, and the added weight stays about 100 KB gzipped unless Sahaj OKs more.
  Must hold 60 fps in the Mac app and on the iPhone; no sound.
- 7b Roll out per page group, one session each: Schedule + To-do + Habits, then Finance + News, then Map + Settings + Ask Jarvis.
- 7c Final audit: every page at 390 and 1440 px, then `/finish-step` (webapp-testing -> /code-review -> /security-review -> commit). New issues become Part 8.
- Done when: transitions are smooth in the Mac app and on the phone, nothing stutters on the map, the reduced-motion setting turns motion off.

## 5. What "igloo.inc / activetheory level" means here
Continuous physical easing (springs, no snaps), depth (layers move slightly differently), ambient life (the screen is never perfectly still), choreographed entrances.
In Jarvis: the HUD vocabulary of Part 6 plus the motion system of Part 7. No sound, no scroll-jacking, nothing that delays an action.

## 6. Decisions made (29 Nov)
D1 install both skills before execution: **yes (section 0)** · D2 only current wars, his examples not kept: **yes (rule in section 2)** · D3 **light ice blue**, Ember kept as an option ·
D4 daily summary task: **yes** · D5 animation and packages where they improve the UI: **yes** (package rule in 7a) · New: task/habit Discord reminders: **Part 3** · Repeat until a `done` reply: **Part 3 (3e)**.

## 7. Status of earlier issues A-I
A data on: done · B Esc/X: committed, verify (P1) · C schedule fit: committed, verify (P1) · D repeat rules: committed, wording (P1) · E chart cursor: committed, verify (P1) ·
F House PDFs: committed · G country borders: committed, now AU+US states (P5) · H Photon search: committed · I glow: committed, deeper motion (P7) · Phase 7a-7e: built, go-live in P2.

## Verification (per step)
Unit tests for changed modules (importance, wars rule, Esc, repeat Forever, planReminders cases, quiet hours, alert thresholds); `npm test` + `npm --prefix app test` + typecheck;
one Playwright pair (390/1440) per UI change; never add test data in the Playwright browser (it syncs real data).
