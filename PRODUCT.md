# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
One person: Sahaj, the owner. He isn't technical. The dashboard stays open all day on his Mac
(Tauri app plus a menu-bar item) and he checks it on his iPhone (an installed web app plus a
Scriptable widget). He uses it for quick looks at his to-dos, habits, schedule, prices, news
and the world map, and he asks Jarvis to do things. Confirmed by Sahaj on 2 Dec 2026.

## Product Purpose
A personal command centre: everything Sahaj needs today on one screen, kept up to date by plain
code (GitHub Actions jobs, a Vercel price function), with Jarvis (Claude) for requests and the
daily news summaries. It works when he can see where he stands at a glance and act in one tap.

## Positioning
It's built for one person's real day: Perth time, his quiet hours, his holdings and watchlist,
his school and Muay Thai schedule, and his India, Australia and USA news regions. An assistant
named Jarvis lives inside it. It's research, not orders: his own copy may end a stock page with a view,
and friends' copies are research-only.

## Operating Context
- The Mac app is open all day beside other work, so motion at rest has to stay calm and cheap.
- The phone is for quick checks: Now strip first, then To-do, Portfolio, Finance news, Map
  preview and World news.
- Data lives in the private repo `jarvis-data` and syncs between devices.
- Discord carries alerts and reminders. Replying "done" to a ping ticks it off.

## Capabilities and Constraints
- Home grid on desktop (≥1200px) has 4 columns:
  - To-do and Habits;
  - Portfolio over Finance news;
  - Map over World news;
  - the Today strip.
  Section titles open full pages.
- The full spec is `docs/spec/`. The UI upgrade blueprint is `docs/archive/ui-upgrade-plan.md`.
- Free only. No new package without asking Sahaj first.
- Never invent a number. Every figure has a source and a time. A missing value shows as
  `[NO DATA: reason]`. A failed fetch keeps the last value and marks it "stale".
- Finance screens say "Research only. Not financial advice." There's no buy, sell or hold
  language anywhere.
- In Sahaj's own copy a stock page ends with a view (26 Dec 2026): a lean with how sure it is, the
  main reason and what would change its mind, after both cases and a check of his own limits. Never
  an order, never a score. Friends' copies are research-only: the view isn't in their build at all.
- No model-written code runs in the app. Claude's work arrives as data cards.
- Jarvis never handles passwords. It asks for a one-tap OK before any payment and before any
  message or email is sent to someone.

## Brand Commitments
- The name is **JARVIS**, inspired by Iron Man: a sci-fi heads-up display that should feel
  alive, sleek and modern.
- Sahaj decided the visual direction on 2 Dec 2026 and it is final. It's recorded in DESIGN.md
  and in `docs/archive/ui-upgrade-plan.md` section 1.
- Plain English everywhere.

## Evidence on Hand
- Real data comes from `jarvis-data`: to-dos (imported from Todoist), habits, schedule blocks,
  holdings and the watchlist, news stories and summaries, and map layers.
- Sahaj's reference images and recordings are on his Desktop (listed in
  `docs/archive/ui-upgrade-plan.md` section 2). They're copyrighted, so they never go in the repo.
- There are no testimonials, customers or metrics. It's a private tool, so none should be
  invented.

## Product Principles
1. **Reading wins.** When the look and easy reading pull apart, text and numbers stay crisp
   (Sahaj, 2 Dec 2026).
2. **Glance first.** The most important state shows without clicking. Detail is one tap away.
3. **Honest data.** A source and time sit on every figure. Stale or missing data is shown,
   never hidden.
4. **Calm all day.** It's always open, so motion is gentle, stops with Reduce motion, and
   pauses when the window is hidden.
5. **One person's tool.** Choose for Sahaj's real routine, not for general users.

## Accessibility & Inclusion
- Body text meets WCAG AA contrast.
- `prefers-reduced-motion` turns all motion off and leaves the screen fully readable.
- There's lighter motion under 768px.
- Touch targets work on iPhone, and tilt and hover effects are for a mouse only.
