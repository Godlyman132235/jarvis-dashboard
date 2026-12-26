// Bull case vs bear case, built by plain code from numbers already on the stock page.
// Research, not advice: each point is one measured fact with its number, source and date.
// The checks are mirrored, so the same check can land on either side (revenue up = bull,
// revenue down = bear). A fact near the middle goes on neither side. Nothing is guessed: a
// check whose number is missing is skipped and listed under "not checked".
import type { Industry } from '../lib/watchlist'

export interface Fact {
  value: number
  source: string
  /** date of the figure (YYYY-MM-DD) or ISO time it was fetched */
  asOf: string
}

export interface BullBearInput {
  currency: string | null
  price: Fact | null
  /** revenue change vs the same quarter a year ago, % */
  revenueGrowth: Fact | null
  /** what growth is measured against; left out = "the same quarter a year ago" */
  growthOver?: string
  /** earnings (EPS or profit) change vs the same quarter a year ago, % */
  earningsGrowth: Fact | null
  /** trailing P/E now and its 5-year median */
  pe: Fact | null
  peMedian5y: Fact | null
  /** analysts' average target price */
  target: Fact | null
  high52: Fact | null
  low52: Fact | null
  /** 1-year move of the stock and of its sector benchmark, % */
  move1y: Fact | null
  sectorMove1y: (Fact & { label: string }) | null
  netMargin: Fact | null
  debtToEquity: Fact | null
  currentRatio: Fact | null
  /** dividends paid in the last 12 months vs the 12 before, % change */
  dividendChange: Fact | null
  dividendYield: Fact | null
  beta: Fact | null
  /** average Alpha Vantage sentiment (-1..1) over recent stories, and how many were scored */
  newsSentiment: (Fact & { stories: number }) | null
  /** open-market insider buys and sales, US$ value, last 15 Form 4 filings */
  insiderBuys: Fact | null
  insiderSells: Fact | null
  /** banks: debt and liquidity ratios mean something else, so those checks are skipped */
  bank?: boolean
}

export interface Point {
  id: string
  side: 'bull' | 'bear'
  text: string
  source: string
  asOf: string
}

/** Percent change rounded to 0.01 so a value exactly on a threshold isn't missed by float drift. */
const chg = (a: number, b: number) => Math.round((a / b - 1) * 10000) / 100
const p1 = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}%`
const n1 = (x: number) => x.toFixed(1)
const later = (...f: (Fact | null)[]) => f.filter(Boolean).map((x) => x!.asOf).sort().at(-1) ?? ''
const both = (...f: (Fact | null)[]) => [...new Set(f.filter(Boolean).map((x) => x!.source))].join(' + ')

export function bullBear(i: BullBearInput): { bull: Point[]; bear: Point[]; skipped: string[] } {
  const pts: Point[] = []
  const skipped: string[] = []
  const add = (id: string, side: Point['side'] | null, text: string, ...f: (Fact | null)[]) => {
    if (side) pts.push({ id, side, text, source: both(...f), asOf: later(...f) })
  }
  const need = (label: string, ...f: (Fact | null)[]) => {
    if (f.every(Boolean)) return true
    skipped.push(label)
    return false
  }

  // growth
  const over = i.growthOver ?? 'the same quarter a year ago'
  if (need('revenue growth', i.revenueGrowth)) {
    const g = i.revenueGrowth!.value
    add('revenue', g >= 5 ? 'bull' : g <= -5 ? 'bear' : null, `Revenue ${p1(g)} on ${over}`, i.revenueGrowth)
  }
  if (need('earnings growth', i.earningsGrowth)) {
    const g = i.earningsGrowth!.value
    add('earnings', g >= 5 ? 'bull' : g <= -5 ? 'bear' : null, `Earnings ${p1(g)} on ${over}`, i.earningsGrowth)
  }
  // valuation against its own history
  if (need('P/E vs its 5-year median', i.pe, i.peMedian5y) && i.pe!.value > 0 && i.peMedian5y!.value > 0) {
    const r = chg(i.pe!.value, i.peMedian5y!.value)
    add('pe', r <= -15 ? 'bull' : r >= 15 ? 'bear' : null,
      `P/E (price ÷ yearly profit per share) ${n1(i.pe!.value)}×, ${r < 0 ? 'below' : 'above'} its 5-year median of ${n1(i.peMedian5y!.value)}× (${p1(r)})`, i.pe, i.peMedian5y)
  }
  // analysts' target
  if (need("analysts' target price", i.target, i.price)) {
    const r = chg(i.target!.value, i.price!.value)
    add('target', r >= 10 ? 'bull' : r <= -10 ? 'bear' : null,
      `Analysts' average target ${i.target!.value.toFixed(2)} is ${p1(r)} from today's price (a forecast, not a fact)`, i.target, i.price)
  }
  // where in the 52-week range
  if (need('52-week range', i.price, i.high52, i.low52)) {
    const { value: px } = i.price!, hi = i.high52!.value, lo = i.low52!.value
    if (hi > lo) {
      const pos = (px - lo) / (hi - lo)
      add('range', pos >= 0.9 ? 'bull' : pos <= 0.1 ? 'bear' : null,
        pos >= 0.9 ? `Trading near its 52-week high (${Math.round(pos * 100)}% of the way from low to high): the trend is up`
          : `Trading near its 52-week low (${Math.round(pos * 100)}% of the way from low to high): the trend is down`, i.price, i.high52, i.low52)
    }
  }
  // against its sector
  if (need('1-year move vs sector', i.move1y, i.sectorMove1y)) {
    const d = Math.round((i.move1y!.value - i.sectorMove1y!.value) * 100) / 100
    add('sector', d >= 5 ? 'bull' : d <= -5 ? 'bear' : null,
      `1-year move ${p1(i.move1y!.value)} vs ${i.sectorMove1y!.label} ${p1(i.sectorMove1y!.value)} (${d > 0 ? 'ahead' : 'behind'} by ${Math.abs(d).toFixed(1)} points)`, i.move1y, i.sectorMove1y)
  }
  // profitability and balance sheet
  if (need('net margin', i.netMargin)) {
    const m = i.netMargin!.value
    add('margin', m >= 15 ? 'bull' : m < 0 ? 'bear' : null,
      m < 0 ? `Loss-making: net margin ${Math.abs(m) < 0.1 ? `−${Math.abs(m).toFixed(2)}%` : p1(m)} (it spends more than it earns)` : `Keeps ${m.toFixed(1)}% of revenue as profit (net margin)`, i.netMargin)
  }
  if (!i.bank) {
    if (need('debt / equity', i.debtToEquity)) {
      const d = i.debtToEquity!.value
      add('debt', d <= 0.5 ? 'bull' : d >= 2 ? 'bear' : null, `Debt / equity ${d.toFixed(2)}× (${d <= 0.5 ? 'low' : 'high'} borrowing for its size)`, i.debtToEquity)
    }
    if (need('current ratio', i.currentRatio)) {
      const c = i.currentRatio!.value
      add('liquidity', c >= 1.5 ? 'bull' : c < 1 ? 'bear' : null,
        `Current ratio ${c.toFixed(2)}×: short-term assets ${c >= 1 ? 'cover' : "don't cover"} short-term bills`, i.currentRatio)
    }
  }
  // dividends
  if (need('dividend trend', i.dividendChange)) {
    const g = i.dividendChange!.value
    add('dividend', g >= 10 ? 'bull' : g <= -10 ? 'bear' : null, `Dividends paid in the last 12 months ${p1(g)} on the 12 before`, i.dividendChange)
  }
  // risk
  if (need('beta', i.beta)) {
    const b = i.beta!.value
    add('beta', b <= 0.8 ? 'bull' : b >= 1.5 ? 'bear' : null,
      `Beta ${b.toFixed(2)}: it has moved about ${b.toFixed(1)}× as much as the market (${b <= 0.8 ? 'steadier' : 'bigger swings both ways'})`, i.beta)
  }
  // news tone
  if (need('news tone', i.newsSentiment)) {
    const s = i.newsSentiment!.value
    if (i.newsSentiment!.stories >= 2)
      add('news', s >= 0.15 ? 'bull' : s <= -0.15 ? 'bear' : null,
        `Recent news tone ${s >= 0 ? 'leans bullish' : 'leans bearish'} (${s.toFixed(2)} on a −1 to +1 scale, ${i.newsSentiment!.stories} scored stories)`, i.newsSentiment)
  }
  // insiders (open market only; awards and tax sales are not choices)
  if (need('insider trades', i.insiderBuys, i.insiderSells)) {
    const b = i.insiderBuys!.value, s = i.insiderSells!.value
    if (b > 0 && b > s) add('insiders', 'bull', `Insiders bought more than they sold on the open market (US$${short(b)} bought vs US$${short(s)} sold)`, i.insiderBuys, i.insiderSells)
    else if (s > 0 && s >= 5 * Math.max(b, 1) && s >= 1e6) add('insiders', 'bear', `Insiders sold US$${short(s)} on the open market vs US$${short(b)} bought (sales are often for personal reasons)`, i.insiderBuys, i.insiderSells)
  }
  return { bull: pts.filter((p) => p.side === 'bull'), bear: pts.filter((p) => p.side === 'bear'), skipped }
}

function short(x: number): string {
  const a = Math.abs(x)
  return a >= 999.5e6 ? `${(a / 1e9).toFixed(1)}B` : a >= 999.5e3 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(0)}K` : a.toFixed(0)
}

/** The median of a list (null when empty). */
export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

// ---------- sector benchmark ----------
export interface Benchmark {
  symbol: string
  label: string
  why: string
}
const US_BY_INDUSTRY: Partial<Record<Industry, Benchmark>> = {
  defence: { symbol: 'ITA', label: 'US aerospace & defence (ITA fund)', why: 'watchlist industry: defence' },
  energy: { symbol: 'XLE', label: 'US energy (XLE fund)', why: 'watchlist industry: energy' },
  'banking-fintech': { symbol: 'XLF', label: 'US financials (XLF fund)', why: 'watchlist industry: banking & fintech' },
  'ai-tech': { symbol: 'XLK', label: 'US technology (XLK fund)', why: 'watchlist industry: AI & tech' },
  healthcare: { symbol: 'XLV', label: 'US health care (XLV fund)', why: 'watchlist industry: healthcare' },
  entertainment: { symbol: 'XLC', label: 'US communication services (XLC fund)', why: 'watchlist industry: entertainment' },
}
const ASX_BY_INDUSTRY: Partial<Record<Industry, Benchmark>> = {
  defence: { symbol: '^AXNJ', label: 'ASX 200 Industrials', why: 'watchlist industry: defence (no ASX defence index; industrials is the closest)' },
  energy: { symbol: '^AXEJ', label: 'ASX 200 Energy', why: 'watchlist industry: energy' },
  'banking-fintech': { symbol: '^AXFJ', label: 'ASX 200 Financials', why: 'watchlist industry: banking & fintech' },
  'ai-tech': { symbol: '^AXIJ', label: 'ASX 200 Info Tech', why: 'watchlist industry: AI & tech' },
  healthcare: { symbol: '^AXHJ', label: 'ASX 200 Health Care', why: 'watchlist industry: healthcare' },
  entertainment: { symbol: '^AXTJ', label: 'ASX 200 Communication', why: 'watchlist industry: entertainment' },
}
// Alpha Vantage sector names (title case) → US sector funds
const US_BY_SECTOR: Record<string, [string, string]> = {
  Technology: ['XLK', 'US technology (XLK fund)'],
  'Financial Services': ['XLF', 'US financials (XLF fund)'],
  Finance: ['XLF', 'US financials (XLF fund)'],
  Energy: ['XLE', 'US energy (XLE fund)'],
  Healthcare: ['XLV', 'US health care (XLV fund)'],
  'Life Sciences': ['XLV', 'US health care (XLV fund)'],
  Industrials: ['XLI', 'US industrials (XLI fund)'],
  Manufacturing: ['XLI', 'US industrials (XLI fund)'],
  'Communication Services': ['XLC', 'US communication services (XLC fund)'],
  'Consumer Cyclical': ['XLY', 'US consumer discretionary (XLY fund)'],
  'Consumer Defensive': ['XLP', 'US consumer staples (XLP fund)'],
  Utilities: ['XLU', 'US utilities (XLU fund)'],
  'Real Estate': ['XLRE', 'US real estate (XLRE fund)'],
  'Basic Materials': ['XLB', 'US materials (XLB fund)'],
}

/** Which index or sector fund to compare a stock with, and why. Falls back to the whole market. */
export function benchmarkFor(symbol: string, industry: Industry | null, sector: string | null): Benchmark {
  const asx = /\.AX$/i.test(symbol)
  const byInd = industry ? (asx ? ASX_BY_INDUSTRY : US_BY_INDUSTRY)[industry] : undefined
  if (byInd) return byInd
  if (!asx && sector && US_BY_SECTOR[sector]) {
    const [s, l] = US_BY_SECTOR[sector]
    return { symbol: s, label: l, why: `Alpha Vantage sector: ${sector}` }
  }
  return asx
    ? { symbol: '^AXJO', label: 'ASX 200', why: 'sector not known (not on the watchlist, and no free ASX sector data), so the whole ASX 200' }
    : { symbol: 'SPY', label: 'S&P 500 (SPY fund)', why: 'sector not known, so the whole US market' }
}
