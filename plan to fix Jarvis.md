# Plan to fix Jarvis

## Context
Phases 0–6 are built. Phase 8 (iPhone widget) is skipped and Phase 9 is a separate project.
Next comes Phase 7 (Discord pings), then the issues Sahaj found. His screenshots are in
`~/Desktop/Context for Jarvis fix up`. Once approved, this file is copied to the repo as
`plan to fix Jarvis.md`.

**Decisions made (27 Nov):**
- Reminders timer runs on a free Cloudflare Worker.
- The schedule shows 06:00–24:00 and fits on one screen.
- pdf.js (Mozilla) is added to read the House trade PDFs.
- The token-efficiency skill is not installed.

**Every step:** plan of 8 lines or fewer, wait for "go", build, test the changed code,
commit, add one line to `docs/BUILD_LOG.md`, then click-by-click checks for Sahaj.

## What's wrong and why (from reading the code)

| # | Issue | Root cause | Fix (how) |
|---|---|---|---|
| A | News and map show "NO DATA" / "layer not built yet" | The GitHub secret `JARVIS_GITHUB_TOKEN` doesn't exist, so the news and map jobs fail on start (runs 45943273789, 45943277959). All 11 map layers and the 50-outlet news job are already written. | Sahaj makes the token (see "Sahaj does"). Then `npm run token:actions`, rerun both jobs, and check that `news/stories.json` and `map/meta.json` appear in jarvis-data. Also connect Sync in the Mac app so it reads them. |
| B | To-do "New task" has no close button, and Esc closes too much | `todo/NewTask.tsx:110-122` only shows the "Esc to close" text. If focus isn't in the form, Esc reaches `App.tsx:178-195`, which blurs the field and then closes the page. | Add an X button (the same one `schedule/parts.tsx` BlockEditor uses) to NewTask and to any other popup that only has Esc. Make the App-level Esc ignore presses while any popup is open (a shared "popup open" flag in `ui/`). |
| C | Schedule scrolls and leaves dead space on the monitor | In `schedule/SchedulePage.tsx:236` the wrapper is fixed at `h-[min(66dvh,760px)]` and shows all 24 hours. On the home page, `TodayStrip.tsx` uses a fixed 48 px per hour. | Make the week view fill the page height (flex-1, `height="100%"`) with `slotMinTime 06:00`, `slotMaxTime 24:00` and `expandRows` (check FullCalendar v7 docs with Context7). Size TodayStrip's `hourPx` from its container height (ResizeObserver) so 06–23 fills the panel. Put the hour range in Settings → Schedule. |
| D | Block editor options are weak, and you can't repeat forever | Repeats are copied out as up to 400 single blocks with a required "Until" date (`lib/schedule.ts:150-153`, `parts.tsx:230`). | Redesign the editor (schedule-todo-ui + frontend-design, following Google Calendar's ideas): pick weekdays, every N weeks, and **Ends: never / on date / after N times**, plus all-day, location, pin and reminder lead time. Store a repeat **rule** on the series and expand it only for the weeks on screen. This needs a data shape update in 00-core B3, a schema, the validator, a migration for existing `seriesId` blocks, and an mcp `add_block` update. "Edit this one / all future" works through exception dates. |
| E | The dotted chart line shows the cursor's %, not the stocks' % | `finance/Chart.tsx:95` still shows the crosshair's horizontal line and its label. | Set `horzLine: {visible:false, labelVisible:false}`. Keep the per-line gray guides from 4156e17. Check that the Mac app is rebuilt (`npm run mac:install`). |
| F | Pelosi trades show only a PDF link | `finance/Congress.tsx:103` hard-codes `[NO DATA: inside the PDF]`. There's no PDF parsing. | A new `api/house/ptr` route (also in the Mac helper) fetches the PTR PDF and pulls out the text with pdfjs-dist. A pure parser (`houseTrades.ts`, with tests on 3 real PTRs) reads ticker, asset, buy/sell, date and amount range. The table expands each filing into trades, and the link stays as the source. Scanned paper reports say `[NO DATA: scanned report]`. Senate comes later. |
| G | The map shows state lines and labels in several scripts | `map/MapView.tsx:26-32` restyles `boundary_state` and `place_state` but never hides them. | In `restyle()`, set `boundary_state`, `place_state` and the suburb/village/other layers to `visibility:none`, keeping a valid "before" layer id for `addLayers`. Use English names only (`name:en`, falling back to `name`). |
| H | Map search misses towns, cities and states (e.g. Perth) | The local gazetteer is Natural Earth 1:110m, with only 241 cities. | Try the gazetteer first. If nothing matches, call **Photon** (photon.komoot.io, free, no key), which finds cities, towns and states. Debounce at 300 ms, show at most 6 results, cache them, and add it to the CSP `connect-src` in `vercel.json` and to the Tauri CSP. Also rebuild the gazetteer at 1:10m so offline search covers more places. |
| I | Animations feel rough | The card glow updates `--mx/--my` on every pointermove (`ui/Panel.tsx:11-34`, `index.css:80-94`) with no smoothing, and popups have no shared motion. | Batch glow updates with requestAnimationFrame and ease toward the pointer (lerp). Use `@property` so the glow fades in and out smoothly. Add shared `motion/react` presets (spring for popups, fade-scale for hover cards, layout animation for lists). Respect reduced motion and target 60 fps. Load frontend-design + web-design-guidelines first. |

## Order of work (sub-steps) and who does it

Model use to save tokens: **Haiku** for searches and simple edits, **Sonnet** for normal
builds and tests, **Opus** (me) for design, data-shape changes, reviews and the final check.
Use one subagent per sub-step, give it the exact files, and don't let it explore freely.

0. **Set-up (me):** merge `claude/mac-bundled` to main. Add the `tauri/package-lock.json` decision.
1. **Data on (Sahaj + Haiku):** fix A. Rerun the jobs and confirm the files exist.
2. **Phase 7 (Sonnet builds, Opus reviews; skill: discord-pings).** Follow `docs/spec/phase-7.md`:
   - 7a foundation: `lib/discord.ts`, `quietState`, schemas.
   - 7b `jobs/prices.ts` + `prices.yml`.
   - 7c `jobs/alerts.ts` → `DISCORD_WEBHOOK_URL`.
   - 7d `worker-cron/` Cloudflare Worker → `DISCORD_WEBHOOK_URL_2`, reading `reminders/queue.json`.
   - 7e Alerts settings tab + health.
   - Use every quiet-hours and alert test time listed in the spec.
3. **Quick fixes (Haiku/Sonnet):** E (chart), B (close buttons), G (country borders).
4. **Schedule (Opus designs, Sonnet builds):** C then D.
5. **Map search (Sonnet):** H.
6. **Insider trades (Sonnet, Opus checks the parser):** F.
7. **Polish (Opus):** I.
8. **Audit (Opus + webapp-testing):** open every page at 390 px and 1440 px and note any new issues found. Already spotted:
   - map labels in Cyrillic and Arabic (fixed in G);
   - the map attribution box covers the home map;
   - "Add holdings" prompt (Sahaj has no holdings yet).

   Add any new issues to this file as step 9 and fix them.
9. **Wrap-up:** `/finish-step` (webapp-testing → /code-review → /security-review → commit).

## What Sahaj does (Claude will give click-by-click steps at the time)
- **Step 1:** make the jarvis-data token (docs/mac-app.md step 3), then type `! npm run token:actions`.
- **Step 2:** make a free Cloudflare account. Paste the reminders webhook once (`wrangler secret put`). Enter school term dates.
- **Optional:** get a free Alpha Vantage key so the finance news bullish/bearish bar works.

## Verification
- Unit tests for every changed module:
  - quiet-hours times
  - alert thresholds 4.99/5/14.99/15
  - repeat-rule expansion (forever, after N, exceptions)
  - PTR parser on real PDFs
  - search fallback
  - Esc handling
- Run with `npm test` (root) and `npm --prefix app test` + typecheck.
- After each UI change, take one Playwright screenshot at 390 px and one at 1440 px.
- Never add test data in the Playwright browser, because it syncs real data.
- Live checks:
  - news and map panels full;
  - a test Discord alert and a reminder arrive (the quiet-hours checks in phase-7.md);
  - Pelosi rows show trades;
  - "Perth" search flies to Perth;
  - only country borders show;
  - the week schedule fits a 1440 px screen with no scroll;
  - a weekly block with "Ends: never" still shows in 2028.
