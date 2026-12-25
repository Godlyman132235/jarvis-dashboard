# Phase 4 — Finance

Research only. Not financial advice. Bloomberg-style dense layout, monospace figures.

- Settings → Holdings (add/edit lots).
- Per-lot and total growth in $ and %, AUD and native currency side by side (FX from
  Frankfurter).
- Home chart: rolling 24h % change, one line per holding + `^NDX`, `^GSPC`, `^AXJO`,
  labelled line ends. Until holdings exist, use top watchlist names.
- Ranges 1D / 5D / 1M / 6M / 1Y / 5Y / since first buy.
- Watchlist by industry: defence, energy, banking/fintech, AI & tech, healthcare,
  entertainment, other. Private companies as news-only rows with an IPO flag.
- One-time research run fills `watchlist.json`: **5 major + 3 emerging per industry,
  refreshed every 3 months (B7)**, each with a source.
- Stock page: price chart, key stats with source + time, lots, and (B8) financial
  statements, earnings vs estimates, analyst estimates, ownership + insider trades,
  supply chain (labelled partial), filings. Private companies: funding, valuation (who
  reported it), IPO flag. Free sources only; skill company-research.
- Cloudflare Worker gives live prices while the app is open.
- MCP: `get_quote`, `get_stats`, `watch_ticker`, `add_lot`. Snapshot adds holdings + day
  moves.
- **Added by Sahaj (26 Nov 2026):** stock page shows P/E and liquidity as graphs too (P/E
  over 5 years, current + quick ratio over time, average daily volume and value traded).
- **Added by Sahaj (26 Nov 2026): politicians' trades.** US House members' trade reports
  from the House Clerk's official index (who filed, when, link to each report). Trade lines
  (ticker, buy/sell, amount range) live inside the PDFs and need a PDF reader package (ask
  Sahaj first). Amounts are ranges, so "growth" is an estimate only. Senate: behind a terms
  page. Australian MPs don't disclose trades: [NO DATA].

**Checks (Sahaj):**
- [ ] US and ASX price match Yahoo (ASX ~20 min delay)
- [ ] two lots at different prices give correct $ and % (show the maths)
- [ ] Worker off → shows "stale"
- [ ] a US holding shows 5 years of statements with SEC as source; an ASX one shows
  what's free or [NO DATA]
- [ ] Politicians' trades lists the latest House reports and each PDF opens
