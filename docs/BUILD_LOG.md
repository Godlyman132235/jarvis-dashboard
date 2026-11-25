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
