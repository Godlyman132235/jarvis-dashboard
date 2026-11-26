# worker/ — price and filings proxy

`src/proxy.js` answers `/api/*` for the app:

| Route | What | Source | Cache |
|---|---|---|---|
| `/api/quotes?s=AAPL,BHP.AX,^NDX` | last price, day change, intraday line | Yahoo Finance chart API | 60 s |
| `/api/chart?s=AAPL&range=1d\|5d\|1mo\|6mo\|1y\|5y\|max` | price history | Yahoo Finance | 60 s (1d) / 15 min |
| `/api/fx?base=USD&to=AUD&date=latest\|YYYY-MM-DD` | exchange rate | Frankfurter (ECB) | 1 h / 30 days |
| `/api/fxseries?base=USD&to=AUD&from=YYYY-MM-DD` | daily rates to today | Frankfurter (ECB) | 1 h |
| `/api/map/live?layer=quakes\|mil` | live quakes (USGS week, M4.5+) / military aircraft (adsb.lol, trimmed) | USGS, adsb.lol | 60 s |
| `/api/house/fd?year=2026` | US House disclosure index (ZIP, passed through) | House Clerk | 6 h |
| `/api/sec/company?ticker=AAPL` | statements facts + filings list | SEC EDGAR | 6 h |
| `/api/sec/insiders?ticker=AAPL` | last 15 Form 4 insider trades | SEC EDGAR | 6 h |

It runs in two places, same code:
- **Live site:** as a Cloudflare Pages Function (`functions/api/[[path]].js`), behind the
  password lock, so it is never an open proxy. Deploys with the site; no extra setup.
- **On the Mac:** inside `npm run dev` (Vite plugin in `app/vite.config.ts`).

If an upstream fails, the route returns an error and the app keeps its last good value
marked "stale" (skill market-data-integrity). Nothing is guessed or filled in.
