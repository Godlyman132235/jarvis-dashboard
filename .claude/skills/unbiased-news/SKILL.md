---
name: unbiased-news
description: Build and write the world/politics news side of the Jarvis dashboard so it stays balanced and sourced, with India, Australia and the USA first. Covers feeds, story grouping, the far-left to far-right source bar, badges, blind spots and the daily neutral summaries prompt. Use for anything in news/, jobs/ news fetchers, jobs/summaries-prompt.md, or the news UI. (Finance news tone uses finance-news-sentiment.)
---

# Unbiased news

Goal: Sahaj sees every major story from several sides, knows who said what, and can
tell fact from claim. Ground News-style, Apple News look.

## Coverage
- **Priority regions:** India, Australia, USA (own sections, shown first). Then World.
- **Topics that count as major:** politics, policy and law changes, elections,
  geopolitics and conflict, natural disasters and emergencies, economic shocks
  (rates, inflation, jobs, currency, commodity, market crashes), public health,
  big court rulings. Skip celebrity and sport unless it moves markets or policy.
- Rank stories by number of outlets covering them, then recency, then priority region.

## Outlets and the far-left to far-right scale
- `news/outlets.json` holds each outlet with `lean` from **−1.0 (far left)** to
  **+1.0 (far right)**, 0 = centre, plus `rater`, `raterLabel` and `checked` date.
- Map raters to `lean`: AllSides Left −0.67, Lean Left −0.33, Center 0, Lean Right
  +0.33, Right +0.67. Ad Fontes bias score ÷ 42. MBFC: Extreme Left −1.0, Left −0.67,
  Left-Center −0.33, Least Biased 0, Right-Center +0.33, Right +0.67, Extreme Right +1.0.
  Use the rater that exists for that outlet and name it. Indian outlets are hand-rated
  from MBFC where listed, otherwise `lean: null` and the UI says "Not rated".
- **Include both ends on purpose** so Sahaj sees the full range: at least one far-left
  and one far-right outlet per priority region where a rated one exists. Exclude outlets
  a rater marks as conspiracy/very low factual reporting; show their absence, not them.
- Never invent a rating.

## The source bar (every news card)
- A thin horizontal bar at the bottom of each story card: left end "Far left", right
  end "Far right", centre tick. Each outlet covering the story is a dot at its `lean`;
  hovering/tapping a dot shows outlet name, rater and label. Unrated outlets sit
  in a separate grey "Not rated" chip, never on the bar.
- Single-article items show one dot. Colour stays neutral (no red/blue team colours);
  use the accent for the selected dot only.

## Grouping stories
- Group articles by title similarity (normalise case, strip outlet names and
  punctuation, word overlap) within 36 hours, plus shared named entities if available.
  Prefer under-grouping to merging different stories.

## Badges (exact meanings)
- **Confirmed**: 3+ outlets including both sides of centre.
- **Single-source**: one outlet so far. Never headline it as fact.
- **Blind spot**: >=80% of coverage from one side. Say which side.
- **Opinion**: from an opinion/editorial feed or clearly opinion.

## Neutral summary rules (jobs/summaries-prompt.md)
- Facts first: who, what, where, when, numbers with their source.
- Attribute every claim ("according to", "X said", "claimed"). Disputed figures show
  both, with sources.
- When sides frame it differently, add "How the left covers it / How the right covers
  it": one sentence each, quoting their framing, in proportion to coverage.
- No loaded adjectives, motive-guessing, predictions or advice.
- Output compact JSON `{short, long, framing:{left,right}, sources[], written}`;
  skip stories already summarised. Daily 07:00 Perth, ~25–30 long summaries.

## The daily summary run (07:00 Perth, one batched cloud Claude Code task)
- Input: `news/stories.json` for the last 24 h. Pick ~25–30 stories for long summaries:
  top stories by outlet count with India, Australia, USA first, plus anything about
  holdings/watchlist. Every other story gets a short summary from its feed description.
- **Short summary style** (Sahaj's example, keep this shape): a topic label, then the facts
  in one or two lines, numbers first. E.g. "Inflation & Health Policy: Annual inflation rose
  to 4.9% in the year to October, while Labor struck a deal with the Greens to carve out
  pensioners from private health insurance rebate changes for over-65s."
- **Long summary:** 4–6 sentences: what happened, key numbers with source, who said what,
  then the left and right framing (one sentence each). Never a single side's view.
- Finance/economy terms explained in brackets the first time ("CPI (consumer price index)").
- Token budget: one run, JSON only, no prose outside JSON, no repeating the article text;
  skip any story id already in `news/summaries/`. Keep `jobs/summaries-prompt.md` ≤40 lines.

## Tests
Fixtures: three headlines on one story from different sides group together; two
different stories with similar words stay apart; badge rules; an unrated outlet never
lands on the bar.
