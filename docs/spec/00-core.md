# 00-core — rules, stack, data shapes

Source: Obsidian note "08 Build plan for Claude Code" Part B (B0–B3), with the
round 3 answers (22 Nov 2026, B7) folded in. This file plus the current
`phase-N.md` is the whole spec. Never read the vault.

## B0. Working rules (token budget)
- Read only `CLAUDE.md`, this file and the current `phase-N.md`. Don't explore files
  the phase doesn't touch.
- Plan in <=8 plain-English lines, wait for "go".
- Prefer the libraries in B2. No new dependency without one line saying why.
- One sub-step per session; finish with a commit, a line in `docs/BUILD_LOG.md`, and
  click-by-click checks for Sahaj (non-technical).
- Run only the tests for changed modules. Full suite only at the end of a phase.
- Ask technical questions only with a plain-English explanation and a recommendation.

## B1. Product rules
1. Research, never advice (no buy/sell/hold, targets, sizing). "Research only. Not
   financial advice." on every finance screen.
2. Never invent a number: every figure has source + timestamp; missing →
   `[NO DATA: reason]`; failed fetch → last value + "stale".
3. Free only; flag anything paid before using it.
4. Fetching, grouping, alerts, snapshot, schedule/to-do pings and the widget are plain
   code. Claude is used only for the scheduled news summaries and Jarvis requests.
5. **Quiet hours, Australia/Perth:** sleep 22:00–07:45 (Fri from 20:00); school
   08:20–15:05 Mon–Fri **from 2027-02-02, school term only**; Muay Thai Mon/Tue/Thu
   19:00–21:00; work Sat 04:00–13:00. Held alerts send at the next allowed time.
   Only the 15% rule breaks sleep / Muay Thai / work — **never school hours** (held
   until 15:05).
   **15% rule scope (B7):** holdings + watchlist + the top 20 companies by market cap
   in the S&P 500 and the ASX 200.
6. No model-written code runs in the app; Claude writes cards (data). Card format in
   vault note "01 Features and layout" — copy it into the repo when phase 2 needs it.
7. **Jarvis permissions (decided 22 Nov 2026, B7):** no limits on the laptop, except
   (a) never handle passwords, and (b) a one-tap OK before any payment and before any
   message or email sent to someone. Deleting and everything else run without asking.
   Enforced in Roamies `safety.mjs` with tests (phase 9).

## B2. Stack
| Part | Choice |
|---|---|
| App | TypeScript, React, Vite, one codebase |
| iPhone | PWA |
| Mac | Tauri 2 wrapper, unsigned, local use |
| Style | Tailwind + CSS variables; Framer Motion; `prefers-reduced-motion`; lighter motion under 768px |
| Charts | TradingView Lightweight Charts |
| Schedule UI | FullCalendar (MIT core: timeGrid week/day, drag, resize, now-indicator) |
| Map | MapLibre GL, free tiles (OpenFreeMap or Protomaps), GeoJSON layers |
| Data | private repo `jarvis-data` via GitHub REST, fine-grained token per device; app re-reads before write, item-level merge, newest wins |
| Hosting | Cloudflare Pages + free password lock (`functions/_middleware.js`, password in a Cloudflare secret, device remembered 400 days). **No Cloudflare Access / Zero Trust** (needs a card) |
| Live prices | Cloudflare Worker proxying Yahoo Finance, 60 s cache |
| Jobs | GitHub Actions: prices every 30 min in ASX/US hours; news hourly 06:00–23:00 Perth; map layers daily; snapshot + `widget.json` after each job; habit check 18:00 Perth; **block/to-do pings every 5 min** |
| Summaries | scheduled Claude Code cloud task, reads `news/stories.json`, writes `news/summaries/*.json`. **Once a day, 07:00 Perth**, one batched run: ~25–30 long summaries (top stories across sections + anything about holdings/watchlist), short summaries for the rest from feed descriptions. Compact JSON out, no repetition (Pro usage) |
| Alerts | Discord webhook from Actions; alerts within 10 minutes bundled into one message |
| Widget | Scriptable (iPhone, large size) reading `widget.json`; shown on Mac via macOS iPhone widgets |
| Jarvis | Roamies + `jarvis-mcp` (Node, stdio); fork in phase 9 |

## B3. Data (private repo `jarvis-data`)
```
todos/items.json      [{id,title,desc,due,dueTime,priority:1-4,categories[],subtasks[],done,doneAt,created,updated}]
habits/habits.json    [{id,name,days[0-6],remindAt:"18:00",created}]
habits/log.json       {"YYYY-MM-DD":[habitId]}
schedule/blocks.json  [{id,title,category,start,end,source:"app|jarvis|reconnect|routine",templateId?,updated}]
schedule/template.json    standard week blocks
schedule/categories.json  [{name,color}]  default: School, Study, Training, Work, Gym, Projects, Social, Rest
holdings/lots.json    [{id,ticker,exchange,date,units,price,fees,currency,source:"manual|cmc-email"}]
watchlist.json        [{ticker|null,name,industry,listed:bool,tier:"major|emerging",note}]
market/quotes.json, market/history/{ticker}.json, market/fx.json
news/outlets.json     [{name,url,feed,country,bias:-2..2,rater,checked}]
news/stories.json     [{id,title,section,articles[{outlet,url,time,headline}],biasSpread,badges[],tickers[],geo?}]
news/summaries/{id}.json  {short,long,sources[],written}
map/layers/{layer}.geojson
requests/*.json       queued asks from the app (school time / Claude unreachable)
snapshot.md           <=1 page context for Jarvis (built by script)
widget.json           {portfolio{aud,usd,pctToday},now{block,until},todos[],headline}
cards/*.md            Claude work (card format from vault note 01)
```
Categories for to-dos: School, AI, Finance, Muay Thai, Personal, Other (a task can have
several).

Jarvis's brain folder (`jarvis-brain/` with `skills/`, `context/`, `memory/`) lives next
to the Roamies clone, not in this repo and not in `jarvis-data`. Phase 9.
