---
name: thesis-tracker
description: Maintain and update investment theses for portfolio positions and watchlist names. Track key data points, catalysts, and thesis milestones over time. Use when updating a thesis with new information, reviewing position rationale, or checking if a thesis is still intact. Triggers on "update thesis for [company]", "is my thesis still intact", "thesis check", "add data point to [company]", or "review my positions".
---

> **Jarvis house rules (override anything below).** This skill was written for banks with
> paid data; here it serves Sahaj, a student heading toward investment banking.
> - **Ask first:** if Sahaj hasn't said, ask "Summary or full report?" Summary = one screen
>   (≤150 words + a key-numbers table). Full report only when he picks it.
> - **Free data only:** Yahoo (via our Worker), SEC EDGAR, Alpha Vantage, FRED, OpenBB,
>   company filings and IR pages, ASX announcements. If a figure needs a paid source
>   (FactSet, Bloomberg, S&P CapIQ), say `[NO DATA: paid source]` instead.
> - **Research, never advice:** no buy/sell/hold, price targets or position sizes. End with
>   "Research only. Not financial advice."
> - **Never one-sided:** always give the bull case *and* the bear case (and the main
>   disagreement between analysts), in proportion to the evidence.
> - **Finance terms are fine, explained in brackets the first time**, e.g. "EPS (earnings per
>   share: profit divided by the number of shares)".
> - Every number has a source and a date (market-data-integrity skill).

# Thesis Tracker

## Workflow

### Step 1: Define or Load Thesis

If creating a new thesis:
- **Company**: Name and ticker
- **Position**: Long or Short
- **Thesis statement**: 1-2 sentence core thesis (e.g., "Long ACME — margin expansion from pricing power + operating leverage as mix shifts to software")
- **Key pillars**: 3-5 supporting arguments
- **Key risks**: 3-5 risks that would invalidate the thesis
- **Catalysts**: Upcoming events that could prove/disprove the thesis (earnings, product launches, regulatory decisions)
- **Target price / valuation**: What's it worth if the thesis plays out
- **Stop-loss trigger**: What would make you exit

If updating an existing thesis, ask the user for the new data point or development.

### Step 2: Update Log

For each new data point or development:

- **Date**: When this happened
- **Data point**: What changed (earnings beat, management departure, competitor move, etc.)
- **Thesis impact**: Does this strengthen, weaken, or neutralize a specific pillar?
- **Action**: No change / Increase position / Trim / Exit
- **Updated conviction**: High / Medium / Low

### Step 3: Thesis Scorecard

Maintain a running scorecard:

| Pillar | Original Expectation | Current Status | Trend |
|--------|---------------------|----------------|-------|
| Revenue growth >20% | On track | Q3 was 22% | Stable |
| Margin expansion | Behind | Margins flat YoY | Concerning |
| New product launch | Pending | Delayed to Q2 | Watch |

### Step 4: Catalyst Calendar

Track upcoming catalysts:

| Date | Event | Expected Impact | Notes |
|------|-------|-----------------|-------|
| | | | |

### Step 5: Output

Thesis summary suitable for:
- Morning meeting discussion
- Portfolio review
- Risk committee presentation

Format: Concise markdown or Word doc with the scorecard, recent updates, and current conviction level.

## Important Notes

- A thesis should be falsifiable — if nothing could disprove it, it's not a thesis
- Track disconfirming evidence as rigorously as confirming evidence
- Review theses at least quarterly, even when nothing dramatic has happened
- If the user manages multiple positions, offer to do a full portfolio thesis review
- Store thesis data in a structured format so it can be referenced across sessions
