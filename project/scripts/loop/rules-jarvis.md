## This project: the Jarvis dashboard
React, Vite and TypeScript in `app/`, server functions on Vercel in `api/`, timed jobs in `jobs/`, his data tools in `mcp/`, Mac app in `tauri/`, reminders timer in `worker-cron/`. One app for iPhone and Mac.
Where things live: the file map in `CLAUDE.md` (find your row with grep, don't read it all). Core rules and data shapes: `docs/spec/00-core.md` (B1, B3). Skills by task: `.claude/skills/SKILLS-INDEX.md`. Full rules: `CLAUDE.md`. Open those only for a question this page doesn't answer.

- **The look is `DESIGN.md`**, the product rules `PRODUCT.md`. They win over every design skill.
- Cards and answers are data: no code written by a model runs in the app. Fetching is plain code.
- Every merged change also reaches his friend's "Dashboard" edition (`app/src/editionCore.ts`, `docs/friend-edition.md`). His own view, limits, chats, pinned widgets and calendar stay out of it, by a switch with a test.
- His copy may end a stock page with a lean and how sure it is. Friends' copies never do. Never Buy, Hold or Sell, and never a score.
- Every figure has its source and time; none: `[NO DATA: reason]`. A missing price is never 0. Everything works with no holdings.
- His data (`jarvis-data`) is read again before each write and merged item by item, the newest wins. An older app version must still read the file.
- The app never does these without his tap: delete anything (files, to-dos, habits, blocks, reminders), pay, send a message. It never handles passwords. One exception is being built: a paid model he picked himself in the phone chat, inside his daily limit (step J111).
- Times are Perth time. Quiet hours: 00-core B1.5. This repo is public: nothing private in code, tests, notes or pictures.
- A browser test uses a fresh browser with made-up data. His own test browser is connected to his real data: never use that one.
- Tests: `npm test` in the main folder; `npm run typecheck && npx vitest run` in `app/` and in `mcp/`.
- Library code (React, Vite, Tailwind, Tauri, Lightweight Charts, FullCalendar, MapLibre): check today's docs with Context7. Hosting is Vercel's free plan.
