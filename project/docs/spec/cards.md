# Cards — how Claude puts work into the app

Copied from vault note "01 Features and layout" (card format, the contract) at Phase 2.
Checked by `app/src/lib/cards.ts` (jarvis-mcp and the chats' OK button both use it); `add_card` refuses a card that breaks these rules and says why.

Every piece of Claude's work is one Markdown file in `jarvis-data/cards/<id>.md`. The header
tells the app where and how to show it; the body is normal Markdown.

```yaml
---
id: 2026-11-20-msft-q1-review        # unique, date first (the tool makes it from the date + title)
kind: analysis                       # analysis | chart | list | event | image | note | request | brief
panel: finance                       # todo | schedule | finance | news | map
ticker: MSFT                         # optional
title: Microsoft Q1 FY27 results in one page
created: 2026-11-20T15:40:00+08:00
author: claude-chat                  # claude-chat | claude-code | roamies | sahaj
sources:                             # required for analysis, chart, brief
  - name: Microsoft investor relations
    url: https://...
    accessed: 2026-11-20
confidence: medium                   # high | medium | low, with the reason in the body
chart:                               # only for kind: chart; data, never code
  type: line                         # line | bar | area | candle | pie | table
  x: [2023, 2024, 2025, 2026]
  series:
    - name: Revenue (US$bn)
      values: [211.9, 245.1, 281.7, 0]
image: gallery/2026-11-20-msft.png   # only for kind: image
---
Body in Markdown. Ends with "What would change this view" and "Not financial advice."
```

> A card is a finished piece of work with its own saved numbers. To keep a live chart, table or figure on the Portfolio
> or a stock's page, the assistant pins a **widget** instead (`add_widget`; `portfolio/widgets.json` in 00-core B3).

## Rules
- `kind`, `panel`, `author` must be one of the listed values; `title` and a body are required.
- `analysis`, `chart`, `brief` need at least one source with `name`, `url` (http/https) and `accessed` (YYYY-MM-DD).
- `chart` needs `chart.type`, `chart.x`, and every series' `values` the same length as `x`; numbers only.
- `event` needs `start`, `end` (ISO date-time) and `layer`. `image` needs `image`.
- Finance-panel `analysis` and `brief` cards must say "Not financial advice." (product rule B1.1).
- Charts are data plus a chart type. The app draws them. No HTML or scripts from Claude run:
  a body containing `<script`, `<iframe` or `javascript:` is refused.
- A `list` card uses Markdown checkboxes; the app turns them into to-do items (later phase).
- The app shows unknown or broken cards as plain text with a warning, never breaks. Showing cards
  inside panels arrives with each panel's phase.
