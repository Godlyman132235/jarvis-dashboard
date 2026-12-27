// Holdings maths and number formatting (skill market-data-integrity).
// Money is summed in integer cents; percentages come from summed cents, never averaged.
// A missing price is never treated as 0: the lot is left out and the total says it is incomplete.

export interface Lot {
  id: string
  ticker: string
  exchange: string
  date: string // YYYY-MM-DD (buy date)
  units: number
  price: number // per unit, in `currency`
  fees: number // total for the lot, in `currency`
  currency: string
  source: 'manual' | 'cmc-email'
  note?: string | null
  updated?: string
}

export interface Quote {
  symbol: string
  name: string | null
  exchange: string | null
  currency: string | null
  price: number
  prevClose: number | null
  change: number | null
  changePct: number | null
  dayHigh: number | null
  dayLow: number | null
  volume: number | null
  high52: number | null
  low52: number | null
  tz: string | null
  /** Yahoo's kind: EQUITY, ETF, MUTUALFUND, CRYPTOCURRENCY, INDEX, … */
  type?: string | null
  asOf: string
  fetched: string
  source: string
  delayed: boolean
  suspect: boolean
  /** set by the app when the last fetch failed and this is the last good value */
  stale?: boolean
  spark?: [number, number][]
  /** US shares and ETFs: newest price outside the main session, measured from `price`. Seen at `fetched`; Yahoo gives no trade time. */
  ext?: { price: number; change: number; changePct: number }
}

/** rate converts 1 unit of `base` into `to`. */
export interface Fx {
  base: string
  to: string
  rate: number
  date: string
  source: string
}

export const INDEXES = [
  { symbol: '^NDX', label: 'Nasdaq 100', short: 'NDX', color: '#5B8CFF' },
  { symbol: '^GSPC', label: 'S&P 500', short: 'SPX', color: '#B38CFF' },
  { symbol: '^AXJO', label: 'ASX 200', short: 'XJO', color: '#2BB673' },
] as const

export const exchangeOf = (ticker: string) => (/\.AX$/i.test(ticker) ? 'ASX' : 'US')
export const currencyOf = (ticker: string) => (/\.AX$/i.test(ticker) ? 'AUD' : 'USD')
export const displayTicker = (t: string) => t.replace(/\.AX$/i, '').replace(/^\^/, '')

// ---------- cents ----------
const cents = (x: number) => Math.round(x * 100)

export function lotCostCents(l: Lot): number {
  return cents(l.units * l.price + l.fees)
}
export function lotValueCents(l: Lot, price: number): number {
  return cents(l.units * price)
}

export interface LotResult {
  lot: Lot
  /** native currency (the lot's currency) */
  cost: number
  value: number | null
  gain: number | null
  pct: number | null
  /** AUD, cost at the buy-date rate and value at today's rate ("incl. currency moves") */
  costAud: number | null
  valueAud: number | null
  gainAud: number | null
  pctAud: number | null
  dayAud: number | null
  /** why a figure is missing, in plain words */
  missing: string | null
}

/**
 * One lot. `fxBuy` / `fxNow` convert the lot currency into AUD (1 for AUD lots).
 * Every input that is absent produces null for what depends on it, with a reason.
 */
export function lotResult(lot: Lot, quote: Quote | undefined, fxBuy: number | null, fxNow: number | null): LotResult {
  const cost = lotCostCents(lot)
  const out: LotResult = { lot, cost, value: null, gain: null, pct: null, costAud: null, valueAud: null, gainAud: null, pctAud: null, dayAud: null, missing: null }
  if (!quote) return { ...out, missing: 'no price yet' }
  if (quote.currency && quote.currency !== lot.currency) return { ...out, missing: `price is in ${quote.currency}, lot is in ${lot.currency}` }
  const value = lotValueCents(lot, quote.price)
  out.value = value
  out.gain = value - cost
  out.pct = cost > 0 ? ((value - cost) / cost) * 100 : null
  if (fxBuy && fxNow) {
    out.costAud = Math.round(cost * fxBuy)
    out.valueAud = Math.round(value * fxNow)
    out.gainAud = out.valueAud - out.costAud
    out.pctAud = out.costAud > 0 ? (out.gainAud / out.costAud) * 100 : null
  } else out.missing = 'no exchange rate'
  if (fxNow && quote.prevClose) out.dayAud = Math.round(cents(lot.units * (quote.price - quote.prevClose)) * fxNow)
  return out
}

export interface Totals {
  costAud: number
  valueAud: number
  gainAud: number
  pctAud: number | null
  dayAud: number
  dayPct: number | null
  /** lots left out of the totals, with the reason */
  excluded: { ticker: string; reason: string }[]
  /** tickers left out of the day change (no previous close yet) */
  dayMissing: string[]
}

/** Sum of cents across lots that have every figure. Never an average of percentages. */
export function totals(rows: LotResult[]): Totals {
  let costAud = 0
  let valueAud = 0
  let dayAud = 0
  let dayBase = 0 // yesterday's value of the lots that have a day change
  const noDay: string[] = []
  const excluded: Totals['excluded'] = []
  for (const r of rows) {
    if (r.costAud === null || r.valueAud === null) {
      excluded.push({ ticker: r.lot.ticker, reason: r.missing ?? 'missing data' })
      continue
    }
    costAud += r.costAud
    valueAud += r.valueAud
    if (r.dayAud === null || r.dayAud === undefined) noDay.push(r.lot.ticker)
    else {
      dayAud += r.dayAud
      dayBase += r.valueAud - r.dayAud
    }
  }
  const gainAud = valueAud - costAud
  return {
    costAud,
    valueAud,
    gainAud,
    pctAud: costAud > 0 ? (gainAud / costAud) * 100 : null,
    dayAud,
    // a lot with no previous close is left out of the day change (it used to count as 0%)
    dayPct: dayBase > 0 ? (dayAud / dayBase) * 100 : null,
    dayMissing: [...new Set(noDay)],
    excluded,
  }
}

/** Lots of the same ticker, summed (cents), for the holdings table. */
export function byTicker(rows: LotResult[]): Map<string, LotResult[]> {
  const m = new Map<string, LotResult[]>()
  for (const r of rows) {
    const k = r.lot.ticker.toUpperCase()
    m.set(k, [...(m.get(k) ?? []), r])
  }
  return m
}

// ---------- series ----------
export interface Pt {
  t: number // unix seconds
  c: number
  v?: number | null
}

/** % change from a base value (the first point, or the previous close for 1D). */
export function rebase(points: Pt[], base?: number | null): { time: number; value: number; price: number }[] {
  const b = base ?? points[0]?.c
  if (!b) return []
  // value = % change (the chart axis); price = the real price at that moment (hover readout)
  return points.map((p) => ({ time: p.t, value: ((p.c - b) / b) * 100, price: p.c }))
}

export interface FxDay {
  date: string
  rate: number
}

/**
 * Time-weighted price return of the holdings in AUD (dividends excluded), chained day by day.
 * `prices[ticker]` are daily closes; each day only lots bought on or before that day count.
 * A ticker with no close on a day carries its last close (market shut that day), never a guess.
 */
export function portfolioSeries(
  lots: Lot[],
  prices: Record<string, Pt[]>,
  fxFor: (currency: string, date: string) => number | null,
  dayOf: (t: number) => string,
): { time: number; value: number; price: number }[] {
  const times = [...new Set(Object.values(prices).flatMap((s) => s.map((p) => p.t)))].sort((a, b) => a - b)
  if (!times.length || !lots.length) return []
  const idx: Record<string, number> = {}
  const last: Record<string, number | undefined> = {}
  const valueAt = (t: number, held: Lot[]) => {
    let v = 0
    for (const l of held) {
      const p = last[l.ticker.toUpperCase()]
      const fx = fxFor(l.currency, dayOf(t))
      if (p === undefined || fx === null) return null
      v += l.units * p * fx
    }
    return v
  }
  const out: { time: number; value: number; price: number }[] = []
  let growth = 1
  let prevHeld: Lot[] = []
  let prevValue: number | null = null // value of prevHeld at the previous point
  for (const t of times) {
    for (const [tk, s] of Object.entries(prices)) {
      let i = idx[tk] ?? 0
      while (i < s.length && s[i].t <= t) last[tk] = s[i++].c
      idx[tk] = i
    }
    // the same lots as last point, at this point's prices: the period's return
    if (prevHeld.length && prevValue) {
      const nowValue = valueAt(t, prevHeld)
      if (nowValue !== null) growth *= nowValue / prevValue
    }
    const held = lots.filter((l) => l.date <= dayOf(t))
    if (held.length) {
      const v = valueAt(t, held)
      if (v !== null) out.push({ time: t, value: (growth - 1) * 100, price: v }) // price = AUD value of the lots held
      prevValue = v
    } else prevValue = null
    prevHeld = held
  }
  return out
}

// ---------- ranges ----------
export const RANGES = [
  { id: '1D', yahoo: '1d', key: '1' },
  { id: '5D', yahoo: '5d', key: '2' },
  { id: '1M', yahoo: '1mo', key: '3' },
  { id: '6M', yahoo: '6mo', key: '4' },
  { id: '1Y', yahoo: '1y', key: '5' },
  { id: '5Y', yahoo: '5y', key: '6' },
  { id: 'Since buy', yahoo: 'max', key: '7' },
] as const
export type RangeId = (typeof RANGES)[number]['id']

/** Yahoo range that covers a first-buy date (as fine-grained as possible). */
export function rangeSince(firstBuy: string, today: string): '1mo' | '6mo' | '1y' | '5y' | 'max' {
  const days = (Date.parse(today) - Date.parse(firstBuy)) / 86400000
  if (days <= 28) return '1mo'
  if (days <= 180) return '6mo'
  if (days <= 360) return '1y'
  if (days <= 1800) return '5y'
  return 'max'
}

// ---------- formatting ----------
const MINUS = '−'
const nf = (dp: number) => new Intl.NumberFormat('en-AU', { minimumFractionDigits: dp, maximumFractionDigits: dp })
const SYMBOLS: Record<string, string> = { AUD: 'A$', USD: 'US$', EUR: '€', GBP: '£', JPY: '¥', CAD: 'C$', NZD: 'NZ$', HKD: 'HK$' }

export const ccySymbol = (c: string | null | undefined) => (c ? SYMBOLS[c] ?? `${c} ` : '')

/** Signed or plain money from cents: "A$1,234.50", "+A$12.00", "−US$3.10". */
export function money(c: number, ccy: string, signed = false): string {
  const v = Math.abs(c) / 100
  const sign = c < 0 ? MINUS : signed && c > 0 ? '+' : ''
  return `${sign}${ccySymbol(ccy)}${nf(2).format(v)}`
}

/** Price, more decimals for small prices. */
export function price(p: number, ccy?: string | null): string {
  const dp = p >= 1000 ? 2 : p >= 1 ? 2 : 4
  return `${ccy ? ccySymbol(ccy) : ''}${nf(dp).format(p)}`
}

export function pct(x: number | null | undefined, dp = 2): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  const s = nf(dp).format(Math.abs(x))
  return `${x < 0 ? MINUS : x > 0 ? '+' : ''}${s}%`
}

export const arrow = (x: number | null | undefined) => (x === null || x === undefined || x === 0 ? '■' : x > 0 ? '▲' : '▼')
export const tone = (x: number | null | undefined) => (x === null || x === undefined || x === 0 ? 'text-mute' : x > 0 ? 'text-up' : 'text-down')

/** 1.2B / 345.6M / 12.3K, for tight cells (full value goes in the tooltip). */
export function compact(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  const a = Math.abs(x)
  const sign = x < 0 ? MINUS : ''
  if (a >= 1e12) return `${sign}${nf(2).format(a / 1e12)}T`
  if (a >= 1e9) return `${sign}${nf(2).format(a / 1e9)}B`
  if (a >= 1e6) return `${sign}${nf(1).format(a / 1e6)}M`
  if (a >= 1e3) return `${sign}${nf(1).format(a / 1e3)}K`
  return `${sign}${nf(a < 10 ? 2 : 0).format(a)}`
}

export const full = (x: number) => new Intl.NumberFormat('en-AU').format(x)
export const num = (x: number, dp = 2) => (x < 0 ? MINUS : '') + nf(dp).format(Math.abs(x))

/** "2:32pm AWST" or "25 Nov, 9:00pm AWST" when not today. */
export function asOfLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  const day = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', day: 'numeric', month: 'short' })
  const time = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', hour: 'numeric', minute: '2-digit', hour12: true })
    .format(d)
    .replace(/\s/g, '')
    .toLowerCase()
  const sameDay = day.format(d) === day.format(now)
  return `${sameDay ? '' : `${day.format(d)}, `}${time} AWST`
}

/** A lot's Yahoo symbol: ASX tickers end in .AX (a lot may store "VAS" with exchange "ASX"). */
export function symbolOfLot(l: { ticker: string; exchange?: string | null }): string {
  const t = l.ticker.trim().toUpperCase()
  return l.exchange?.toUpperCase() === 'ASX' && !t.endsWith('.AX') ? `${t}.AX` : t
}
