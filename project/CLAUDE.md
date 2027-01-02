# Jarvis dashboard
Owner: Sahaj, not technical. Plain English, always recommend one option.
Read ONLY: this file, `~/Developer/00 Start here/NOW.md` (what's current; a session hook also shows it),
docs/spec/00-core.md, and the phase file NOW.md names.
Do not read the Obsidian vault for specs. Do not explore unrelated folders.
Session: plan <=8 lines -> wait for "go" -> build one sub-step -> tests for changed code
-> commit -> one line in docs/BUILD_LOG.md -> update NOW.md -> click-by-click checks for Sahaj.
Rules: research not advice (his own copy ends a stock page with a lean, friends' copies never: 00-core B1.1); never invent numbers (source+time, [NO DATA: reason]);
free only (one agreed exception: $10 once on OpenRouter); fetching is plain code; quiet hours in 00-core B1.5; cards are data, no
model-written code in the app; Jarvis never handles passwords and gets a one-tap OK
before any payment, any message/email sent to someone, and any delete (files, to-dos,
habits, schedule blocks, reminders). Claude Code also asks Sahaj before deleting anything.
Secrets: never in the repo. GitHub token per device (macOS Keychain); Discord webhook
in GitHub Actions secrets; reminders timer secrets (webhook, read + write tokens, Discord
bot for `done` replies) on Cloudflare via `npm run secrets` in worker-cron/.
Folders: see "File map" below. Data shapes: 00-core B3.
Phase order: 0 set-up, 1 look+home+todo+habits, 2 Jarvis connection, 3 schedule,
4 finance, 5 news, 6 map, 7 alerts, 8 Mac app+widget, 9 Roamies fork.
When this file and a phase file disagree, the phase file wins for that phase's detail.

## File map (go straight to the file; don't scan folders to find things)
Sahaj opens `~/Developer/My AI projects.code-workspace` in Cursor. Its five sections:
| Sidebar section | Real folder | What it is |
|---|---|---|
| START HERE | `~/Developer/00 Start here/` | Shortcuts (symlinks) to key .md files + `MAP.md`. Edit the real file, not a copy |
| JARVIS DASHBOARD | `~/Developer/jarvis-dashboard/` | This repo: the app |
| ROAMIES | `~/Developer/roamies-jarvis/` | Voice assistant, separate repo. Read its own CLAUDE.md first; notes in `docs/sahaj/` |
| AI ASSISTANT notes | `<vault>` (path under "Vault notes") | Plans and ideas |
| JARVIS DATA | `~/Developer/jarvis-data/` | Private data repo; the local copy can be behind GitHub |

Always work in `~/Developer/jarvis-dashboard/`. `~/Developer/loop-copies/` belongs to the loop: don't edit there.
Never move or rename these folders: Roamies and the MCP settings use the exact paths.

- **Find code with the Graphify map first** (1 Jan 2027): `graphify query "<topic in code words>"`, `graphify def NAME`, `graphify callers NAME`, `graphify outline FILE`, run from this folder. Open only the lines it points to.
  It matches words, so use likely file or function names; if the first answers look wrong, use the table below or search. The map is in `graphify-out/` (never committed; what it skips: `.graphifyignore`) and refreshes itself when a chat starts.

Inside this repo:
| Looking for | Go to |
|---|---|
| App shell, styles | `app/src/App.tsx`, `index.css`, `main.tsx` |
| A page | `app/src/` + `finance/`, `news/`, `map/`, `schedule/`, `todo/`, `habits/`, `settings/`, `status/` (status board, Glance), `ask/` (Ask Jarvis bar, its quick chat) |
| Chats page: file shapes and merging, this device's copy, our own text formatter | `app/src/chat/` (`core.ts`, `store.ts` = also sending, `connectBrain` and the quick chat's state, `format.tsx`, `shared.tsx`); panel above the bar `app/src/ask/QuickChat.tsx`; syncing in `lib/sync.ts` (`syncChats`) |
| "Ask about this", `$CODE`, comparing, pinning an answer (shown before it is sent; attached to the question, no new message field) | `app/src/chat/`: `attach.ts` (gathers with the chats' reading tools), `staged.ts`, `AskButton.tsx`, `Attachments.tsx`, `pin.ts`. Decision journal: `finance/decisions.ts` + `DecisionJournal.tsx` → `portfolio/decisions.json` (`syncDecisions`) |
| Chat answers when the Mac is off | `app/src/chat/phone.ts` (runs the reading tools on the phone) → `api/chat.js`, `api/_lib/chat.js` (OpenRouter: free models, the one paid answer); what may be sent to an AI: `api/_lib/chatPrivacy.js` |
| Pinned widgets ("My widgets" on the Portfolio and stock pages) | `app/src/finance/widgets/`: `core.ts` (record shapes, checks, history, undo, merging; also used by jarvis-mcp), `figures.ts` + `useFigures.ts` (the live figures), `lastGood.ts` (last value when a fetch fails), `draw.tsx` + `risk.tsx` + `useRisk.ts` + `value.tsx` + `useValue.ts` + `business.tsx` + `useBusiness.ts` + `trend.tsx` + `useTrend.ts` (the ten kinds; short-term sums, RSI and results-day moves in `finance/trend.ts`, results dates from `/api/sec/results`; `export.tsx` = every table's "Export to spreadsheet" CSV; business quality sums in `finance/business.ts`: every year of SEC or Yahoo accounts with gaps, the Piotroski score; big investors reach it through `finance/view/` so the friend's build has none; risk sums in `finance/risk.ts`; value sums in `finance/value.ts`, same settings and refusals as the assistant's `sahaj-finance-accounts.mjs`, held to it by `tests/fixtures/value.json`; accounts from `/api/accounts` in `api/_lib/proxy.js`), `Widgets.tsx` (the section); tools `mcp/src/widgets.ts`; syncing `syncWidgets` in `lib/sync.ts`. New kind: `core.ts`, the schema, `tests/fixtures/widgets.json`, `draw.tsx`, `mcp/src/index.ts` |
| Finance maths (Monte Carlo, spreads, currency) | `app/src/finance/maths.ts`: plain functions, also used by jarvis-mcp (`get_what_ifs`); same settings as the assistant's `sahaj-finance-calc.mjs`. Stock-page fan: `WhatIfs.tsx` + `whatIfs.worker.ts` (sums run off the page); prices from `/api/history` in `api/_lib/proxy.js` |
| End of a stock page: bull vs bear, driving forces, big investors, his limits, the view | `app/src/finance/`: `bullbear.ts`, `drivers.ts` (outside prices, themes in headlines), `investors.ts` (who is shown, what counts as a quote), `limits.ts` (Settings → Holdings, `portfolio/limits.json`), `view/` = his copy only (`view.ts` = the rules of the lean, `BigInvestors.tsx`, `ViewBox.tsx`, `LimitsEditor.tsx`; the friend's build leaves the folder out: `ownCopyOnly` in `app/vite.config.ts`, switch `view` in `editionCore.ts`). Job: `jobs/investors.ts` + `holdings13f.ts` (SEC 13F), last step of `research.yml` each morning; quotes from investors' letters: `jobs/investor-letters.json`, check with `node jobs/check-letters.mjs` after adding one |
| Coming dates: results, dividends, RBA / Fed / RBI days (J17) | Rules `app/src/lib/calendar.ts`; card and home line `app/src/finance/Calendar.tsx` (switch `calendar` in `editionCore.ts`, off for the friend); company dates from `research/stocks.json` (US only); bank days `jobs/central-banks.json` (copy each new year from the banks' pages, never guess; RBI's next list about March 2027); day-before ping `jobs/calendar.ts`, run at the end of the alerts job (Monday's dates go Saturday: no Sunday run), sent keys `alerts/calendar.json` |
| Chats answered by the AI Assistant on the Mac | Every message: `docs/chat-protocol.md`. Window: `app/src/chat/` (`mac.ts`, `wire.ts`, `protocol.ts`; OK buttons `proposals.ts`, `ProposalCard.tsx`). Helper: `tauri/proxy/chat.mjs`. Pretend assistant for tests: `tests/fixtures/pretend-assistant.mjs` |
| Shared look and motion | `app/src/ui/` |
| Data, sync, dates, reminders logic + tests | `app/src/lib/` (`store.ts`, `sync.ts`, `api.ts`) |
| Jarvis vs friend's "Dashboard" | `app/src/edition.ts`, `editionCore.ts`; `docs/friend-edition.md`, `docs/archive/friend-setup.md` |
| Server functions, password lock, hosting | `api/` (`_lib/` = lock + proxy), `middleware.js`, `vercel.json` |
| Scheduled jobs (prices, news, map, research, insider trades) | `jobs/`, run by `.github/workflows/` |
| Sunday portfolio digest (J18): each holding's week in A$, news pointing the same way, his written reason | Rules `app/src/lib/digest.ts`, job `jobs/digest.ts` (run by the news job; keeps the week's stories in `alerts/digest.json`, posts Sunday 9am-ish to Discord); the check of his reasons is part 3 of `jobs/summaries-prompt.md` → `news/reasons.json`. No holdings = the watchlist |
| Morning reads (one Discord message a morning) | `jobs/morning-prompt.md` (his Claude's routine: emails, school site), `jobs/morning-rules.mjs` + `check-morning.mjs` (what may be saved), `jobs/morning-write.ts` (his day, news), `app/src/lib/morning.ts` (one box, time), `worker-cron/src/morning.ts` (sends it, reads habits and ticked to-dos then); quote of the day `jobs/quotes.json` (check with `node jobs/check-quotes.mjs` after adding one); set-up `docs/morning-reads.md` |
| Discord reminders timer | `worker-cron/` (has a stray `.git`: run git from the repo root) |
| jarvis-mcp tools | `mcp/src/` |
| Chats' reading tools (news, figures, research, trades, portfolio) | `mcp/src/reading.ts`; plain copy for Vercel `api/_lib/reading.js`, not used by a function yet (after changing it or app code it uses: `npm run bundle:reading --prefix mcp`) |
| Mac app / iPhone widget | `tauri/` / `widgets/jarvis.js` |
| Hooks: delete guard, NOW.md check, GitHub backup | `scripts/` |
| The two-window loop (builds step cards by itself) | `docs/loop.md`, `scripts/loop/`; cards in `~/Developer/roamies-jarvis/docs/sahaj/plan/steps/` |
| Handoffs: what a cleared or new chat needs (`/handoff`; private, never in this repo) | `~/Developer/roamies-jarvis/docs/sahaj/handoffs/` (its index lists them; the two starting with loop- are written by the loop) |
| Personal AI assistant plan (Roamies + Jarvis steps) | `~/Developer/roamies-jarvis/docs/sahaj/plan/LOG.md` first |
| Data file formats / cross-folder tests | `schemas/` / `tests/` |
| Spec / what's done | `docs/spec/` / `docs/BUILD_LOG.md` (last 15 lines) |
| Product and design rules | `PRODUCT.md`, `DESIGN.md`, `docs/archive/ui-upgrade-plan.md` |
| What's current / old fix list | `~/Developer/00 Start here/NOW.md` / `docs/archive/` (history only) |
| Sahaj's guides | `docs/mac-app.md`, `widget-setup.md`, `archive/reminders-setup.md`, `deploy.md` |

Skip (built or tool files): `node_modules/`, `dist/`, `target/`, `.jobs/`, `.agents/`,
`.aider-desk/`, `.impeccable/`, `.playwright-mcp/`, `.wrangler/`.

## Context upkeep (keeps every session pointed at the right files)
- Add, move or rename a file a map lists (this file, MAP.md, Roamies CLAUDE.md)? Fix the map in the same commit.
- End of session: update NOW.md (change lines, keep it under 40). History goes in the logs, ideas in Sahaj's wish list.
- Stale note? Move it to `<vault>/Jarvis app/Archive/` + note its old folder in Archive's README. Never delete
  without Sahaj's OK. `npm run context-check` lists drift (missing paths, unsaved work, old NOW.md, low disk).

## GitHub backup (automatic; both this repo and roamies-jarvis)
- A hook runs `scripts/github-backup.mjs` after every reply and at session start (hooks are in
  `~/.claude/settings.json`; after editing the script run `npm run hooks:install`). It pushes commits on working
  branches, and saves unfinished edits as dated restore points on the `backup/auto` branch.
- Still your job: commit each finished sub-step on a side branch with a clear message. Never push or merge to
  `main` (Sahaj approves that), never force-push, never merge or delete a `backup/` branch.
- "GitHub backup problem" in your context? Tell Sahaj in plain English and fix the cause. A made-up test key can
  be marked `not-a-secret` on its line; a real one must be taken out.
- Before saying work is backed up, run `npm run backup` and read the result.
- "Put it back to <day>": `npm run backup:list -- <repo>` -> tell him which one and get his OK (check no other
  session is mid-edit) -> `npm run backup:restore -- <repo> <id>` (backs up today's version, then puts the old
  files on a new branch) -> test -> commit. Repos: `jarvis-dashboard`, `roamies-jarvis`.

## Loop runs (Sahaj's OK, 25 Dec 2026)
- `CLAUDE_LOOP=1` is set only by his loop program. In such a run its own instructions replace "wait for go", one step per session, committing,
  NOW.md, BUILD_LOG.md, /start-phase and /finish-step. Every other rule still holds. Never set it yourself.
- Its work waits on `loop/jarvis`. Merge it only on his yes; "loop check-in" or answering its questions: follow `~/.claude/loop/checkin.md`.
- After editing `scripts/loop/` run `npm run loop:install`.

## Vault notes (planning only; read one only when Sahaj asks or the spec points to it)
`<vault>` = `~/Obsidian Vault/Obsidian notes/2026-27 summer holidays/My personal AI assistant projects/`.
In it: `NOW.md`, `Before school.md` (Sahaj's own list), `Roamies/`, `Jarvis app/` (`Context/`,
`Skills needed/`, `Archive/`). Notes 01-08 are in `Context/`, 11-12 in `Skills needed/`.
`Archive/` (overview, Phase plans, old notes) is history: skip unless Sahaj asks; its README
says where each note came from. docs/spec already
holds everything needed to build, so don't open these by default (token budget).
| Note | What it is | Use it for |
|---|---|---|
| CLAUDE.md | Map of the vault notes and planning rules | Planning sessions only |
| 08 Build plan for Claude Code | Master plan; B7 = final decisions | Source of docs/spec; check if spec seems wrong |
| Context for my personal assistance app… | Sahaj's own wish list | Spotting new ideas (no [used] tag = new) |
| 07 What's possible | What is/isn't possible free | Requests near those limits |
| 01 Features and layout | Card format for Claude's work | Phase 2 cards (copy into repo then) |
| 02 Architecture | Data repo, Actions, jarvis-mcp, Roamies hookup | Phases 2, 9 |
| 03 Data sources | Free market/news sources, bias raters, Indian outlets | Phases 4, 5 (outlets.json) |
| 11 Add-ons / 12 Skills library | Tool setup, skill list | Tool questions only |

## Tools (use without being asked)
**Before starting any section, read `.claude/skills/SKILLS-INDEX.md`** (which skills,
MCPs and free data sources to use for each part of the app). Skills load by themselves
when the task matches. Quick map:
| Task | Skill / tool |
|---|---|
| Any UI | frontend-design + tokens in phase-1.md |
| Finance screens, charts, tables, numbers | trading-terminal-ui |
| Prices, FX, holdings maths, alerts, market hours | market-data-integrity |
| World news, far-left/far-right bar, badges, summaries | unbiased-news |
| Finance news, bearish/bullish bar | finance-news-sentiment |
| Statements, estimates, ownership, supply chain, private cos | company-research (+ openbb, sec-edgar, alphavantage MCPs) |
| Written research for Sahaj | earnings-preview, earnings-analysis, thesis-tracker, catalyst-calendar, competitive-analysis, sector-overview |
| To-do, habits, schedule (pins, colours), Today strip | schedule-todo-ui |
| jarvis-mcp (phase 2+) | jarvis-mcp, mcp-builder |
| Any jarvis-data read/write | jarvis-data |
| World map (phase 6) | world-map + maplibre-* skills |
| Discord alerts and reminders (phase 7) | discord-pings + workers-best-practices, wrangler |
| Mac app, menu bar, widgets, status board (phase 8) | tauri-v2 + mac-app-widgets; guides in docs/ for Sahaj |
| Roamies / Jarvis (phase 9) | roamies-upgrade |
| Testing the app in a browser | webapp-testing |
| Start a session / end a sub-step | /start-phase, /finish-step |
- Library code (React, Vite, Tailwind, Tauri 2, Lightweight Charts, FullCalendar,
  MapLibre, Framer Motion): check current docs with the Context7 MCP first.
- Hosting is Vercel Hobby (free, no card; moved from Cloudflare 27 Nov 2026; live address
  `https://jarvis-dashboard-1389.vercel.app`): check Vercel docs with Context7
  (`/websites/vercel`). Cloudflare docs MCP only if Phase 7 keeps a Cloudflare Worker timer.
- After UI changes: ONE Playwright screenshot at 390px and one at 1440px, compare with
  the spec, fix, done. No screenshot loops.
- Plugins on: security-guidance, typescript-lsp, commit-commands (/commit), skill-creator.
- Phase end: /finish-step (webapp-testing -> /code-review -> /security-review -> commit).
- Never add MCPs, plugins or packages from GitHub without asking Sahaj (say why in one line).
- Anything Sahaj must type or click goes in a numbered, click-by-click step with what he
  should see next; commands he runs start with `!`. He is never asked a technical question
  without a plain-English explanation and one recommendation.
- Old phase plans: `<vault>/Jarvis app/Archive/Phase plans/` (only if Sahaj names one).
- Big tasks: plan mode first. Suggest /clear when switching to unrelated work.
- Once app/ has a typecheck or lint script, run it after edits (only changed code).
