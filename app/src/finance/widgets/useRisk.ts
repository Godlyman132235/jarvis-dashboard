// Fetch what a "risk" widget needs (daily closes, exchange rates) through the app's own calls and work it out with
// finance/risk.ts. When the prices can't be fetched it shows the last good answer, marked stale.
import { useEffect, useMemo } from 'react'
import { todayPerth } from '../../lib/dates'
import { fetchApi, peekApi, apiData, useApiTick } from '../../lib/live'
import type { FxDay } from '../../lib/market'
import { useStore } from '../../lib/store'
import { mainCurrency, type HistoryAnswer } from '../maths'
import { addDays, CRISES, prepare, recentRisk, standInFor, stressRisk, togetherRisk, type Crisis, type CrisisId, type Risk, type Series } from '../risk'
import { MAX_SYMBOLS, PORTFOLIO, type SettingsOf } from './core'
import { lastRisk, remember, riskKey } from './lastGood'

const HOUR = 3600_000
const historyUrl = (s: string, c?: Crisis) => `/api/history?s=${encodeURIComponent(s)}${c ? `&from=${c.from}&to=${c.to}` : ''}`
const fxUrl = (ccy: string, from: string, end?: string) => `/api/fxseries?base=${ccy}&to=AUD&from=${from}${end ? `&end=${end}` : ''}`
/** An answer that will be the same next time: there is nothing to wait for. */
const LASTING = /^(not found|no daily price history|no rates)/

export interface Wanted {
  /** the URL still to be fetched, or that failed */
  url: string
  age: number
}
type Get = <T>(url: string) => { data: T | null; error: string | null; stale: boolean }

export interface RiskAnswer {
  risk: Risk | null
  /** why there is no figure; 'loading' while waiting */
  why: string | null
  /** true = `risk` is an older one, or is worked from prices that could not be refreshed */
  stale: boolean
  /** holdings left off the "move together" table to keep it readable */
  more: number
}

class Waiting {
  constructor(
    public why: string,
    public failed: boolean,
  ) {}
}

/** The whole job from whatever has arrived. `want` collects every URL it needs, also while some are still missing. */
export function workOut(s: SettingsOf['risk'], held: { symbol: string; units: number }[], get: Get, today: string, want: (url: string, age: number) => void): RiskAnswer {
  const mine = s.symbol === PORTFOLIO
  const all = mine ? held : [{ symbol: s.symbol, units: 1 }]
  const list = s.measure === 'together' ? all.slice(0, MAX_SYMBOLS) : all
  const more = all.length - list.length
  let waiting: Waiting | null = null
  let stale = false
  const wait = (why: string, failed: boolean) => {
    // a failure outranks "loading": it is the thing to say
    if (!waiting || (failed && !waiting.failed)) waiting = new Waiting(why, failed)
  }

  /** null = not here (yet); a string = it will never come */
  function read<T>(url: string, age: number): T | string | null {
    want(url, age)
    const a = get<T>(url)
    if (a.data) {
      stale ||= a.stale
      return a.data
    }
    if (a.error && LASTING.test(a.error)) return a.error
    wait(a.error ?? 'loading', !!a.error)
    return null
  }

  /** One ticker's closes; for the portfolio turned into A$. `c` = inside that crash only. */
  function series(symbol: string, c?: Crisis): Series {
    const none = { days: [], why: null }
    const h = read<HistoryAnswer & { window?: unknown }>(historyUrl(symbol, c), c ? 24 * HOUR : HOUR)
    if (h === null) return none
    if (typeof h === 'string') return { days: [], why: 'Yahoo has no price history for it' }
    // an older price service ignores the dates and sends the last five years: that would read as "not listed then"
    if (c && !h.window) {
      wait('the price service is older than this app: try again after its next update', true)
      return none
    }
    const ccy = h.currency ? mainCurrency(h.currency).code : null
    if (!mine || s.measure === 'together' || !ccy || ccy === 'AUD') return prepare(h, null)
    // rates from a little before the first close, so it has one even after a long weekend
    const rates = read<{ rates: FxDay[] }>(c ? fxUrl(ccy, addDays(c.from, -20), c.to) : fxUrl(ccy, addDays(today, -1850)), c ? 24 * HOUR : HOUR)
    if (rates === null) return none
    return typeof rates === 'string' ? { days: [], why: 'no exchange rate into A$' } : prepare(h, rates.rates)
  }

  const holdings = list.map((h) => ({ ...h, series: series(h.symbol) }))
  let out: Risk | { why: string }
  if (s.measure === 'stress') {
    const crashes = (symbol: string) => Object.fromEntries(CRISES.map((c) => [c.id, series(symbol, c)])) as Record<CrisisId, Series>
    const indexes = [...new Set(list.flatMap((h) => standInFor(h.symbol)?.symbol ?? []))]
    out = stressRisk(holdings.map((h) => ({ ...h, past: crashes(h.symbol) })), Object.fromEntries(indexes.map((i) => [i, crashes(i)])))
  } else if (s.measure === 'together') out = togetherRisk(holdings)
  else out = recentRisk(s.measure, holdings)

  const w = waiting as Waiting | null
  if (w) return { risk: null, why: w.failed ? w.why : 'loading', stale: false, more }
  return 'why' in out ? { risk: null, why: out.why, stale: false, more } : { risk: out, why: null, stale, more }
}

/** Fetch a few at a time: a portfolio's crash tests are dozens of small questions. */
async function fetchAll(wanted: Wanted[], live: () => boolean) {
  const queue = [...wanted]
  const next = async (): Promise<void> => {
    const w = queue.shift()
    if (!w || !live()) return
    await fetchApi(w.url, w.age)
    return next()
  }
  await Promise.all([next(), next(), next(), next()])
}

export function useRisk(settings: SettingsOf['risk']): RiskAnswer {
  const lots = useStore((x) => x.lots)
  const held = useMemo(() => {
    const units = new Map<string, number>()
    for (const l of lots) units.set(l.ticker.toUpperCase(), (units.get(l.ticker.toUpperCase()) ?? 0) + l.units)
    return [...units].filter(([, u]) => u > 0).map(([symbol, u]) => ({ symbol, units: u })).sort((a, b) => (a.symbol < b.symbol ? -1 : 1))
  }, [lots])
  const tick = useApiTick()
  const { measure, symbol } = settings
  const key = riskKey(measure, symbol, symbol === PORTFOLIO ? held.map((h) => `${h.symbol}:${h.units}`).join(',') : '')

  const { answer, wanted } = useMemo(() => {
    void tick
    const wanted = new Map<string, number>()
    const get: Get = <T,>(url: string) => {
      const a = peekApi(url)
      return { data: apiData<T>(url), error: a?.error ?? null, stale: !!a?.stale }
    }
    const answer = workOut({ measure, symbol }, held, get, todayPerth(), (url, age) => wanted.set(url, age))
    return { answer, wanted: [...wanted].map(([url, age]) => ({ url, age })) }
  }, [tick, measure, symbol, held])

  const urls = wanted.map((w) => w.url).join(' ')
  useEffect(() => {
    let live = true
    const run = () => void fetchAll(wanted, () => live)
    run()
    const t = window.setInterval(() => document.visibilityState === 'visible' && run(), HOUR / 4)
    return () => {
      live = false
      window.clearInterval(t)
    }
    // `wanted` is new on every answer; what matters is which URLs are in it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urls])

  useEffect(() => {
    if (answer.risk && !answer.stale) remember({ [key]: { asOf: answer.risk.asOf, risk: answer.risk } })
  }, [key, answer])

  if (!answer.risk && answer.why !== null) {
    // only when the fetching is the trouble: "no holdings yet" must not bring an old figure back
    const failed = wanted.some((w) => peekApi(w.url)?.error && !apiData(w.url))
    const old = failed ? lastRisk(key) : null
    if (old) return { ...answer, risk: old, why: null, stale: true }
  }
  return answer
}
