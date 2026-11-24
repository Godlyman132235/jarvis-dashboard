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
