---
name: market-data-integrity
description: Rules and checks for any code that fetches, stores or calculates market data (prices, FX, portfolio growth, lots, alerts thresholds, market hours). Use when touching worker/, jobs/ price or FX fetchers, holdings maths, or the 5%/15% alert logic.
---

# Market-data integrity

The app must never show a wrong or invented number. When in doubt, show
`[NO DATA: reason]`.

## Sources (free only)
- Prices: Yahoo Finance through our Cloudflare Worker (60s cache). ASX tickers end in
  `.AX`. ASX quotes are ~20 min delayed: label them "delayed".
- Indexes: `^AXJO` (ASX 200), `^GSPC` (S&P 500), `^NDX` (Nasdaq 100).
- FX: Frankfurter (ECB rates, business days only; weekend = Friday's rate, say so).
- Every stored figure carries `source` and `asOf` (ISO UTC). The UI shows both.

## Time and market hours
- Store UTC. Display Australia/Perth (UTC+8, no daylight saving).
- ASX hours are Sydney time, US hours are New York time, and both shift with daylight
  saving at different dates. Use `Intl` time zones ('Australia/Sydney',
  'America/New_York'), never hard-coded offsets. Respect exchange holidays (skip fetch
  or mark "market closed").

## Holdings maths (show the working in tests)
- A lot = units, price, fees, currency, date. Cost = units × price + fees.
- Value now = units × last price. Gain $ = value − cost. Gain % = gain / cost × 100.
- Total across lots = sums of cost and value, not an average of percentages.
- AUD view: convert each lot with today's FX for value and the buy-date FX for cost,
  and label it "incl. currency moves". Native currency shown beside it.
- Day change uses the previous close, not the open.
- Use integer cents (or a decimal library) for money; round only when displaying.

## Failure handling
- Fetch fails → keep last good value, mark "stale" with its time; never fill a gap
  by interpolating.
- Sanity check each quote: price > 0, change within ±60% in a day unless a split is
  flagged, otherwise reject and log it.
- Splits/dividends: don't adjust lots silently; flag for Sahaj.

## Alerts
- 5% day move on holdings + watchlist; 15% on holdings + watchlist + top 20 by market
  cap of S&P 500 and ASX 200 (breaks quiet hours, never school hours). Quiet hours in
  docs/spec/00-core.md B1.5. Bundle alerts within 10 minutes.
- Each alert includes ticker, move, price, time, source, and a news headline if one
  exists. No advice words (buy, sell, hold, target).

## Tests
Fixed JSON fixtures, never live calls: two lots at different prices, an FX
conversion, a stale fetch, a DST-boundary date, a 15% move during school hours (held).
