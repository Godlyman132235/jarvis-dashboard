// Which Jarvis news stories belong on a company's page, and the average news tone for it.
// Listed names: stories the news job tagged with the ticker. Private names (no ticker): stories
// whose headlines name the company as a word starting with a capital ("Anduril", not "anduril-like").
import type { Story } from '../news/core'

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Company name without "Inc", "Ltd", "Corporation" and the like, for matching headlines. */
export function shortName(name: string): string {
  // legal endings ("Inc", "Ltd") repeat until none is left, then one descriptive word ("Industries").
  // " AI" is kept: "Scale AI" → "Scale" would match any headline starting with "Scale".
  const LEGAL = /[,.]?\s+(inc|incorporated|corp|corporation|co|company|ltd|limited|plc|holdings|group)\.?$/i
  let n = name.replace(/\s*\(.*?\)\s*/g, ' ').trim()
  while (LEGAL.test(n)) n = n.replace(LEGAL, '').trim()
  return n.replace(/[,.]?\s+(industries|technologies|technology|systems|labs)\.?$/i, '').trim()
}

export function storiesFor(stories: Story[], o: { ticker?: string | null; name?: string | null }, limit = 8): Story[] {
  const t = o.ticker?.toUpperCase() ?? null
  const n = o.name ? shortName(o.name) : ''
  const re = n.length >= 3 ? new RegExp(`(^|[^\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}-])`, 'u') : null
  return stories
    .filter((s) => (t && s.tickers.includes(t)) || (!t && re && s.articles.some((a) => re.test(a.headline)) && /^\p{Lu}/u.test(n)))
    .sort((a, b) => b.last.localeCompare(a.last))
    .slice(0, limit)
}

/**
 * Average Alpha Vantage tone (-1 bearish … +1 bullish) of the stories from the last `days`,
 * one value per story (its articles averaged) so one story with many articles can't dominate.
 */
export function newsTone(stories: Story[], now: Date, days = 14): { value: number; stories: number; asOf: string } | null {
  const from = now.getTime() - days * 86400000
  const per: { v: number; last: string }[] = []
  for (const s of stories) {
    const at = Date.parse(s.last)
    if (!Number.isFinite(at) || at < from) continue
    const sc = s.articles.filter((a) => a.sentimentBy === 'alphavantage' && typeof a.sentiment === 'number' && Number.isFinite(a.sentiment)).map((a) => a.sentiment as number)
    if (sc.length) per.push({ v: sc.reduce((x, y) => x + y, 0) / sc.length, last: s.last })
  }
  if (!per.length) return null
  return { value: Math.round((per.reduce((x, y) => x + y.v, 0) / per.length) * 1000) / 1000, stories: per.length, asOf: per.map((p) => p.last).sort().at(-1)! }
}
