// Fetch what a "trend" widget needs (daily closes, and for results days the SEC's report times) through the app's own
// calls and work it out with finance/trend.ts. A failed refresh keeps the last answer, marked stale.
import { useEffect } from 'react'
import { apiData, fetchApi, peekApi, useApiTick } from '../../lib/live'
import { mainCurrency, type Day, type HistoryAnswer } from '../maths'
import { prepare } from '../risk'
import { isUSListing } from '../stockResearch'
import { AVERAGES, movingAverage, resultsMoves, rsi, RSI_DAYS, type Report, type Results } from '../trend'
import type { SettingsOf } from './core'
import type { Sources } from './useValue'

const HOUR = 3600_000
const historyUrl = (s: string) => `/api/history?s=${encodeURIComponent(s)}`
const resultsUrl = (s: string) => `/api/sec/results?ticker=${encodeURIComponent(s)}`
/** About a year of trading days: what the chart and the spreadsheet show. */
const YEAR = 252

export interface ReportsAnswer {
  reports: Report[]
  asOf: string
  source: string
}
export type Trend =
  | { measure: 'averages'; rows: { date: string; close: number; averages: (number | null)[] }[] }
  | { measure: 'rsi'; rows: { date: string; close: number; rsi: number | null }[] }
  | ({ measure: 'results'; reportsAsOf: string } & Results)
export interface TrendAnswer {
  trend: Trend | null
  /** why there is nothing; 'loading' while waiting */
  why: string | null
  currency: string | null
  /** the last close used */
  to: string | null
  source: string | null
  stale: boolean
}

const tooOld = (error: string) => (error === 'unknown route' ? 'the price service is older than this app: try again after its next update' : error)

function sums(s: SettingsOf['trend'], days: Day[], from: Sources['api']): Trend | { why: string; stale?: boolean } {
  const values = days.map((d) => d.price)
  if (s.measure === 'averages') {
    if (days.length < AVERAGES[0]) return { why: `only ${days.length} days of prices; a ${AVERAGES[0]}-day average needs ${AVERAGES[0]}` }
    const lines = AVERAGES.map((n) => movingAverage(values, n))
    return { measure: 'averages', rows: days.map((d, i) => ({ date: d.date, close: d.price, averages: lines.map((l) => l[i]) })).slice(-YEAR) }
  }
  if (s.measure === 'rsi') {
    const r = rsi(values)
    if (r.at(-1) == null) return { why: days.length <= RSI_DAYS ? `only ${days.length} days of prices; RSI needs ${RSI_DAYS + 1}` : 'the price has not moved' }
    return { measure: 'rsi', rows: days.map((d, i) => ({ date: d.date, close: d.price, rsi: r[i] })).slice(-YEAR) }
  }
  const sec = from<ReportsAnswer>(resultsUrl(s.symbol))
  if (!sec.data) return { why: sec.error ? tooOld(sec.error) : 'loading' }
  if (!sec.data.reports.length) return { why: 'no results reports (8-K, item 2.02) in its SEC filings; companies based outside the US often file another form' }
  const moves = resultsMoves(days, sec.data.reports)
  return 'why' in moves ? moves : { measure: 'results', reportsAsOf: sec.data.asOf, ...moves }
}

export function workOut(s: SettingsOf['trend'], from: Sources['api']): TrendAnswer {
  const none = { trend: null, currency: null, to: null, source: null, stale: false }
  if (s.measure === 'results' && !isUSListing(s.symbol)) return { ...none, why: 'past results dates are free only for US companies' }
  const h = from<HistoryAnswer>(historyUrl(s.symbol))
  if (!h.data) return { ...none, why: h.error ? tooOld(h.error) : 'loading' }
  const { days, why } = prepare(h.data, null)
  if (why || !days.length) return { ...none, why: why ?? 'no daily price history' }
  const out = sums(s, days, from)
  if ('why' in out) return { ...none, why: out.why }
  return {
    trend: out,
    why: null,
    currency: mainCurrency(h.data.currency!).code,
    to: days.at(-1)!.date,
    source: h.data.source,
    stale: h.stale || (s.measure === 'results' && from(resultsUrl(s.symbol)).stale),
  }
}

const api: Sources['api'] = <T,>(url: string) => {
  const a = peekApi(url)
  return { data: apiData<T>(url), error: a?.error ?? null, stale: !!a?.stale }
}

export function useTrend(s: SettingsOf['trend']): TrendAnswer {
  useApiTick()
  const results = s.measure === 'results' && isUSListing(s.symbol)
  useEffect(() => {
    if (s.measure === 'results' && !results) return
    const run = () => {
      void fetchApi(historyUrl(s.symbol), HOUR)
      if (results) void fetchApi(resultsUrl(s.symbol), 6 * HOUR)
    }
    run()
    const t = window.setInterval(() => document.visibilityState === 'visible' && run(), HOUR / 4)
    return () => window.clearInterval(t)
  }, [s.measure, s.symbol, results])
  return workOut(s, api)
}
