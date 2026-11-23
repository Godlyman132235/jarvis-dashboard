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
