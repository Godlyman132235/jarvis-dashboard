# Phase 5 — News + summaries

Feeds from vault note "03 Data sources" + Indian outlets (rated by hand) → copy the
outlet list into `news/outlets.json` once. Grouping by title similarity + time.

Sections: India, Australia, USA (shown first), World, Geopolitics, Economy & markets,
My stocks. Topics (B8): politics, policy, elections, conflict, natural disasters,
economic shocks, public health, big court rulings.

**Bars (B8):** every world-news card ends with a **far-left ↔ far-right** bar (a dot per
outlet at its `lean`; unrated = "Not rated" chip). Every finance-news card ends with a
**bearish ↔ bullish** bar (Alpha Vantage sentiment, fallback "Claude's read"). Skills:
unbiased-news, finance-news-sentiment.

Apple News-style cards: title, short summary, time, outlet count. Story page: long
summary, far-left ↔ far-right bar from `lean` with rater names, outlet headlines linking
to the originals, badges (Confirmed, Single-source, Blind spot, Opinion).

**Summary task:** write the cloud task prompt in `jobs/summaries-prompt.md` (<=40 lines;
neutral, sourced, "claimed / according to" kept; JSON out; skip stories already
summarised). **Since 26 Dec 2026: four times a day, about 07:07, 13:37, 17:15 and 21:15 Perth (two from 16 Dec), and it first scores every new
article for both bars (`jobs/scores.mjs`, `news/scores/`).** Before: **once a day at 07:00 Perth, one batched run: ~25–30 long summaries
(top stories across sections + anything about holdings/watchlist), short summaries for
the rest from feed descriptions. Keep output compact to limit Pro usage (B7).**
Before summaries exist, show the feed's own description.

Finance news column on the home screen is filtered to holdings / watchlist / economy;
clicking a chart line filters it to that ticker; news about a ticker shows a marker on
its line.

**Built 26 Nov 2026 (notes):** ratings from Media Bias/Fact Check pages read on 26 Nov 2026
(50 outlets, 4 "Not rated", 7 listed as questionable: shown with a hollow dot, never counted
toward Confirmed). Outlets with no working feed use a Google News search for their site.
Hourly job: `.github/workflows/news.yml` (needs secret JARVIS_GITHUB_TOKEN; optional
ALPHAVANTAGE_API_KEY). Summary task prompt: `jobs/summaries-prompt.md`.

**Checks (Sahaj):**
- [ ] a big story shows dots on both sides of centre on the left/right bar
- [ ] a finance story shows a bearish/bullish dot with who scored it
- [ ] every label names its rater
- [ ] summaries appear in the app after a scheduled run
- [ ] clicking a chart line filters the news
