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
1. Research, not orders: no buy/sell/hold, no targets or sizing of our own. "Research only. Not
   financial advice." on every finance screen. **Changed 26 Dec 2026 (Sahaj, J10):** his own copy
   ends a stock page with a **view**: a lean ("Leans positive, medium confidence"), the main reason
   and "what would change its mind". Always last: after both cases, what big investors think, and a
   check of his own limits. Never Buy/Hold/Avoid, never a score, and with "General information, not
   personal advice". **Friends' copies stay research-only:** no view, and none of its text in their
   build (one switch: `view` in `app/src/editionCore.ts`, tested on a real build). A quote is word for
   word with who, date and link; none found means it says so.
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
   message or email sent to someone, and before deleting anything (files, to-dos, habits,
   schedule blocks, reminders; changed 18 Dec 2026, Sahaj). Everything else runs without asking.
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
| Hosting | **Vercel Hobby** (free, no card, no paid features; moved from Cloudflare Pages 27 Nov 2026) + free password lock (`middleware.js` → `api/_lib/lock.js`, password and key in Vercel environment variables, device remembered 400 days). Address: `https://jarvis-dashboard-1389.vercel.app` (confirmed 29 Nov 2026) |
| Live prices | Vercel function `api/price.js` (code in `api/_lib/proxy.js`) proxying Yahoo Finance, 60 s cache |
| Jobs | GitHub Actions: prices every 30 min in ASX/US hours; news hourly 06:00–23:00 Perth; map layers daily; snapshot + `widget.json` after each job; habit check 18:00 Perth; **block/to-do pings every 5 min** |
| Summaries | scheduled Claude Code cloud task, reads `news/stories.json`, writes `news/summaries/*.json`. **Four times a day, about 07:07, 13:37, 17:15 and 21:15 Perth (since 26 Dec 2026; the first two since 16 Dec; after the US close and after the ASX close)**, scores every new article first (`news/scores`), then summaries. Was once a day, 07:00, one batched run: ~25–30 long summaries (top stories across sections + anything about holdings/watchlist), short summaries for the rest from feed descriptions. Compact JSON out, no repetition (Pro usage) |
| Alerts | Discord webhook from Actions; alerts within 10 minutes bundled into one message |
| Widget | Scriptable (iPhone, large size) reading `widget.json`; Mac: menu-bar item + Glance window (Tauri), iPhone widgets on Mac if it works (Phase 8) |
| Jarvis | Roamies + `jarvis-mcp` (Node, stdio); fork in phase 9 |

## B3. Data (private repo `jarvis-data`)
```
todos/items.json      [{id,title,desc,due,dueTime,priority:1-4,categories[],subtasks[],done,doneAt,created,updated,
                       remind?:{time:"HH:MM"}|{before:min} (+ every?:15|30|60) | null}]
                      remind missing = at dueTime if set (as before); null = no reminder; every = repeat until done (phase-7)
habits/habits.json    [{id,name,days[0-6],remindAt:"HH:MM"|null (own time, null = none),remindEvery?:15|30|60|null,created}]
habits/log.json       {"YYYY-MM-DD":[habitId]}
schedule/blocks.json  [{id,title,category,start,end,source:"app|jarvis|reconnect|routine",templateId?,color?,note?,pins[]?,
                       allDay?,location?,remindMin?(min before; missing=5, null=none),
                       repeat?:{freq:"daily|weekly",interval,byDay?[0-6],ends:{type:"never"}|{type:"until",date}|{type:"count",n},
                                exdates?[date],tz:"Australia/Perth"}   (only on a series' first block),
                       seriesId?,recurrenceId?(date)   (a detached exception of series seriesId),updated}]
                      Repeats are stored once and expanded only for the window needed (lib/schedule.ts expandRepeats)
schedule/template.json    standard week blocks
schedule/categories.json  [{name,color}]  default: School, Study, Training, Work, Gym, Projects, Social, Rest (all editable)
schedule/pins.json    [{id,name,icon,color,note}]  custom pins; blocks carry pins[] (B8)
schedule/routine.json [{id,kind:"sleep|school|muaythai|work",weekday,from,startMin,endMin,updated}]  routine changed by dragging: from `from` on, that weekday's block uses these minutes after its own midnight (newest change wins)
holdings/lots.json    [{id,ticker,exchange,date,units,price,fees,currency,source:"manual|cmc-email"}]
watchlist.json        [{ticker|null,name,industry,listed:bool,tier:"major|emerging",note}]
portfolio/widgets.json {v:1,widgets:[{id,ticker|null(null = Portfolio page),kind:"note|research|line|columns|table|figure|risk|value",title,settings{},size:"s|m|l",order,
                       by:"app|jarvis",created,updated(title/settings),placed(size/order),removed?,removedAt?}],
                       history:[{id,widget,at,by,action,part:"content|place|shown",before{},unset?[],undoes?}]}
                      Pinned widgets (J06, 26 Dec 2026). Settings only, never a price (except a figure he typed over in a value widget): the app draws them from live data. Two devices join part by
                      part (newest updated / placed / removedAt), so a move, a change and a removal all survive. Removing only hides; undo is
                      itself a history line. before = only the fields that change altered (unset = those that didn't exist), so an older line
                      can be undone without losing later changes; the same field changed twice is undone newest first. Keeps the last 300 changes and 100 removed widgets, 40 on the pages. Jarvis only until J16
                      Risk (J08): kind "risk", settings {measure:"volatility|drawdown|var|stress|together", symbol: ticker or PORTFOLIO (together: PORTFOLIO only)}. Sums: app/src/finance/risk.ts.
                      Value (J09): kind "value", settings {measure:"cashflow|assumes|multiples|margin", symbol: ticker, rivals?[] (multiples), and any input he
                      typed over: discount, terminal, growth, spread, years, freeCashFlow, profit, ebitda, sales, equity, netDebt, shares, price, fx}. An input
                      left out = the usual or live one; company amounts in millions of the currency it reports in. Sums: app/src/finance/value.ts.
portfolio/limits.json {company|null,us|null,usAim?|null,other?|null,funds?|null,etfs?|null,countries?{TICKER:{country:"US"…|"MANY"|null,updated}},updated}  his own limits and
                      aims in % of everything he holds: the most in one company (optional), the most and the aim for the US, the most in any other country, the aims for all
                      mutual funds and all ETFs. null or missing = not set; no file until he sets one. A country = ETFs by where they INVEST (the fund company's published figures,
                      split by country) + single shares by where they are listed; mutual funds are in no country. countries = his pick where no free source knows (MANY = no
                      single country), joined ticker by ticker; the numbers: newest file wins. Settings → Holdings. Sums: app/src/finance/limits.ts. Jarvis only (J10, J101, 27 Dec 2026)
market/quotes.json, market/history/{ticker}.json, market/fx.json
market/companies/{ticker}.json  {statements,earnings,estimates,ownership,insiders,supplyChain,filings,asOf,sources} (B8)
news/outlets.json     [{name,url,feed,country,lean:-1.0..1.0|null,rater,raterLabel,checked}]  -1 far left, +1 far right (B8)
news/stories.json     [{id,title,section,topic,articles[{outlet,url,time,headline,sentiment?,sentimentLabel?,sentimentBy?}],badges[],tickers[],geo?}]
                      finance articles: sentiment -1..1 bearish→bullish, sentimentBy alphavantage|claude (B8)
news/summaries/{date}.json  {written,items:{storyId:{short,long,framing,sentiment,sentimentReason,sources[],written}}}
news/scores/{date}.json  {written,items:{articleUrl:{outlet,basis:"page|opening|text|headline",political,market?,lean:-1..1,leanWhy,sentiment:-1..1|null,sentimentWhy,scored}}}
                      Claude's read of each ARTICLE, written only through jobs/scores.mjs; kept 7 days (16 Dec 2026)
news/text.json       {built,items:{articleUrl:{text}}}  opening + ending of up to 100 top free articles for that scoring run,
                      written by the news job at about 06:50, 13:20, 17:00 and 21:00 Perth, replaced each time (25 Dec 2026)
research/stocks.json  {built,avDate,avCalls,note,names:{TICKER:{overview?{fetched,source,sector,industry,eps,peTrailing,peForward,peg,beta,
                       dividendPerShare,dividendYield,targetPrice,ratings,…},earnings?{reportDate,estimate,…}|null}}}  daily, Alpha Vantage free
                       tier, US names only (Step 6, jobs/research.ts; schema schemas/research.stocks.schema.json)
research/investors.json {built,set,period,note,read{articleUrl:day},names:{TICKER:{holders[{cik,name,kind:"value|growth|hedge|australian|other",shares,value,
                       weight,companies,change{kind,pct}|null,filed,url}],why|null,quotes[{text,who,role,source,url,published}]}}}  jobs/investors.ts, by hand
                       until Sahaj approves its daily timer: who really holds each share (SEC 13F: held on `period`, reported on `filed`) and what investors said, word for word
                       (news articles + jobs/investor-letters.json). Never shared with the friend (J10, 26 Dec 2026)
morning/latest.json   {v,day,written,gmail{status,important[{sender,topic,reply,link}],skipped},outlook{same},reconnect{status,items[{kind,className,title}]}}
                      Saved by his own Claude's morning routine (jobs/morning-prompt.md). Sender and topic only, never what an email
                      says, an amount or a code: jobs/morning-rules.mjs refuses the whole file otherwise (J051, 25 Dec 2026)
morning/brief.json    {v,day,built,blocks[],todos[],moreTodos,newsAt,world[],markets[]}  his day and the biggest stories, news job, 05:00–13:00
                      Perth. The Cloudflare timer joins both into ONE Discord message a Perth day at the first free time (07:45, Sat 13:00)
map/layers/{layer}.geojson
requests/*.json       queued asks from the app (school time / Claude unreachable)
chats/projects.json   {projects:[{id,name,instructions,tickers[],documents[{name,path,added}],archived,created,updated}],
                       chats:[{id,title,project|"quick",folder,archived,created,updated(rename/move/archive),last(message)}]}
                      Lists come from here, so a chat file is read only when opened. Jarvis only (J01, 25 Dec 2026)
chats/{folder}/{chat}.json  {id,created,messages:[{id,role:"user",text,at,device,asked?}|{id,role:"assistant",text,full?,at,model,sources[{name,url?,at}]}]}
                      Answers are short by default (Sahaj, 25 Dec 2026): text = a few lines, always shown with the sources;
                      full = the whole explanation, behind a More button, the same in the bar and on the page (chat/MessageView.tsx)
                      asked: true = also filed in requests/ when sent (the Ask bar, no AI connected yet)
                      "Send to my Mac" files requests/r{question id}.json; its result comes back as message mr{question id} (J05)
                      model ending in "via OpenRouter" = written online, without his dollar amounts or share counts (J05)
                      A message is never edited, so two devices join message by message. Saved once per finished answer.
                      Moving a chat changes `project` only: the file stays in `folder`. Nothing is deleted, only archived
snapshot.md           <=1 page context for Jarvis (built by script). Percentages and prices only: no holding value, cost, dollar gain or share count
widget.json           {v,written,portfolio{aud,usd,pctToday,asOf,stale},blocks[],now,next,todos[],headline{},health{}}  (Phase 8: see phase-8.md)
cards/*.md            Claude work (card format from vault note 01)
```
Categories for to-dos: School, AI, Finance, Muay Thai, Personal, Other (a task can have
several).

Jarvis's brain folder (`jarvis-brain/` with `skills/`, `context/`, `memory/`) lives next
to the Roamies clone, not in this repo and not in `jarvis-data`. Phase 9.

## B8. Round 4 additions (Sahaj, 24 Nov 2026) — win over earlier text
- **News regions:** India, Australia, USA first (own sections), then World. Topics:
  politics, policy, elections, geopolitics/conflict, natural disasters, economic shocks,
  public health, big court rulings.
- **Far-left ↔ far-right bar** at the bottom of every news card: each covering outlet is
  a dot at its `lean`; unrated outlets shown as "Not rated", never on the bar. **Changed 16 Dec 2026
  (Sahaj): a dot is now an ARTICLE, placed by Claude's read of what it says; until it is read, a faded dot
  at its outlet's `lean`.** Badges still use outlet ratings. Include
  far-left and far-right outlets on purpose (excluding conspiracy/very-low-factual ones).
- **Bearish ↔ bullish bar** on every finance news card (Alpha Vantage sentiment;
  fallback "Claude's read"). Finance news covers all of the day's market shocks and
  company events relevant to holdings, watchlist and private watchlist. Data first.
- **Company data:** statements, earnings vs estimates, analyst estimates, ownership,
  insider trades, supply chain (partial, from filings), private-company funding/IPO.
  Free sources only (see skill company-research).
- **Schedule:** Google-Calendar-like day columns, fully customisable colours, repeating
  blocks, and **custom pins** (name, icon, colour, note) on blocks, times or days.
- **To-do:** Todoist-like and fully customisable: categories/labels/priorities editable,
  repeat rules, sections, subtasks, saved filters.
- Skills and MCPs for each section: `.claude/skills/SKILLS-INDEX.md`.

