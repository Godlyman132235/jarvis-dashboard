---
name: finance-news-sentiment
description: Build the finance news feed of the Jarvis dashboard - which market shocks and company events to include each day, how they link to holdings, watchlist and private companies, and the bearish-to-bullish bar on every finance story. Use for finance news fetchers, the finance news column, ticker news, or the sentiment bar.
---

# Finance news and the bearish/bullish bar

Goal: every finance story that matters today for trading decisions, with the data up
front and tone shown on a scale, not mixed into the words. Research only, not advice.

## What to include (daily)
- **Market-wide shocks:** central bank decisions (RBA, Fed, RBI), CPI/inflation, jobs,
  GDP, big index moves, bond yield and currency spikes (AUD, USD, INR), oil/gold/iron ore
  moves, trade/tariff and sanctions news, bank failures, geopolitical supply shocks.
- **Company events:** earnings and guidance, M&A, capital raises, buybacks, dividends,
  management changes, regulatory actions, lawsuits, product launches, downgrades.
- **Private companies on the watchlist:** funding rounds, valuations, IPO filings,
  leadership news (news-only rows with an IPO flag).
- Priority: holdings > watchlist > private watchlist > top-20 market caps > macro.
  Tag each story with tickers and the reason it's relevant ("you hold NVDA").

## Data over opinion
- Lead each card with the numbers: what moved, by how much, versus what was expected
  (e.g. "CPI 3.1% y/y vs 2.9% expected, source ABS, 11:30 AWST").
- Opinion pieces get the Opinion badge and never lead the column.

## The bearish-to-bullish bar (every finance card)
- Horizontal bar at the bottom: left "Bearish", centre "Neutral", right "Bullish".
- Score −1.0..+1.0 per article. **Primary source: Alpha Vantage NEWS_SENTIMENT** (free
  key) which returns `overall_sentiment_score` and per-ticker `ticker_sentiment_score`.
  Their bands: <=−0.35 Bearish, −0.35..−0.15 Somewhat bearish, −0.15..0.15 Neutral,
  0.15..0.35 Somewhat bullish, >=0.35 Bullish. Prefer the per-ticker score when the
  card is about one ticker.
- **Alpha Vantage's news feed became premium-only** (live answer, 11 Dec 2026: "This is a
  premium endpoint"), so on the free key it gives nothing; the news job then waits a week
  before asking again. Its scores are used only if a key ever has access.
- **Claude's read (the working source):** since 16 Dec 2026 the routine (about 07:07, 13:37 and,
  since 26 Dec, 17:15 and 21:15 Perth) scores EVERY new finance article in `news/scores/{date}.json` with a one-line reason
  (`jobs/scores.mjs`; older files used `perSource` inside the summary), plus an overall `sentiment` with a one-line reason. Matched to articles by
  URL, so scores survive story regrouping. Labelled "Claude's read". Never mix the two silently.
- **Word check (always-on backstop, added 14 Dec 2026):** Claude's read runs once a day and
  scores only the stories it summarises (~18), while the news job adds stories hourly, so on
  14 Dec only 5 of 76 finance cards had dots. Every article Claude has not scored gets a grey
  dot from `app/src/news/wordScore.ts`: plain code counting clear market words in its own
  headline (x2) and description (x1), negation flips, each hit sized by the move (a percentage in the
  same clause, or x0.6 for a mild word like "rises"), score = (U-D)/(U+D+2). No market words = a **hollow**
  dot, "not read yet" (until 25 Dec 2026 these showed as solid Neutral: 47 of 53 word-check dots, the main cause of the pile-up). Tap text lists the words counted. Computed in the app, so it needs no job, key or
  network and cannot go stale. Never remove it without a replacement that covers every
  article; ui.test.tsx asserts every finance story with an article gets at least one dot.
- **`market: false`** (since 25 Dec 2026): no news for any company or market (a celebrity story in the finance column); hollow dot.
  The scoring scale is anchored to the size of the news in jobs/summaries-prompt.md, and "tone" and "outlook" follow each
  article's own telling, so two outlets on one event can differ. Copying between outlets is real but small (2 of 30 pairs).
- Each outlet covering the story is a dot (same pattern as the news source bar). Show
  the label and who scored it on hover/tap. No green/red team colours for outlets;
  bar end labels only.
- Store on the article: `sentiment`, `sentimentLabel`, `sentimentBy`
  ("alphavantage" | "claude"), `tickers[]`.

## Limits
- Alpha Vantage free tier is small (about 25 calls a day, shared with the research job).
  **Never list several tickers or topics in one call:** `tickers=A,B` and `topics=x,y` mean
  articles about A **and** B at once, which returns nothing (this broke the bar until 11 Dec
  2026). Use one topic per call (`financial_markets`, `economy_macro`, `earnings`,
  `limit=1000`) and read each article's `ticker_sentiment` for our tickers. Keep only
  articles that match Jarvis news (same URL or same event) or name our tickers. At most
  twice a day; record Alpha Vantage's own message in news/meta.json `avNote`, and show
  the reason on "No score yet".

## Tests
Fixtures: score → label mapping at each band edge; per-ticker preferred over overall;
fallback labelled "Claude's read"; holdings stories rank above macro of equal size.
