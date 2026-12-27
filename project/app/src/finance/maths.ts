// Finance maths as plain functions: no storage, network or React. Shared by the app (whatIfs.worker.ts, WhatIfs.tsx)
// and jarvis-mcp (get_what_ifs), so both give the same figures. Fractions inside (0.05 = 5%); round only when showing.
//
// Monte Carlo = thousands of made-up price paths, drawn as a fan. Two ways:
//   smooth  every day is a random step with the average growth and swings of the share's own past
//   replay  random 21-day stretches of its real past, joined end to end, crashes included
// The settings are the assistant's calculator's (Roamies, sahaj-finance-calc.mjs): 5 years of closes adjusted for
// dividends and splits, 21-day stretches, 10,000 runs, seed 1, the same random numbers. A replay ends on the same figures.
import type { FxDay } from '../lib/market'

/** Closes in a year for shares, indexes and funds. Not for everything: see closesAYear. */
export const TRADING_DAYS = 252
export const BLOCK = 21
export const RUNS = 10_000
export const SEED = 1
export const LEVELS = [5, 25, 50, 75, 95] as const
/** points along the fan */
const STEPS = 60
const DAY_MS = 86_400_000

export interface Day {
  date: string // YYYY-MM-DD at the exchange
  price: number
}
/** What /api/history answers (api/_lib/proxy.js normaliseHistory). */
export interface HistoryAnswer {
  symbol: string
  name: string | null
  currency: string | null
  days: [string, number][]
  splits: { date: string; ratio: number }[]
  source: string
  asOf: string
}

// ---------- series ----------

export const logMoves = (days: Day[]): number[] => days.slice(1).map((d, i) => Math.log(d.price / days[i].price))
export const mean = (xs: ArrayLike<number>): number => Array.prototype.reduce.call(xs, (a, b) => (a as number) + (b as number), 0) as number / xs.length

/** Sample standard deviation (n − 1); null for fewer than two figures. */
export function stdev(xs: number[]): number | null {
  if (xs.length < 2) return null
  const m = mean(xs)
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))
}

/** Percentile of figures already sorted low to high, as Excel's PERCENTILE.INC. */
export function percentileSorted(s: ArrayLike<number>, p: number): number {
  const at = ((s.length - 1) * p) / 100
  const lo = Math.floor(at)
  return lo + 1 < s.length ? s[lo] + (s[lo + 1] - s[lo]) * (at - lo) : s[lo]
}

export const apart = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY_MS

/**
 * Daily closes in date order, one per day. A day without a price stays a gap: nothing is filled in, so the move over
 * it counts once. `why` = the series can't be trusted: a split the closes were not adjusted for, or a one-day move
 * over 60% (market-data-integrity). Neither is patched.
 */
export function cleanDays(raw: [string, number][], splits: { date: string; ratio: number }[] = []): { days: Day[]; pauses: number; why: string | null } {
  const byDate = new Map<string, number>()
  for (const [date, price] of raw) if (/^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(price) && price > 0) byDate.set(date, price)
  const days = [...byDate].map(([date, price]) => ({ date, price })).sort((a, b) => (a.date < b.date ? -1 : 1))
  let pauses = 0
  let why: string | null = null
  for (let i = 1; i < days.length && !why; i++) {
    const [a, b] = [days[i - 1], days[i]]
    const times = b.price / a.price
    if (apart(a.date, b.date) > 10) pauses++
    const split = splits.find((s) => s.date > a.date && s.date <= b.date && s.ratio > 0 && Math.abs(Math.log(s.ratio)) > 0.2)
    if (split && Math.abs(Math.log(times * split.ratio)) < 0.1) why = `the prices are not adjusted for the share split on ${split.date}`
    else if (times > 1.6 || times < 0.4) why = `the price jumped ${times > 1 ? '+' : '−'}${Math.round(Math.abs(times - 1) * 100)}% in one day (${b.date}), which is usually a data error or a split nobody flagged`
  }
  return { days, pauses, why }
}

/**
 * How many closes this series has in a year: 365 when it trades every day (crypto; read from the dates, so no list of
 * symbols can miss one), 260 for currencies (every weekday), else 252, as the assistant's calculator. Counting crypto as 252 made "1 year" eight months
 * long and its swings too small.
 */
export function closesAYear(symbol: string, days: Day[]): number {
  if (days.length > 1 && ((days.length - 1) / apart(days[0].date, days.at(-1)!.date)) * 365.25 > 300) return 365
  return /=X$/i.test(symbol) ? 260 : TRADING_DAYS
}

/** Yahoo quotes some markets in hundredths: pence, not pounds. */
const MINOR: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' }
export const mainCurrency = (c: string): { code: string; per: number } => (MINOR[c] ? { code: MINOR[c], per: 100 } : { code: c, per: 1 })

/** Each close in another currency at that day's rate, or the last one before it (no rates at weekends). No rate within 7 days: the day is left out. */
export function convertDays(days: Day[], rates: FxDay[], per = 1): Day[] {
  const sorted = [...rates].filter((r) => r.rate > 0).sort((a, b) => (a.date < b.date ? -1 : 1))
  const out: Day[] = []
  let k = -1
  for (const d of days) {
    while (k + 1 < sorted.length && sorted[k + 1].date <= d.date) k++
    if (k >= 0 && apart(sorted[k].date, d.date) <= 7) out.push({ date: d.date, price: (d.price / per) * sorted[k].rate })
  }
  return out
}

// ---------- random numbers ----------

/** Seeded random numbers from 0 to 1: the same seed always gives the same row. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The bell curve backwards (Acklam's formula, right to about 1 part in a billion): normalAt(0.975) = 1.96. */
export function normalAt(p: number): number {
  if (p > 0.5) return -normalAt(1 - p)
  if (p < 0.02425) {
    const q = Math.sqrt(-2 * Math.log(p))
    return (((((-7.784894002430293e-3 * q - 3.223964580411365e-1) * q - 2.400758277161838) * q - 2.549732539343734) * q + 4.374664141464968) * q + 2.938163982698783) /
      ((((7.784695709041462e-3 * q + 3.224671290700398e-1) * q + 2.445134137142996) * q + 3.754408661907416) * q + 1)
  }
  const q = p - 0.5
  const r = q * q
  return ((((((-3.969683028665376e1 * r + 2.209460984245205e2) * r - 2.759285104469687e2) * r + 1.38357751867269e2) * r - 3.066479806614716e1) * r + 2.506628277459239) * q) /
    (((((-5.447609879822406e1 * r + 1.615858368580409e2) * r - 1.556989798598866e2) * r + 6.680131188771972e1) * r - 1.328068155288572e1) * r + 1)
}

// ---------- Monte Carlo ----------

export type Way = 'smooth' | 'replay'
export interface Fan {
  /** closes from the start, one per point; the first is 0 */
  at: number[]
  /** bands[i][k] = LEVELS[i] percentile at point k, as a multiple of the start (1 = no change) */
  bands: number[][]
  /** share of runs that ended below the start, 0 to 1 */
  below: number
}

/** `moves` = daily log moves (logMoves). */
export function simulate(moves: number[], o: { way: Way; days: number; runs?: number; seed?: number }): Fan {
  const { way, days, runs = RUNS, seed = SEED } = o
  const steps = Math.min(STEPS, days)
  const at = Array.from({ length: steps + 1 }, (_, k) => Math.round((k * days) / steps))
  const cols = at.slice(1).map(() => new Float64Array(runs))
  const random = mulberry32(seed)
  if (way === 'smooth') {
    const drift = mean(moves)
    const swing = stdev(moves) ?? 0
    // Where each run ends is spread evenly over the bell curve and the way there is random (a Brownian bridge): the
    // same odds as adding up daily steps, with far less luck in where the bands land.
    const bridge = cols.map((_, k) => {
      const [dt, left] = [at[k + 1] - at[k], days - at[k]]
      return { pull: dt / left, noise: Math.sqrt((dt * (left - dt)) / left) }
    })
    for (let run = 0; run < runs; run++) {
      const end = normalAt((run + random() + 2 ** -33) / runs) * Math.sqrt(days)
      let w = 0
      for (let k = 0; k < steps; k++) {
        const { pull, noise } = bridge[k]
        w += (end - w) * pull + (noise && noise * normalAt(random() + 2 ** -33))
        cols[k][run] = Math.exp(drift * at[k + 1] + swing * w)
      }
    }
  } else {
    // running total of the past, twice round, so a stretch that starts near the end carries on from the beginning
    const n = moves.length
    const sum = new Float64Array(n + n + BLOCK)
    for (let i = 1; i < sum.length; i++) sum[i] = sum[i - 1] + moves[(i - 1) % n]
    const blocks = Math.ceil(days / BLOCK)
    for (let run = 0; run < runs; run++) {
      let level = 0
      let k = 0
      for (let b = 0; b < blocks; b++) {
        const from = Math.floor(random() * n)
        const done = b * BLOCK
        for (; k < steps && at[k + 1] <= done + BLOCK; k++) cols[k][run] = Math.exp(level + sum[from + at[k + 1] - done] - sum[from])
        level += sum[from + BLOCK] - sum[from]
      }
    }
  }
  const ends = cols[steps - 1]
  const below = ends.reduce((c, x) => c + (x < 1 - 1e-12 ? 1 : 0), 0) / runs
  cols.forEach((c) => c.sort())
  return { at, bands: LEVELS.map((p) => [1, ...cols.map((c) => percentileSorted(c, p))]), below }
}

export interface WhatIfs {
  way: Way
  years: number
  currency: string
  start: Day
  /** first day of the past used, and how many daily moves it gave */
  from: string
  moves: number
  /** closes counted as one year: 252 for shares, 365 for crypto */
  perYear: number
  /** the past, a year at its own pace: growth and swings (fractions) */
  growth: number
  swings: number
  /** breaks in trading of over 10 days inside that past */
  pauses: number
  at: number[]
  /** prices, one row per LEVELS */
  bands: number[][]
  below: number
  /** the last stretch of real closes, half as long as the fan */
  past: Day[]
}

/** The whole job, from the price history to the fan, or the reason there is none. `fx` = rates into A$, for a fan in A$. */
export function whatIfs(h: HistoryAnswer, o: { way: Way; years: number; fx?: FxDay[] | null; runs?: number; seed?: number }): WhatIfs | { why: string } {
  if (!h.currency) return { why: 'Yahoo does not say which currency these prices are in' }
  const { days: own, pauses, why } = cleanDays(h.days, h.splits)
  if (why) return { why }
  const { code, per } = mainCurrency(h.currency)
  const days = o.fx ? convertDays(own, o.fx, per) : own.map((d) => ({ date: d.date, price: d.price / per }))
  // an exchange rate missing for the newest close would quietly start the fan on an older day
  if (o.fx && days.at(-1)?.date !== own.at(-1)?.date) return { why: 'no recent exchange rate into A$' }
  const moves = logMoves(days)
  const perYear = closesAYear(h.symbol, days)
  const ahead = Math.round(o.years * perYear)
  // under a year of past says too little; a long fan needs half its own length
  const need = Math.max(perYear, Math.round(ahead / 2))
  if (moves.length < need) return { why: `only ${moves.length} daily moves of price history; a ${o.years}-year fan needs at least ${need} (about ${+(need / perYear).toFixed(1)} years)`.replace('about 1 years', 'about a year') }
  const fan = simulate(moves, { way: o.way, days: ahead, runs: o.runs, seed: o.seed })
  const start = days.at(-1)!
  return {
    way: o.way, years: o.years, currency: o.fx ? 'AUD' : code, start, from: days[0].date, moves: moves.length, perYear,
    growth: Math.expm1(mean(moves) * perYear), swings: stdev(moves)! * Math.sqrt(perYear), pauses,
    at: fan.at, bands: fan.bands.map((b) => b.map((x) => x * start.price)), below: fan.below,
    past: days.slice(-Math.round(ahead / 2) - 1),
  }
}
