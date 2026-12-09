# Jarvis dashboard
Owner: Sahaj, not technical. Plain English, always recommend one option.
Read ONLY: this file, docs/spec/00-core.md, docs/spec/phase-<current>.md.
Do not read the Obsidian vault for specs. Do not explore unrelated folders.
Session: plan <=8 lines -> wait for "go" -> build one sub-step -> tests for changed code
-> commit -> one line in docs/BUILD_LOG.md -> click-by-click checks for Sahaj.
Rules: research not advice; never invent numbers (source+time, [NO DATA: reason]);
free only; fetching is plain code; quiet hours in 00-core B1.5; cards are data, no
model-written code in the app; Jarvis never handles passwords and gets a one-tap OK
before any payment or any message/email sent to someone.
Secrets: never in the repo. GitHub token per device (macOS Keychain); Discord webhook
in GitHub Actions secrets; reminders timer secrets (webhook, read + write tokens, Discord
bot for `done` replies) on Cloudflare via `npm run secrets` in worker-cron/.
Folders: app/ (React PWA), api/ (Vercel price function; api/_lib = lock + proxy code),
middleware.js (password lock), vercel.json (hosting), mcp/ (jarvis-mcp),
jobs/ (GitHub Actions scripts), tauri/ (Mac app, menu bar), widgets/ (iPhone Scriptable
widget), docs/spec/ (the spec), docs/mac-app.md + docs/widget-setup.md (Sahaj's guides).
Data lives in the separate private repo jarvis-data (shapes in 00-core B3).
Roamies fork (Phase 9): its context files are in docs/roamies/ (CLAUDE.md + sahaj/01-06); read 03-jarvis-link.md before any bar-to-Roamies or layout work.
Phase order: 0 set-up, 1 look+home+todo+habits, 2 Jarvis connection, 3 schedule,
4 finance, 5 news, 6 map, 7 alerts, 8 Mac app+widget, 9 Roamies fork.
When this file and a phase file disagree, the phase file wins for that phase's detail.

## Vault notes (planning only; read one only when Sahaj asks or the spec points to it)
Folder `~/Obsidian Vault/Personalised AI assistant project/`. docs/spec already holds
everything needed to build, so don't open these by default (token budget).
| Note | What it is | Use it for |
|---|---|---|
| CLAUDE.md | Map of the vault notes and planning rules | Planning sessions only |
| 08 Build plan for Claude Code | Master plan; B7 = final decisions | Source of docs/spec; check if spec seems wrong |
| Archive/ (06, 09, 10 Round questions) | Old question rounds, all folded into 08 B7/B8 | Don't read; only if Sahaj asks why a decision was made |
| Context for my personal assistance app… | Sahaj's own wish list | Spotting new ideas (no [used] tag = new) |
| 07 What's possible | What is/isn't possible free | Requests near those limits |
| 01 Features and layout | Card format for Claude's work | Phase 2 cards (copy into repo then) |
| 02 Architecture | Data repo, Actions, jarvis-mcp, Roamies hookup | Phases 2, 9 |
| 03 Data sources | Free market/news sources, bias raters, Indian outlets | Phases 4, 5 (outlets.json) |
| 00, 04, 05 | Old overview, image gen (paused), old phase list | Ignore unless asked |
| 11 Add-ons / 12 Skills library / 13 Learn Claude Code | Tool setup, skill list, Sahaj's course | Tool questions only |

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
| jarvis-mcp (phase 2+) | mcp-builder |
| World map (phase 6) | world-map + maplibre-* skills |
| Discord alerts and reminders (phase 7) | discord-pings + workers-best-practices, wrangler |
| Mac app, menu bar, widgets, status board (phase 8) | tauri-v2 + mac-app-widgets; guides in docs/ for Sahaj |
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
- Phase plans with the how: vault folder "Phase plans/" (named in the kickoff prompt only).
- Big tasks: plan mode first. Suggest /clear when switching to unrelated work.
- Once app/ has a typecheck or lint script, run it after edits (only changed code).
