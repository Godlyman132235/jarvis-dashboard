// Fetch and work out what the pinned widgets on screen need, through the app's own price and filings calls.
import { useEffect, useMemo } from 'react'
import { fetchApi, peekApi, apiData, useApiTick, useQuotes } from '../../lib/live'
import { rebase, currencyOf, displayTicker, INDEXES, RANGES } from '../../lib/market'
import type { Line } from '../Chart'
import { HOLDING_COLORS, useHoldings } from '../data'
import type { Company } from '../fundamentals'
import { HOLDINGS, MAX_SYMBOLS, PORTFOLIO, type Metric, type SettingsOf, type WidgetRange } from './core'
import { figure, MOVE_RANGE, needsCompany, type Answer, type ChartData, type Fig } from './figures'
import { figKey, lastLine, lineKey, orLast, remember, type SavedLine } from './lastGood'

const chartUrl = (s: string, yahoo: string) => `/api/chart?s=${encodeURIComponent(s)}&range=${yahoo}`
const companyUrl = (s: string) => `/api/sec/company?ticker=${encodeURIComponent(s)}`
const MIN = 60_000

/** Keep some /api answers fresh while the page is visible. Company filings go one at a time: each is big. */
function useAnswers(charts: string[], companies: string[], chartAge: number): void {
  const key = `${charts.join(' ')}|${companies.join(' ')}`
  useEffect(() => {
    let live = true
    const run = async () => {
      for (const u of charts) void fetchApi(u, chartAge)
      for (const u of companies) if (live) await fetchApi(u, 6 * 60 * MIN)
    }
    void run()
    const t = window.setInterval(() => document.visibilityState === 'visible' && void run(), MIN)
    return () => {
      live = false
      window.clearInterval(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, chartAge])
}
const answer = <T,>(url: string): Answer<T> => {
  const s = peekApi(url)
  return { data: apiData<T>(url), error: s?.error ?? null, stale: !!s?.stale }
}

export type Read = (symbol: string, metric: Metric) => Fig

/** Tickers for a widget: its own list, or what he holds now (the first 12), and how many that leaves out. */
export function useSymbols(list: string[] | typeof HOLDINGS): { symbols: string[]; more: number } {
  const { tickers } = useHoldings()
  return useMemo(() => (list === HOLDINGS ? { symbols: tickers.slice(0, MAX_SYMBOLS), more: Math.max(0, tickers.length - MAX_SYMBOLS) } : { symbols: list, more: 0 }), [list, tickers])
}

export function useFigures(symbols: string[], metrics: Metric[]): Read {
  const shares = symbols.filter((s) => s !== PORTFOLIO)
  const quotes = useQuotes(shares)
  const held = useHoldings()
  useApiTick()
  useAnswers(
    shares.flatMap((s) => metrics.flatMap((m) => (MOVE_RANGE[m] ? [chartUrl(s, MOVE_RANGE[m].yahoo)] : []))),
    shares.filter((s) => metrics.some((m) => needsCompany(m, s))).map(companyUrl),
    15 * MIN,
  )
  const lots = held.lots.map((l) => `${l.id}:${l.units}:${l.price}`).join(',') // a sold holding's old value must not come back
  const out = new Map<string, Fig>()
  const fresh: Record<string, Fig> = {}
  for (const s of symbols)
    for (const m of metrics) {
      const key = figKey(s, m, s === PORTFOLIO || m === 'weight' || m === 'gain' || m === 'value' ? lots : '')
      const range = MOVE_RANGE[m]
      const f = figure(m, s, {
        quote: quotes[s] ?? { quote: null, error: null },
        chart: range && answer<ChartData>(chartUrl(s, range.yahoo)),
        company: needsCompany(m, s) ? answer<Company>(companyUrl(s)) : undefined,
        held,
      })
      if (f.value !== null && !f.stale && !f.partial) fresh[key] = f
      out.set(`${s}|${m}`, orLast(key, f))
    }
  useEffect(() => remember(fresh))
  return (s, m) => out.get(`${s}|${m}`)!
}

export interface LineData {
  lines: Line[]
  /** ticker → why it has no line */
  missing: { symbol: string; why: string }[]
  /** lines drawn from the last good prices */
  stale: { symbol: string; asOf: string }[]
  /** lines that start later than the others */
  late: { symbol: string; from: number }[]
  oldest: string | null
  source: string | null
  loading: boolean
}

/** The lines of a "line" widget. Several tickers share one scale as % change, each in its own currency. */
export function useLines({ symbols, range, show }: SettingsOf['line']): LineData {
  const yahoo = RANGES.find((r) => r.id === range)!.yahoo
  const urls = symbols.map((s) => chartUrl(s, yahoo))
  useAnswers(urls, [], range === '1D' ? MIN : 15 * MIN)
  const tick = useApiTick()
  const key = symbols.join(' ')
  const { data, fresh } = useMemo(() => {
    void tick
    const fresh: Record<string, SavedLine> = {}
    const data = buildLines(symbols, range, show, (s, i) => {
      const a = answer<ChartData>(urls[i])
      const k = lineKey(s, range)
      if (!a.data?.points?.length) return { saved: a.data ? null : lastLine(k), stale: true, why: a.error ?? (a.data ? 'no prices for this range' : 'loading') }
      const saved: SavedLine = { asOf: a.data.quote.asOf, source: a.data.quote.source, ccy: a.data.quote.currency, prevClose: a.data.quote.prevClose, points: a.data.points.map((p) => [p.t, p.c]) }
      if (!a.stale) fresh[k] = saved
      return { saved, stale: a.stale, why: '' }
    })
    return { data, fresh }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, key, range, show])
  useEffect(() => remember(fresh), [fresh])
  return data
}

export function buildLines(symbols: string[], range: WidgetRange, show: 'percent' | 'price', get: (s: string, i: number) => { saved: SavedLine | null; stale: boolean; why: string }): LineData {
  const out: LineData = { lines: [], missing: [], stale: [], late: [], oldest: null, source: null, loading: false }
  let k = 0
  symbols.forEach((s, i) => {
    const { saved, stale, why } = get(s, i)
    const index = INDEXES.find((x) => x.symbol === s)
    const color = index?.color ?? HOLDING_COLORS[k++ % HOLDING_COLORS.length]
    if (!saved) {
      if (why === 'loading') out.loading = true
      else out.missing.push({ symbol: s, why })
      return
    }
    const pts = saved.points.map(([t, c]) => ({ t, c }))
    const data = rebase(pts, range === '1D' ? saved.prevClose : undefined)
    out.lines.push({ id: s, label: index?.short ?? displayTicker(s), color, width: 2, ccy: index ? undefined : saved.ccy ?? currencyOf(s), data: show === 'price' ? data.map((p) => ({ ...p, value: p.price })) : data })
    if (stale) out.stale.push({ symbol: s, asOf: saved.asOf })
    if (!out.oldest || saved.asOf < out.oldest) out.oldest = saved.asOf
    out.source = saved.source
  })
  // a share listed halfway through the range starts from its own first day: say so, or the lines look comparable
  const starts = out.lines.map((l) => l.data[0]?.time ?? Infinity)
  const first = Math.min(...starts)
  const span = Math.max(...out.lines.map((l) => l.data.at(-1)?.time ?? 0)) - first
  if (range !== '1D' && range !== '5D') out.lines.forEach((l, i) => { if (starts[i] - first > span * 0.1) out.late.push({ symbol: l.id, from: starts[i] }) })
  return out
}
