// Is a story really economic news? (Sahaj, 17 Dec 2026: "Sydney Sweeney's $13.5M house gets a makeover"
// had a green dot.) The finance column is wider on purpose: it takes any story naming a stock he follows
// and a business outlet's leftovers. The map's Economic news layer needs the words of the story itself to be
// about the economy, trade, markets, jobs or a company's business. A name or a dollar amount is not enough.
import { SPORT_CELEB, type Story } from './core'

/** What the headline is about, in plain words (shown in the map popup) → the words that show it. */
const ABOUT: [string, RegExp][] = [
  ['prices and interest rates', /\b(inflation|deflation|cpi|cost of living|(?:interest|cash|repo|mortgage) rates?|rate (?:cuts?|hikes?|rises?|decision)|central bank|reserve bank|rba|rbi|federal reserve|the fed|ecb|bank of england|bank of japan|monetary policy)\b/i],
  ['jobs and growth', /\b(gdp|recession|unemployment|jobless|jobs (?:report|data|growth|slowdown|market)|job (?:cuts|losses)|lay-?offs?|payrolls|wages?|salar(?:y|ies) (?:hikes?|growth)|pay rises?|economy|economies|economists?|economic (?:growth|outlook|data|slowdown|recovery|crisis|reforms?|policy|impact|pressure|sanctions)|budget (?:deficit|surplus)|fiscal|stimulus|consumer (?:spending|confidence)|retail sales)\b/i],
  ['trade', /\b(tariffs?|ftas?|free trade|trade (?:deals?|pacts?|agreements?|wars?|talks|deficit|surplus|barriers?|relations|push)|exports?|exporters?|imports?|importers?|customs dut(?:y|ies)|zero[- ]duty|duty-free access|market access)\b/i],
  ['markets and money', /\b(stock ?markets?|share ?markets?|stocks|share prices?|shares (?:rise|rose|fall|fell|jump(?:ed)?|surged?|slid|slide|slump(?:ed)?|drop(?:ped)?|gain(?:ed)?|tumbled?|soar(?:ed)?|plunged?|rall(?:y|ied)|climb(?:ed)?)|wall street|sensex|nifty|asx 200|nasdaq|s&p 500|dow jones|(?:bear|bull) market|ipo|(?:government|treasury|currency|corporate) bonds?|bond (?:yields?|market|sales)|yields|borrowing costs?|bps|rupee|currenc(?:y|ies)|oil prices?|crude (?:oil|prices?|futures)|brent|opec|gold (?:price|prices|sale|sales|reserves|belt)|iron ore|copper price|commodit(?:y|ies)|house prices|housing market|property market|bitcoin|crypto(?:currency)?)\b/i],
  ['company business', /\b(earnings|quarterly (?:results|profits?|loss)|(?:net|annual|record) profits?|profits|revenues?|acquir(?:e|es|ed|ing)|acquisitions?|takeover|merger|buyout|joint control|(?<!at )stake in|(?:deal|contract|project|order) worth|investments?|invests?|investors?|bankruptcy|insolvency|(?:chip|semiconductor) (?:fabs?|plants?)|(?:bags|wins|secures) .{0,40}\b(?:orders?|contracts?)|sales (?:growth|forecast|slump)|supply chains?)\b/i],
]

/** What one headline is about, or null when it is not economic news. */
export function economicTopic(headline: string): string | null {
  if (SPORT_CELEB.test(headline)) return null
  return ABOUT.find(([, re]) => re.test(headline))?.[0] ?? null
}

/** The story's economic subject when at least half of its headlines have one; otherwise null (no green dot). */
export function economicWhy(story: Pick<Story, 'articles'>): string | null {
  const n = new Map<string, number>()
  let hits = 0
  for (const a of story.articles) {
    const t = economicTopic(a.headline)
    if (!t) continue
    hits++
    n.set(t, (n.get(t) ?? 0) + 1)
  }
  if (!hits || hits * 2 < story.articles.length) return null
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0][0]
}
