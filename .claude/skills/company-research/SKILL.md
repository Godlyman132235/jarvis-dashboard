---
name: company-research
description: Get and show trader-grade company data for free - price history, financial statements, earnings and analyst estimates, ownership and insider trades, supply chain links, and private-company data - for holdings, watchlist and private watchlist names. Use when building the stock page, company research jobs, or answering "research this company".
---

# Company research (free sources only)

Goal: the data a professional trader checks, from free sources, every figure with
source + time (see market-data-integrity). Research only, not advice.

## What a stock page shows
| Section | Content | Free source (first choice → fallback) |
|---|---|---|
| Price | Chart 1D–5Y, volume, 52w range | Our Worker (Yahoo) |
| Key stats | Market cap, P/E, EV/EBITDA, dividend yield, beta | Yahoo via Worker → OpenBB (yfinance) |
| Statements | Income, balance sheet, cash flow, 5 years + last 4 quarters | US: SEC EDGAR XBRL (company facts) → Yahoo. ASX: Yahoo → company annual report link |
| Earnings | Last 8 quarters actual vs estimate, next date | Alpha Vantage EARNINGS + EARNINGS_CALENDAR → Yahoo |
| Estimates | Consensus EPS/revenue, number of analysts, revisions | Yahoo (via OpenBB) → Finnhub free tier |
| Ownership | Top institutions (13F), insider buys/sells (Form 4) | SEC EDGAR → Yahoo holders. ASX: substantial holder notices (ASX announcements) |
| Supply chain | Main customers, suppliers, concentration | 10-K "customers"/"suppliers"/"concentration" sections (SEC) + news. **Always label "partial, from filings"** |
| Filings & news | Latest 10-K/10-Q/8-K or ASX announcements | SEC EDGAR / ASX announcements page |

## Private companies
- Rows are news-first: funding rounds, valuation reported, investors, IPO filing flag.
- Free sources: SEC **Form D** filings (US private raises), company press releases,
  news. Never show a private valuation without naming who reported it.

## MCP tools (when connected)
- **openbb**: broad free data (yfinance, SEC, FRED). Use for statements, estimates,
  holders, macro.
- **sec-edgar**: US filings, XBRL statements, insider trades, filing sections.
- **alphavantage**: earnings, fundamentals, news sentiment (rate-limited).
- In the app itself, fetch with plain code in jobs/ (GitHub Actions), not via MCP.

## Rules
- Cache everything in jarvis-data (`market/companies/{ticker}.json`) with `asOf`;
  statements refresh after each earnings date, not daily.
- ASX coverage is thinner than US: show `[NO DATA: not available free for ASX]`
  rather than guessing.
- Use the Anthropic skills earnings-preview / earnings-analysis / thesis-tracker /
  catalyst-calendar / competitive-analysis / sector-overview for written research,
  but with these free sources and the research-not-advice rule.
