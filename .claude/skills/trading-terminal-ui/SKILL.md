---
name: trading-terminal-ui
description: Build the finance screens of the Jarvis dashboard as a dense, Bloomberg-style trading terminal (portfolio, charts, watchlist, stock pages, quote tables). Use for any finance UI, chart, ticker table or number display in app/.
---

# Trading-terminal UI

Goal: a terminal that feels like Bloomberg / TradingView, but calmer and in Sahaj's
look (tokens in docs/spec/phase-1.md). Research only, never advice.

## Layout
- Dense but scannable: 12–13px table text, 11px labels in caps with letter-spacing,
  8px grid, 1px `--border` dividers instead of heavy cards inside a panel.
- Every panel: title row (caps label left, source + "as of 14:32 AWST" right in muted
  text), body, optional footer. Footer on every finance screen:
  "Research only. Not financial advice."
- Tables: sticky header, right-aligned numbers, left-aligned names, row hover
  highlight, sortable columns, keyboard up/down to move the selection.
- Keyboard first on desktop: `/` focuses ticker search, `Esc` closes, `1–7` switch
  chart ranges. Show the shortcut in a tooltip.

## Numbers
- Monospace with `font-variant-numeric: tabular-nums` so digits line up.
- Up `#2BB673`, down `#E5484D`, flat muted. Never colour alone: add ▲ / ▼ and a sign
  (+1.24%, −0.80%). Use a true minus sign (−).
- Format with `Intl.NumberFormat('en-AU')`: currency with code when two currencies
  sit side by side ("A$1,234.50" next to "US$812.10"); % to 2 dp; big numbers compact
  (1.2B) only in tight cells, full value in the tooltip.
- Brief flash (200ms background tint) when a live price changes; none under
  `prefers-reduced-motion`.
- Missing value → `[NO DATA: reason]` in muted text. Old value → keep it, add a
  "stale" pill with its time. Never show 0 for missing.

## Charts (TradingView Lightweight Charts)
- Dark theme from tokens: background transparent, grid lines `#262838` at low
  opacity, text `#9A9AA8`, crosshair visible, `localization.locale = 'en-AU'`.
- Comparing holdings with indexes: `priceScaleMode: PriceScaleMode.Percentage` (or
  rebase to 0% yourself) so ASX and US lines share one axis. Label line ends with the
  ticker in the line's colour. Index lines thinner and muted.
- Times are UTC timestamps in data; display in Australia/Perth.
- Resize with a ResizeObserver; `chart.remove()` on unmount; update with
  `series.update()` for ticks, not `setData()`.
- Ranges: 1D 5D 1M 6M 1Y 5Y "Since first buy". Show the range's % change in the header.
- Clicking a line selects that ticker (filters finance news, per phase 5).

## Performance
- Price ticks must not re-render the page: keep live quotes in a small store and
  subscribe per row (memoised rows).
- Virtualise lists over ~100 rows.

## Before finishing
Take one Playwright screenshot at 390px and one at 1440px and check: numbers align,
both currencies are visible, no colour-only signals, footer present, source + time
shown on every figure.
