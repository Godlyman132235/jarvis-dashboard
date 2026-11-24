---
name: unbiased-news
description: Build and write the news side of the Jarvis dashboard so it stays balanced and sourced: feeds, story grouping, bias bar, badges, blind spots, and the daily neutral summaries prompt. Use for anything in news/, jobs/ news fetchers, jobs/summaries-prompt.md, or news UI.
---

# Unbiased news

Goal: Sahaj sees each story from several sides, knows who said what, and can tell
fact from claim. Ground News-style, Apple News look.

## Outlets and ratings
- Outlet list lives in `news/outlets.json` (copied once from the spec). Each outlet has
  `bias` −2..2 and the `rater` that gave it (AllSides, Ad Fontes, Media Bias/Fact
  Check). Indian outlets are hand-rated: show "Not rated" if no rater exists.
- Never invent a rating. Every bias label in the UI names its rater.

## Grouping stories
- Group articles by title similarity (normalise case, strip outlet names and
  punctuation, compare word overlap) within a 36-hour window, plus shared named
  entities if available. Prefer under-grouping to merging different stories.
- `biasSpread` = which of the 5 steps have at least one article.

## Badges (exact meanings)
- **Confirmed**: 3+ outlets from at least 2 different bias steps.
- **Single-source**: only one outlet so far. Show it, never headline it as fact.
- **Blind spot**: covered mostly (>=80% of articles) by one side. Say which side.
- **Opinion**: from an opinion/editorial feed or the headline is clearly opinion.

## Story page
Five-step bias bar (left to right), outlet count per step, each outlet's own
headline linking to the original, rater names, published times in Perth time.

## Neutral summary rules (for jobs/summaries-prompt.md)
- Facts first: who, what, where, when, with numbers and their source.
- Attribute every claim: "according to", "X said", "claimed". Keep these words when
  sources use them. Disputed figures show both, with sources.
- No loaded adjectives, no motive-guessing, no predictions, no advice.
- Where sides disagree, one sentence per side, in proportion to coverage, not
  false balance.
- Mention a ticker only if the story names the company.
- Output compact JSON `{short, long, sources[], written}`; skip stories already
  summarised. Once a day, 07:00 Perth, ~25–30 long summaries max (Pro usage).

## Tests
Fixtures: three headlines about one story from different sides group together; two
different stories with similar words stay apart; badge rules for each case.
