// The figures pinned widgets draw: one ticker and one metric in, one number (or the reason there is none) out.
// Pure sums over data the app already fetches; nothing is guessed. A figure that can't be fetched right now
// shows the last good one, marked stale (lastGood.ts); one that doesn't exist says [NO DATA: reason].
import { asOfLabel, compact, money, pct, price as fmtPrice, type LotResult, type Quote, type Totals } from '../../lib/market'
import { stats, type Company, type Facts } from '../fundamentals'
import { METRICS, PORTFOLIO, type Metric } from './core'

export interface Fig {
  value: number | null
  ccy?: string | null
  /** time of the oldest price (or filing answer) in it */
  asOf: string | null
  source: string | null
  /** a few words more: "12 months to 2026-09-30" */
  detail?: string
  stale: boolean
  /** why there is no value */
  why: string | null
  /** true = it exists but could not be fetched (yet), so the last good value may stand in */
  failed: boolean
  /** a total that leaves out a holding with no price or exchange rate right now */
  partial?: boolean
}
export interface Answer<T> {
  data: T | null
  error: string | null
  stale: boolean
}
export interface ChartData {
  quote: Quote
  points: { t: number; c: number }[]
}
export interface Inputs {
  quote: { quote: Quote | null; error: string | null }
  chart?: Answer<ChartData>
  company?: Answer<Company>
  /** his holdings, for weight, gain and value */
  held?: { rows: LotResult[]; totals: Totals; fresh: { oldest: string | null; stale: boolean; source: string | null } }
}

export const isUS = (s: string) => !/\.[A-Z]{1,3}$/.test(s) && !s.startsWith('^') && !s.includes('=')
/** Which chart a "how far has it moved" figure is worked out from, and how many days that must cover. */
export const MOVE_RANGE: Partial<Record<Metric, { yahoo: string; days: number }>> = {
  move1m: { yahoo: '1mo', days: 30 },
  move6m: { yahoo: '6mo', days: 182 },
  move1y: { yahoo: '1y', days: 365 },
  move5y: { yahoo: '5y', days: 1826 },
}
export const needsCompany = (m: Metric, symbol: string) => 'us' in METRICS[m] && isUS(symbol)

const none = (why: string, failed = false): Fig => ({ value: null, asOf: null, source: null, stale: false, why, failed })
const LOADING = 'loading'

// one company's filings are a lot of rows: work them out once per answer and price
const worked = new WeakMap<Facts, { price: number | null; out: ReturnType<typeof stats> }>()
function statsOf(facts: Facts, price: number | null) {
  const had = worked.get(facts)
  if (had && had.price === price) return had.out
  const out = stats(facts, price)
  worked.set(facts, { price, out })
  return out
}

export function figure(metric: Metric, symbol: string, i: Inputs): Fig {
  if (symbol === PORTFOLIO || metric === 'weight' || metric === 'gain' || metric === 'value') return heldFigure(metric, symbol, i)
  const q = i.quote.quote
  const fromQuote = (value: number | null | undefined, missing: string): Fig => {
    if (!q) return none(i.quote.error ?? LOADING, true)
    return value === null || value === undefined || !Number.isFinite(value) ? none(missing) : { value, ccy: q.currency, asOf: q.asOf, source: q.source, stale: !!q.stale, why: null, failed: false }
  }
  switch (metric) {
    case 'price': return fromQuote(q?.price, 'no price')
    case 'day': return fromQuote(q?.changePct, 'no previous close')
    case 'high52': return fromQuote(q?.high52, 'no 52-week high')
    case 'low52': return fromQuote(q?.low52, 'no 52-week low')
    case 'volume': return fromQuote(q?.volume, 'no volume')
    case 'fromHigh': return fromQuote(q?.high52 ? (q.price / q.high52 - 1) * 100 : null, 'no 52-week high')
  }
  const range = MOVE_RANGE[metric]
  if (range) {
    const c = i.chart?.data
    if (!c) return none(i.chart?.error ?? LOADING, true)
    const [first, last] = [c.points[0], c.points.at(-1)]
    // a share listed two years ago has no five-year move: saying "since listing" as "5 years" would be wrong
    if (!first || !last || !(first.c > 0) || last.t - first.t < range.days * 0.85 * 86400) return none(`less than ${METRICS[metric].label} of prices`)
    return { value: (last.c / first.c - 1) * 100, asOf: c.quote.asOf, source: c.quote.source, stale: !!i.chart!.stale, why: null, failed: false }
  }
  // the rest come from SEC filings
  if (!isUS(symbol)) return none(symbol.endsWith('.AX') ? 'not available free for ASX' : 'not an SEC filer')
  const co = i.company?.data
  if (!co) return none(i.company?.error ?? LOADING, true)
  const usdPrice = q?.currency === 'USD' ? q.price : null
  const s = statsOf(co.facts, usdPrice)
  const sec = (x: { val: number; end: string } | null, missing: string): Fig =>
    x ? { value: x.val, asOf: co.asOf, source: 'SEC EDGAR', detail: `to ${x.end}`, stale: !!i.company!.stale, why: null, failed: false } : none(missing)
  switch (metric) {
    case 'netMargin': return sec(s.netMargin, 'not in its filings')
    case 'debtToEquity': return sec(s.debtToEquity, 'not in its filings')
    case 'currentRatio': return sec(s.current, 'not reported (common for banks)')
  }
  if (!q) return none(i.quote.error ?? LOADING, true)
  if (usdPrice === null) return none('its price is not in US$')
  const mixed = (value: number | null, detail: string, missing: string): Fig =>
    value === null ? none(missing) : { value, ccy: 'USD', asOf: q.asOf < co.asOf ? q.asOf : co.asOf, source: `${q.source} ÷ SEC EDGAR`, detail, stale: !!q.stale || !!i.company!.stale, why: null, failed: false }
  if (metric === 'marketCap') return { ...mixed(s.marketCap?.val ?? null, `shares on ${s.marketCap?.sharesAsOf}`, 'no recent share count'), ...(s.marketCap ? { source: `${q.source} × SEC EDGAR` } : {}) }
  if (metric === 'pe') return mixed(s.pe, `12 months to ${s.ttmEps?.end}`, s.peNote ?? 'no EPS in its filings')
  return mixed(s.ps, `12 months to ${s.ttmRevenue?.end}`, 'no sales or share count in its filings')
}

function heldFigure(metric: Metric, symbol: string, i: Inputs): Fig {
  const h = i.held
  if (!h?.rows.length) return none('no holdings yet')
  const t = h.totals
  const ok = (value: number | null, missing: string, left: string[] = []): Fig =>
    value === null ? none(missing, true) : { value, asOf: h.fresh.oldest, source: h.fresh.source, stale: h.fresh.stale, why: null, failed: false, ...(left.length ? { detail: `leaves out ${left.join(', ')}`, partial: true } : {}) }
  const out = [...new Set(t.excluded.map((e) => e.ticker))]
  if (symbol === PORTFOLIO) {
    if (out.length && out.length === new Set(h.rows.map((r) => r.lot.ticker)).size) return none(t.excluded[0].reason, true)
    if (metric === 'day') return ok(t.dayPct, 'no previous close', [...new Set([...out, ...t.dayMissing])])
    if (metric === 'gain') return ok(t.pctAud, 'no cost to compare with', out)
    return ok(t.valueAud, 'no prices', out)
  }
  const mine = h.rows.filter((r) => r.lot.ticker.toUpperCase() === symbol)
  if (!mine.length) return none('you hold none')
  const sum = (k: 'valueAud' | 'gainAud' | 'costAud') => (mine.every((r) => r[k] !== null) ? mine.reduce((s, r) => s + (r[k] as number), 0) : null)
  const missing = mine.find((r) => r.missing)?.missing ?? 'no price yet'
  const value = sum('valueAud')
  if (metric === 'value') return ok(value, missing)
  if (metric === 'gain') {
    const [gain, cost] = [sum('gainAud'), sum('costAud')]
    return ok(gain !== null && cost ? (gain / cost) * 100 : null, missing)
  }
  // a share of an incomplete total would be too big, so there is none
  return ok(value !== null && !out.length && t.valueAud > 0 ? (value / t.valueAud) * 100 : null, out.length ? `no price for ${out.join(', ')}` : missing)
}

/** The number as written on screen. Moves carry a sign; the caller adds the arrow and colour. */
export function write(metric: Metric, f: Fig): string {
  const v = f.value
  if (v === null) return '—'
  switch (METRICS[metric].unit) {
    case 'price': return fmtPrice(v, f.ccy)
    case 'move': return pct(v)
    case 'count': return compact(v)
    case 'usd': return `US$${compact(v)}`
    case 'ratio': return `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(Math.abs(v) < 10 ? 2 : 1)}×`
    case 'percent': return pct(v, 1).replace('+', '')
    case 'aud': return money(v, 'AUD')
  }
}

/** "Yahoo Finance · 5:00am": where the figures come from, and the oldest time among them. */
export function provenance(figs: Fig[]): { text: string; oldest: string | null; stale: boolean } {
  const got = figs.filter((f) => f.value !== null)
  const sources = [...new Set(got.flatMap((f) => (f.source ?? '').split(/ [÷×] /)).filter(Boolean))]
  const oldest = got.reduce<string | null>((m, f) => (f.asOf && (!m || f.asOf < m) ? f.asOf : m), null)
  return { text: [sources.join(' + '), oldest && `${got.length > 1 ? 'oldest ' : ''}${asOfLabel(oldest)}`].filter(Boolean).join(' · '), oldest, stale: got.some((f) => f.stale) }
}

/** One line for each reason a figure is missing: "P/E for BHP.AX, CBA.AX: not available free for ASX". */
export function gaps(rows: { symbol: string; metric: Metric; fig: Fig }[]): string[] {
  const by = new Map<string, { metrics: Set<string>; symbols: Set<string>; why: string }>()
  for (const { symbol, metric, fig } of rows) {
    if (fig.value !== null || fig.why === LOADING) continue
    const key = `${symbol}|${fig.why}`
    const g = by.get(key) ?? { metrics: new Set(), symbols: new Set(), why: fig.why ?? 'no answer' }
    g.metrics.add(METRICS[metric].label)
    g.symbols.add(symbol)
    by.set(key, g)
  }
  // companies missing the same figures for the same reason share a line
  const lines = new Map<string, string[]>()
  for (const g of by.values()) {
    const key = `${[...g.metrics].join(', ')}|${g.why}`
    lines.set(key, [...(lines.get(key) ?? []), ...g.symbols])
  }
  return [...lines].map(([key, symbols]) => {
    const [metrics, why] = key.split('|')
    return `${metrics} for ${symbols.join(', ')}: ${why}`
  })
}
