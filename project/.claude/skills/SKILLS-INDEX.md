# Skills index: what to use for each part of the app

Claude: read this when starting work on a section, pick the skills and tools listed
for it, and follow them. Skills in this folder load by themselves when a task matches.
The MCPs listed here must be added once on Sahaj's Mac (setup at the bottom).
House rules in CLAUDE.md always win, especially research-not-advice, never invent a
number, and free only.

## By app section

| Section | Skills (this folder) | MCPs | Free data |
|---|---|---|---|
| **Whole app look** | frontend-design, trading-terminal-ui | playwright (screenshots), context7 (library docs) | n/a |
| **World news** (India, Australia, USA, China, then world) | unbiased-news | (none needed; fetchers are plain code) | Outlet RSS feeds, GDELT DOC API, Guardian Open Platform (free key) |
| **Far-left ↔ far-right bar** | unbiased-news | n/a | Ratings from MBFC (main), AllSides / Ad Fontes (by hand), rater named |
| **Claim checks and "Confirmed" badge** (Phase 5) | source-verification, fact-check-workflow (MIT, from jamditis/claude-skills-journalism, installed 26 Nov 2026) | n/a | Primary sources, filings, court records |
| **Finance news** + **bearish ↔ bullish bar** | finance-news-sentiment, unbiased-news (grouping, badges) | alphavantage | Alpha Vantage NEWS_SENTIMENT (free key), outlet RSS |
| **Finance terminal: prices and charts** | trading-terminal-ui, market-data-integrity | context7 (Lightweight Charts docs) | Yahoo via our Worker, Frankfurter FX |
| **Company data: statements, estimates, ownership, supply chain, private cos** | company-research, market-data-integrity | openbb, sec-edgar, alphavantage | SEC EDGAR, Yahoo, Alpha Vantage, FRED, Form D |
| **Written research** (when Sahaj asks Claude/Jarvis) | earnings-preview, earnings-analysis, thesis-tracker, catalyst-calendar, competitive-analysis, sector-overview | openbb, sec-edgar, alphavantage | same as above |
| **Alerts (5% / 15%) and reminders** (Phase 7: Discord, quiet hours, per-habit times, block and to-do pings, repeat until a `done` reply) | discord-pings (project skill), market-data-integrity, schedule-todo-ui, security-review, workers-best-practices, wrangler, workers-development, workers-profiling (official Cloudflare, Apache-2.0, installed 26 Nov 2026) | cloudflare-docs, context7 | our fetched prices (Yahoo via our code), Discord webhooks (secrets DISCORD_WEBHOOK_URL = alerts, DISCORD_WEBHOOK_URL_2 = reminders) |
| **Mac app, menu bar, Glance window, iPhone widget, Status board** (Phase 8) | tauri-v2 (MIT, from pedronauck/skills, installed 26 Nov 2026), mac-app-widgets (project skill), schedule-todo-ui, market-data-integrity, frontend-design, security-review | context7 (Tauri docs), cloudflare-docs | our own `widget.json`, GitHub API with a read-only token, macOS Keychain (item jarvis-mcp / github) |
| **World map** (Phase 6: layers, pins, hotspots, chokepoints) | world-map (project skill with verified sources), maplibre-tile-sources, maplibre-source-wiring, maplibre-cartography, maplibre-fonts-glyphs (MIT, from maplibre/maplibre-agent-skills, installed 26 Nov 2026), frontend-design, dataviz | context7 (MapLibre docs), cloudflare-docs (Worker route) | USGS, GDACS, NASA EONET, NWS, IODA, GDELT files, adsb.lol, Wikidata, OFAC, IMF PortWatch, OpenFreeMap (see world-map) |
| **Schedule** (Google-Calendar-like, colours, pins) | schedule-todo-ui | context7 (FullCalendar docs) | own data in jarvis-data |
| **To-do** (Todoist-like, fully customisable) and **habits** | schedule-todo-ui | Todoist connector only for the one-off import | own data in jarvis-data |
| **jarvis-mcp** (link to Roamies) | jarvis-mcp, mcp-builder, jarvis-data | n/a | n/a |
| **Jarvis / Roamies changes** (Phase 9) | roamies-upgrade, jarvis-mcp | n/a | n/a |
| **Testing and wrap-up** | webapp-testing, finish-step | playwright | n/a |
| **Session start** | start-phase | n/a | n/a |
| **Any read/write of jarvis-data** (app, Jarvis, jobs) | jarvis-data | n/a | n/a |

## Plugins added 1 Jan 2027 (on for every chat on this Mac)

Order when they disagree: Sahaj's words, CLAUDE.md and DESIGN.md, the project skills above, then these.

| Plugin | Made by | Use it for | Don't |
|---|---|---|---|
| Graphify (`graphify query / def / callers / outline`) | Graphify-Labs, Apache-2.0, 0.9.139 | Finding code before opening files | Trust it blindly: it matches words, so check the file |
| ponytail | DietrichGebert, MIT, 5.4.0 | Writing the smallest code that fully meets "Done when"; `/ponytail-review` | Cut anything he asked for, tests, or safety checks. `ponytail-task-to-pr` only when he asks |
| agent-skills (26) | addyosmani, MIT, 0.6.22 | Debugging, tests, security and code review, where no project skill covers it | Use its ship, git or CI skills over this project's own steps |
| taste-skill | Leonxlnx, MIT, 2.6.0 | Checking layout, spacing and wording of a screen | Change Jarvis's colours, fonts or look |
| Brand design files: `~/Developer/design-library/` | VoltAgent, MIT | Layout ideas for a new screen, one or two files | Copy a brand, or load the whole folder |

`claude-backup` (`~/Developer/claude-backup/README.md`): Claude Code on other companies' models after the limit. Never for private work, never in the loops.

## Every skill in this folder

| Skill | Made by | Purpose |
|---|---|---|
| jarvis-data | Custom | Data store rules: merge by id, schemas first, Perth time, offline queue, snapshot.md |
| jarvis-mcp | Custom | Jarvis tools for to-dos/habits/requests; how Jarvis asks follow-up questions |
| roamies-upgrade | Custom | Jarvis memory, fewer Allow prompts, fewer tokens, casual voice (phase-9.md wins on detail) |
| start-phase | Custom | `/start-phase`: pull, read plan, 8-line plan, wait for go |
| finish-step | Custom | `/finish-step`: tests, screenshots, reviews, commit, build log, Sahaj's checks |
| frontend-design | Anthropic (Apache-2.0) | Distinctive, non-generic UI |
| trading-terminal-ui | Custom | Bloomberg-style dense finance screens and charts |
| market-data-integrity | Custom | No invented numbers; time zones; holdings maths; alert rules |
| unbiased-news | Custom | Coverage priorities, far-left↔far-right source bar, grouping, badges, neutral summaries |
| finance-news-sentiment | Custom | Which finance events matter daily; bearish↔bullish bar |
| company-research | Custom | Free statements, estimates, ownership, supply chain, private companies |
| earnings-preview | Anthropic financial-services (Apache-2.0) | Before-earnings setup: what to watch, bull/bear scenarios |
| earnings-analysis | Anthropic financial-services (Apache-2.0) | After-earnings beat/miss report |
| thesis-tracker | Anthropic financial-services (Apache-2.0) | Keep a thesis per holding/watchlist name up to date |
| catalyst-calendar | Anthropic financial-services (Apache-2.0) | Upcoming earnings, macro and regulatory dates |
| competitive-analysis | Anthropic financial-services (Apache-2.0) | Competitor and market-map research |
| sector-overview | Anthropic financial-services (Apache-2.0) | Industry overviews (defence, energy, AI…) |
| schedule-todo-ui | Custom | Customisable to-do, habits, week schedule with pins |
| mcp-builder | Anthropic (Apache-2.0) | Building jarvis-mcp well |
| webapp-testing | Anthropic (Apache-2.0) | Click-through tests in a real browser |

The Anthropic financial-services skills were written for banks with paid data. Each now
starts with a "Jarvis house rules" block: ask summary or full report, free data only,
research not advice, bull and bear sides, finance terms explained in brackets.

## MCPs: what they are and how to add them (Sahaj does this once)

Already in this repo's `.mcp.json` (turn on automatically): **context7**, **cloudflare-docs**, **playwright**.

Add these yourself (they need a key or your email, which must not go in the repo):

0. Install `uv` once (runs Python tools): `curl -LsSf https://astral.sh/uv/install.sh | sh`, then restart the terminal.
1. **alphavantage** (official Alpha Vantage server, Apache-2.0): get a free key at alphavantage.co/support/#api-key, then
   `claude mcp add alphavantage -s user -e ALPHAVANTAGE_API_KEY=YOUR_KEY -- uvx alphavantage-mcp`
2. **sec-edgar** (open source, AGPL-3.0; US filings, statements, insider trades). The SEC asks every app for a name + email:
   `claude mcp add sec-edgar -s user -e SEC_EDGAR_USER_AGENT="Your Name (you@example.com)" -- uvx sec-edgar-mcp`
3. **openbb** (OpenBB, Apache-2.0; the biggest free finance toolkit). Optional, bigger install:
   `claude mcp add openbb -s user -- uvx --from openbb-mcp-server openbb-mcp`

Check with `/mcp` in Claude Code. If one fails, remove it with `claude mcp remove NAME`.

## Plugins (already on)
security-guidance, typescript-lsp, commit-commands, skill-creator (Anthropic's official marketplace).

## For Jarvis (Roamies) later, Phase 9
Copy the research skills (company-research, finance-news-sentiment, unbiased-news,
earnings-preview, thesis-tracker, catalyst-calendar) into `jarvis-brain/skills/`, and add
the same three finance MCPs plus jarvis-mcp to `~/AI-Assistant/Data/mcp.json`.

## UI review
`web-design-guidelines` (Vercel, installed 24 Nov 2026): checklist for forms, focus, hover, touch and copy. Use with frontend-design; our sentence-case copy rule wins over its Title Case rule.

## Verification
`verification-before-completion` (obra/superpowers, installed 25 Nov 2026): no "done" claim without fresh test/build output; check the phase plan line by line before finishing.
