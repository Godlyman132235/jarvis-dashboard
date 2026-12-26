// Risk figures (the "risk" widgets) as plain functions over daily closes: no storage, network or React.
//
//   volatility  how much it swings: the spread of its daily moves over the past year, as a yearly figure
//   drawdown    worst fall from a high to a later low in the past 5 years
//   var         a bad day: 1 day in 20 in the past year was worse than this (historical value at risk, 95%)
//   stress      worst fall inside three past crashes, with today's holdings
//   together    which holdings move together: correlation of weekly moves over the past 3 years
//
// A portfolio is what he holds today, taken as held all along (today's units × each day's price, in A$). Nothing is
// filled in: a holding without enough prices is left out and named, or in a crash test an index stands in, stated.
import type { FxDay } from '../lib/market'
import { cleanDays, closesAYear, convertDays, logMoves, mainCurrency, mean, percentileSorted, stdev, type Day, type HistoryAnswer } from './maths'

/** The crashes replayed: from the S&P 500's high to its low (the ASX 200 fell inside the same dates). */
export const CRISES = [
  { id: '2008', label: '2008 financial crisis', from: '2007-10-09', to: '2009-03-09' },
  { id: '2020', label: '2020 Covid crash', from: '2020-02-19', to: '2020-03-23' },
  { id: '2022', label: '2022 rate rises', from: '2022-01-03', to: '2022-10-12' },
] as const
export type Crisis = (typeof CRISES)[number]
export type CrisisId = Crisis['id']

export interface StandIn {
  symbol: string
  name: string
}
const SP500: StandIn = { symbol: '^GSPC', name: 'S&P 500' }
const ASX200: StandIn = { symbol: '^AXJO', name: 'ASX 200' }
/** Which index stands in for a share that wasn't listed yet. None for crypto, currencies, other markets. */
export function standInFor(symbol: string): StandIn | null {
  if (symbol.endsWith('.AX')) return ASX200
  return /[.^=]/.test(symbol) || /-(USD|AUD|EUR|GBP|USDT)$/.test(symbol) ? null : SP500
}

/** Fewest daily moves (about 3 months) before a figure says anything. */
export const MIN_MOVES = 60
/** Fewest weeks two holdings must share before they are compared. */
export const MIN_WEEKS = 26
export const addDays = (date: string, n: number): string => new Date(Date.parse(date) + n * 86_400_000).toISOString().slice(0, 10)

/** One ticker's daily closes, ready to use, or why they can't be. */
export interface Series {
  days: Day[]
  why: string | null
}
/** `rates` = into A$; null = keep its own currency (in main units, so pence become pounds). */
export function prepare(h: HistoryAnswer, rates: FxDay[] | null): Series {
  const { days, why } = cleanDays(h.days, h.splits)
  if (why) return { days: [], why }
  // nothing between these dates (not listed yet) is not a fault
  if (!days.length) return { days, why: null }
  if (!h.currency) return { days: [], why: 'Yahoo does not say which currency these prices are in' }
  const { per } = mainCurrency(h.currency)
  if (!rates) return { days: days.map((d) => ({ date: d.date, price: d.price / per })), why: null }
  const out = convertDays(days, rates, per)
  return out.length ? { days: out, why: null } : { days: [], why: 'no exchange rate into A$' }
}

export interface Holding {
  symbol: string
  units: number
  series: Series
}
export interface Left {
  symbol: string
  why: string
}

// ---------- sums on one series of values ----------

/** Yearly swings from daily moves, as a fraction; null with under two moves. */
export function volatility(values: Day[], symbol = ''): number | null {
  const s = stdev(logMoves(values))
  return s === null ? null : s * Math.sqrt(closesAYear(symbol, values))
}
/** The biggest drop from a high to a later low: 0 or below, with both dates. */
export function worstFall(values: Day[]): { fall: number; peak: string; low: string } {
  let high = values[0]
  const out = { fall: 0, peak: values[0].date, low: values[0].date }
  for (const d of values) {
    if (d.price > high.price) high = d
    const fall = d.price / high.price - 1
    if (fall < out.fall) Object.assign(out, { fall, peak: high.date, low: d.date })
  }
  return out
}
/** The move 1 day in 20 was worse than: the 5th percentile of daily moves. */
export function badDay(values: Day[]): number {
  const moves = values.slice(1).map((d, i) => d.price / values[i].price - 1).sort((a, b) => a - b)
  return percentileSorted(moves, 5)
}

/** Crypto trades 7 days a week. */
const everyDay = (days: Day[]) => closesAYear('', days) === 365
const weekday = (date: string) => ![0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())

/**
 * Σ units × price from `start`, on every date a share among them traded; a market shut that day keeps its last close.
 * Crypto's own extra days are not dates of their own: shares would sit flat on them, and all those small moves would
 * make a bad day look milder than it was. Its weekend moves land in the next share day. All crypto: every day counts.
 */
function addUp(parts: { units: number; days: Day[] }[], start: string): Day[] {
  const shares = parts.filter((p) => !everyDay(p.days))
  const dates = [...new Set((shares.length ? shares : parts).flatMap((p) => p.days.map((d) => d.date)))].filter((d) => d >= start).sort()
  const at = parts.map(() => 0)
  return dates.map((date) => {
    let price = 0
    parts.forEach((p, i) => {
      while (at[i] + 1 < p.days.length && p.days[at[i] + 1].date <= date) at[i]++
      price += p.units * p.days[at[i]].price
    })
    return { date, price }
  })
}
const lastPrice = (s: Series) => s.days.at(-1)?.price ?? null
/** What a holding is worth at its last close; null when there is no usable price. */
const worth = (h: Holding) => {
  const p = lastPrice(h.series)
  return p === null ? null : p * h.units
}
/** The share of today's value that is counted; null when something left out has no price to weigh it by. */
function coverage(all: Holding[], counted: Holding[]): number | null {
  const values = all.map(worth)
  if (values.some((v) => v === null)) return null
  const total = values.reduce<number>((a, v) => a + v!, 0)
  return total > 0 ? counted.reduce((a, h) => a + worth(h)!, 0) / total : null
}

// ---------- the past year, or five ----------

export type RecentMeasure = 'volatility' | 'drawdown' | 'var'
export interface Recent {
  measure: RecentMeasure
  /** a fraction: swings above 0, falls and bad days below */
  value: number
  /** worst fall only: the high and the low after it */
  peak?: string
  low?: string
  /** the dates and the number of daily moves used */
  from: string
  to: string
  moves: number
  /** the value at the last close of what is counted, in the series' currency */
  now: number
  left: Left[]
  /** share of today's value counted, 0 to 1 */
  covers: number | null
  /** the holding with the fewest prices, when it made the dates shorter than asked */
  short: string | null
  /** crypto counted on share days only, because shares are held beside it */
  rolled: string[]
  asOf: string
}
export type No = { why: string }

export function recentRisk(measure: RecentMeasure, holdings: Holding[]): Recent | No {
  if (!holdings.length) return { why: 'no holdings yet' }
  const end = holdings.map((h) => h.series.days.at(-1)?.date ?? '').sort().at(-1)!
  const left: Left[] = []
  const counted: Holding[] = []
  const since = end && addDays(end, measure === 'drawdown' ? -1827 : -365)
  const recent = holdings.map((h) => ({ h, days: h.series.days.filter((d) => d.date >= since) }))
  // with shares held too, crypto needs its 3 months in weekdays, or a young coin would leave the whole sum too short
  const beside = recent.some(({ h, days }) => !h.series.why && days.length > MIN_MOVES && !everyDay(days))
  for (const { h, days } of recent) {
    const usable = beside && everyDay(days) ? days.filter((d) => weekday(d.date)).length : days.length
    const why = h.series.why ?? (usable <= MIN_MOVES ? 'under 3 months of prices' : days.at(-1)!.date < addDays(end, -14) ? 'no recent prices' : null)
    if (why) left.push({ symbol: h.symbol, why })
    else counted.push({ ...h, series: { days, why: null } })
  }
  if (!counted.length) return { why: left.length === 1 ? `${left[0].symbol}: ${left[0].why}` : 'no holding has 3 months of usable prices' }
  const latest = counted.reduce((a, b) => (b.series.days[0].date > a.series.days[0].date ? b : a))
  const start = latest.series.days[0].date
  const values = addUp(counted.map((h) => ({ units: h.units, days: h.series.days })), start)
  if (values.length <= MIN_MOVES) return { why: 'under 3 months of prices' }
  const symbol = counted.length === 1 ? counted[0].symbol : ''
  const fall = measure === 'drawdown' ? worstFall(values) : null
  return {
    measure,
    value: fall ? fall.fall : measure === 'var' ? badDay(values) : volatility(values, symbol)!,
    ...(fall ? { peak: fall.peak, low: fall.low } : {}),
    from: values[0].date,
    to: values.at(-1)!.date,
    moves: values.length - 1,
    now: values.at(-1)!.price,
    left,
    // against all holdings at today's prices, including ones too young to be counted
    covers: coverage(holdings, counted),
    // five years of data starts a few days either side of five years ago, so allow a fortnight
    short: start > addDays(since, 14) ? latest.symbol : null,
    rolled: beside ? counted.filter((h) => everyDay(h.series.days)).map((h) => h.symbol) : [],
    asOf: values.at(-1)!.date,
  }
}

// ---------- the crashes ----------

/** Does this series reach from the start of the crash to its end? (A week's slack for holidays.) */
const spans = (days: Day[], c: Crisis) => days.length > 1 && days[0].date <= addDays(c.from, 7) && days.at(-1)!.date >= addDays(c.to, -7)

/** Price as a multiple of its close when the crash began, on each date inside it. */
function replay(days: Day[], c: Crisis): Day[] {
  const first = Math.max(0, days.findLastIndex((d) => d.date <= c.from))
  const base = days[first].price
  return days.slice(first).filter((d) => d.date <= c.to).map((d) => ({ date: d.date <= c.from ? c.from : d.date, price: d.price / base }))
}

export interface CrashRow {
  id: CrisisId
  /** the worst fall inside the crash, 0 or below; null with `why` */
  value: number | null
  why: string | null
  /** holdings an index stood in for */
  standIns: (StandIn & { for: string })[]
  left: Left[]
  /** share of today's value counted, 0 to 1 */
  covers: number | null
  /** today's value of what is counted */
  now: number
}
export interface Stress {
  measure: 'stress'
  rows: CrashRow[]
  asOf: string
}
/** A holding with its closes during each crash. `series` (in Holding) is the recent one: it sets today's weight. */
export type Crashing = Holding & { past: Record<CrisisId, Series> }

export function stressRisk(holdings: Crashing[], indexes: Record<string, Record<CrisisId, Series>>): Stress | No {
  if (!holdings.length) return { why: 'no holdings yet' }
  const rows = CRISES.map((c): CrashRow => {
    const used: { h: Crashing; path: Day[] }[] = []
    const standIns: CrashRow['standIns'] = []
    const left: Left[] = []
    for (const h of holdings) {
      const past = h.past[c.id]
      if (worth(h) === null) left.push({ symbol: h.symbol, why: h.series.why ?? 'no recent price' })
      else if (past.why) left.push({ symbol: h.symbol, why: past.why })
      else if (spans(past.days, c)) used.push({ h, path: replay(past.days, c) })
      else {
        const s = standInFor(h.symbol)
        const index = s && indexes[s.symbol]?.[c.id]
        if (s && index && !index.why && spans(index.days, c)) {
          standIns.push({ ...s, for: h.symbol })
          used.push({ h, path: replay(index.days, c) })
        } else left.push({ symbol: h.symbol, why: 'no prices that far back' })
      }
    }
    const now = used.reduce((a, u) => a + worth(u.h)!, 0)
    const none = !used.length || !(now > 0)
    const path = none ? [] : addUp(used.map((u) => ({ units: worth(u.h)! / now, days: u.path })), c.from)
    return {
      id: c.id,
      value: none ? null : worstFall(path).fall,
      why: none ? (left.length === 1 ? `${left[0].symbol}: ${left[0].why}` : 'no holding has prices that far back') : null,
      standIns,
      left,
      covers: coverage(holdings, used.map((u) => u.h)),
      now,
    }
  })
  return { measure: 'stress', rows, asOf: holdings.map((h) => h.series.days.at(-1)?.date ?? '').sort().at(-1)! }
}

// ---------- which move together ----------

/** The Monday of a date's week. */
const weekOf = (date: string) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7))
/** Weekly moves, by week: last close of the week against last close of the week before. Weekly, because the US and
 *  Australian markets trade at different hours, which hides how closely daily moves follow each other. */
export function weeklyMoves(days: Day[]): Map<string, number> {
  const closes = new Map(days.map((d) => [weekOf(d.date), d.price]))
  const out = new Map<string, number>()
  for (const [week, price] of closes) {
    const before = closes.get(addDays(week, -7))
    if (before) out.set(week, Math.log(price / before))
  }
  return out
}
/** −1 to 1 over the weeks both have; null with too few weeks or a price that never moved. */
export function correlation(a: Map<string, number>, b: Map<string, number>): number | null {
  const weeks = [...a.keys()].filter((w) => b.has(w))
  if (weeks.length < MIN_WEEKS) return null
  const [x, y] = [weeks.map((w) => a.get(w)!), weeks.map((w) => b.get(w)!)]
  const [mx, my] = [mean(x), mean(y)]
  let both = 0
  let xx = 0
  let yy = 0
  for (let i = 0; i < weeks.length; i++) {
    both += (x[i] - mx) * (y[i] - my)
    xx += (x[i] - mx) ** 2
    yy += (y[i] - my) ** 2
  }
  return xx > 1e-18 && yy > 1e-18 ? both / Math.sqrt(xx * yy) : null
}

export interface Together {
  measure: 'together'
  symbols: string[]
  /** cells[i][j]: how symbols[i] moved with symbols[j]; null = not enough weeks in common */
  cells: (number | null)[][]
  left: Left[]
  asOf: string
}
export function togetherRisk(holdings: { symbol: string; series: Series }[]): Together | No {
  if (!holdings.length) return { why: 'no holdings yet' }
  if (holdings.length < 2) return { why: 'needs two or more holdings to compare' }
  const end = holdings.map((h) => h.series.days.at(-1)?.date ?? '').sort().at(-1)!
  const since = end && addDays(end, -3 * 365)
  const left: Left[] = []
  const kept: { symbol: string; moves: Map<string, number> }[] = []
  for (const h of holdings) {
    const moves = weeklyMoves(h.series.days.filter((d) => d.date >= since))
    if (h.series.why || moves.size < MIN_WEEKS) left.push({ symbol: h.symbol, why: h.series.why ?? 'under 6 months of prices' })
    else kept.push({ symbol: h.symbol, moves })
  }
  if (kept.length < 2) return { why: 'needs two holdings with at least 6 months of prices' }
  return {
    measure: 'together',
    symbols: kept.map((k) => k.symbol),
    cells: kept.map((a) => kept.map((b) => correlation(a.moves, b.moves))),
    left,
    asOf: end,
  }
}

export type Risk = Recent | Stress | Together
