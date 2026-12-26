// Driving forces (J10): what is pushing on a company, for or against, each with a source and a date.
//   outside  a market price that its business hangs on (oil for an oil producer), over the last 6 months
//   news     a theme in recent headlines about it, on the side the story's tone score gives
// Plain code. A force needs a real move or a real headline: none found means none shown.
import type { Industry } from '../lib/watchlist'
import type { Outlet, Story } from '../news/core'
import { shortName } from './headlines'

export interface Force {
  id: string
  kind: 'outside' | 'news'
  side: 'bull' | 'bear'
  label: string
  text: string
  source: string
  asOf: string
  url?: string
}

export interface Outside {
  id: string
  symbol: string
  name: string
  /** which way of moving helps the company */
  good: 'up' | 'down'
  /** % move over 6 months that counts, or points for an interest rate */
  min: number
  points?: boolean
  up: string
  down: string
}
const price = (id: string, symbol: string, name: string, who: string): Outside => ({
  id, symbol, name, good: 'up', min: 10, up: `A higher price usually lifts what ${who} earns.`, down: `A lower price usually cuts what ${who} earns.`,
})
const OIL = price('oil', 'BZ=F', 'Brent crude oil', 'an oil producer')
const GOLD = price('gold', 'GC=F', 'Gold', 'a gold miner')
const COPPER = price('copper', 'HG=F', 'Copper', 'a copper miner')
const RATE = { id: 'rates', symbol: '^TNX', name: 'US 10-year interest rate', min: 0.25, points: true } as const
const RATES_BANK: Outside = { ...RATE, good: 'up', up: 'Higher rates usually widen what a bank makes on loans.', down: 'Rate cuts usually squeeze what a bank makes on loans.' }
const RATES_GROWTH: Outside = { ...RATE, good: 'down', up: 'Higher rates usually make profits that are years away worth less today.', down: 'Falling rates usually make profits that are years away worth more today.' }
const RATES_DEBT: Outside = { ...RATE, good: 'down', up: 'Higher rates usually hurt companies that borrow a lot and are held for their income.', down: 'Falling rates usually help companies that borrow a lot and are held for their income.' }
const AUD: Outside = { id: 'aud', symbol: 'AUDUSD=X', name: 'Australian dollar in US dollars', good: 'down', min: 5, up: 'A stronger Australian dollar shrinks US-dollar income once it is counted in A$.', down: 'A weaker Australian dollar lifts US-dollar income once it is counted in A$.' }

// ASX companies: no free industry data, so the clear cases are named here. (Iron ore: Yahoo's price stopped in 2021.)
const ASX: Record<string, Outside[]> = Object.fromEntries([
  ...['WDS', 'STO', 'BPT', 'KAR'].map((t) => [t, [OIL, AUD]] as const),
  ...['NST', 'EVN', 'RRL', 'PRU', 'NEM', 'RMS'].map((t) => [t, [GOLD, AUD]] as const),
  ...['SFR'].map((t) => [t, [COPPER, AUD]] as const),
  ...['BHP', 'RIO', 'FMG', 'S32', 'CSL', 'RMD', 'COH', 'WTC', 'JHX', 'ALL'].map((t) => [t, [AUD]] as const),
])

/** At most two outside prices this company's business hangs on. `hint` = its industry in the source's words. */
export function outsideFor(symbol: string, industry: Industry | null, sector: string | null, hint: string): Outside[] {
  if (/\.AX$/i.test(symbol)) return ASX[symbol.toUpperCase().slice(0, -3)] ?? []
  if (/\.[A-Z]{1,3}$/i.test(symbol) && !/\.[ABC]$/i.test(symbol)) return []
  if (/petroleum|crude|oil (&|and) gas/i.test(hint)) return [OIL]
  if (/\bgold\b/i.test(hint)) return [GOLD]
  if (/\bcopper\b/i.test(hint)) return [COPPER]
  if (/\bbanks?\b/i.test(hint)) return [RATES_BANK]
  if (/^(utilities|real estate)$/i.test(sector ?? '')) return [RATES_DEBT]
  if (industry === 'ai-tech' || /^technology$/i.test(sector ?? '')) return [RATES_GROWTH]
  return []
}

const DAY = 86400_000
const STALE_DAYS = 10
const signed = (x: number, unit: string) => `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(unit === '%' ? 1 : 2)}${unit}`

/** The force from 6 months of closes; null when it hardly moved, or the prices have stopped (some Yahoo series do). */
export function outsideForce(d: Outside, points: { t: number; c: number }[] | undefined, now: Date): Force | null {
  const [a, b] = [points?.[0], points?.at(-1)]
  if (!a || !b || !(a.c > 0) || now.getTime() - b.t * 1000 > STALE_DAYS * DAY || b.t - a.t < (120 * DAY) / 1000) return null
  const move = Math.round((d.points ? b.c - a.c : (b.c / a.c - 1) * 100) * 100) / 100
  if (Math.abs(move) < d.min) return null
  const up = move > 0
  return {
    id: d.id, kind: 'outside', side: up === (d.good === 'up') ? 'bull' : 'bear', label: d.name,
    text: `${signed(move, d.points ? ' points' : '%')} in 6 months, to ${b.c.toFixed(d.id === 'aud' ? 3 : 2)}${d.points ? '%' : ''}. ${up ? d.up : d.down}`,
    source: 'Yahoo Finance daily closes', asOf: new Date(b.t * 1000).toISOString(),
  }
}

const THEMES: [id: string, label: string, re: RegExp][] = [
  ['cloud', 'Cloud growth', /\bcloud\b/i],
  ['ai', 'Demand for AI', /\bAI\b|artificial intelligence|data cent(er|re)s?\b/],
  ['rules', 'Trade limits and tariffs', /\btariffs?\b|export (ban|curb|control|limit|rule)s?|sanction/i],
  ['law', 'Courts and regulators', /\blawsuit|\bsue[sd]?\b|antitrust|regulator|\bprobe\b|investigat|\bfined?\b|\brecall/i],
  ['rates', 'Interest rates', /rate (cut|hike|rise)s?|interest rates?|\bfed\b|\brba\b/i],
  ['results', 'Results and forecasts', /earnings|results|profit|revenue|forecast|guidance|outlook/i],
  ['orders', 'New orders and deals', /\bcontract|\border(s|ed)?\b|\bdeal\b|partnership/i],
  ['takeover', 'Takeovers', /acqui(re|sition)|takeover|merger|\bbid\b/i],
  ['trial', 'Drug trials and approvals', /\btrial\b|\bfda\b|\btga\b|approv/i],
  ['cost', 'Costs and staff', /lay ?offs?|job cuts|\bstrikes?\b|\bcosts?\b/i],
  ['price', 'Oil, gas and metals', /\boil\b|\bgas\b|\bgold\b|\bcopper\b|iron ore|uranium|lithium/i],
]
const NEWS_DAYS = 21
const PER_SIDE = 3
const TONE = 0.15

/** Themes in headlines that are clearly about this company: one per theme and side, newest first. */
export function newsForces(stories: Story[], o: { symbol: string; name: string | null }, outlets: Map<string, Pick<Outlet, 'name'>>, now: Date): Force[] {
  // any case after a capital ("NVIDIA", "Nvidia"), so a travel visa is not Visa
  const word = o.name ? shortName(o.name) : ''
  const re = word.length > 2 ? new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'giu') : null
  const about = (headline: string) => !!re && [...headline.matchAll(re)].some((m) => /^[\p{Lu}\p{N}]/u.test(m[0]))
  const out: Force[] = []
  for (const s of [...stories].filter((x) => now.getTime() - Date.parse(x.last) <= NEWS_DAYS * DAY).sort((a, b) => b.last.localeCompare(a.last))) {
    for (const a of s.articles) {
      if (typeof a.sentiment !== 'number' || Math.abs(a.sentiment) < TONE || a.opinion) continue
      if (!about(a.headline) && !(s.tickers.length === 1 && s.tickers[0] === o.symbol)) continue
      const side = a.sentiment > 0 ? 'bull' : 'bear'
      const theme = THEMES.find(([, , re]) => re.test(a.headline))
      if (!theme || out.some((f) => f.id === `news-${theme[0]}`) || out.filter((f) => f.side === side).length >= PER_SIDE) continue
      out.push({
        id: `news-${theme[0]}`, kind: 'news', side, label: theme[1], text: `“${a.headline}”`,
        source: `${outlets.get(a.outlet)?.name ?? a.outlet} (tone: ${a.sentimentBy === 'claude' ? 'Claude’s read' : 'Alpha Vantage'})`, asOf: a.time, url: a.url,
      })
      break
    }
  }
  return out
}
