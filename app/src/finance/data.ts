// Hooks that join holdings, live quotes, FX and price history into what the screens draw.
import { useEffect, useMemo } from 'react'
import { todayPerth } from '../lib/dates'
import { apiData, fetchApi, peekApi, useApi, useApiTick, useQuotes } from '../lib/live'
import { currencyOf, INDEXES, lotResult, portfolioSeries, rangeSince, rebase, RANGES, totals, type Fx, type Lot, type Pt, type Quote, type RangeId } from '../lib/market'
import { useStore } from '../lib/store'
import type { Market } from '../lib/alerts'
import type { Line } from './Chart'
import { lineMarket } from './session'

export const HOLDING_COLORS = ['#F2C14E', '#4FD1C5', '#F78FB3', '#9AE66E', '#6FA8FF', '#E8A87C', '#C3A6FF', '#7FDBDA']
export const MINE = { id: 'mine', label: 'My holdings', color: '#E4F4F8' } // bright white-cyan: apart from every holding colour

const fxUrl = (c: string, date: string) => `/api/fx?base=${c}&to=AUD&date=${date}`

let nextStock: string | null = null
/** Open the Portfolio page on this ticker's own page next time it mounts (a tap on the home card's stock ticker). */
export function stockNext(symbol: string): void {
  nextStock = symbol
}
/** Read without clearing: React may start the page's first render more than once. The page clears it once it is on screen. */
export const peekStockNext = (): string | null => nextStock
export function clearStockNext(): void {
  nextStock = null
}

/** Lots + quotes + FX → per-lot results and totals (AUD, incl. currency moves). */
export function useHoldings() {
  const lots = useStore((s) => s.lots)
  const tickers = useMemo(() => [...new Set(lots.map((l) => l.ticker.toUpperCase()))].sort(), [lots])
  const quotes = useQuotes(tickers)
  const ccys = useMemo(() => [...new Set(lots.map((l) => l.currency).filter((c) => c !== 'AUD'))], [lots])
  useApiTick()
  useEffect(() => {
    for (const c of ccys) void fetchApi(fxUrl(c, 'latest'), 3600_000)
    for (const l of lots) if (l.currency !== 'AUD') void fetchApi(fxUrl(l.currency, l.date), 30 * 86400_000)
  }, [lots, ccys])
  const fxNow = (c: string) => (c === 'AUD' ? 1 : apiData<Fx>(fxUrl(c, 'latest'))?.rate ?? null)
  const fxBuy = (l: Lot) => (l.currency === 'AUD' ? 1 : apiData<Fx>(fxUrl(l.currency, l.date))?.rate ?? null)
  const rows = lots.map((l) => lotResult(l, quotes[l.ticker.toUpperCase()]?.quote ?? undefined, fxBuy(l), fxNow(l.currency)))
  const fxInfo = ccys.map((c) => ({ c, fx: apiData<Fx & { date: string }>(fxUrl(c, 'latest')) }))
  // freshness of the totals: the oldest price used, and whether any is stale
  const used = tickers.map((t) => quotes[t]?.quote).filter((q): q is Quote => !!q)
  const oldest = used.reduce<Quote | null>((m, q) => (!m || q.asOf < m.asOf ? q : m), null)
  const newest = used.reduce<Quote | null>((m, q) => (!m || q.asOf > m.asOf ? q : m), null)
  const fresh = { oldest: oldest?.asOf ?? null, newest: newest?.asOf ?? null, stale: used.some((q) => q.stale), source: oldest?.source ?? null }
  return { lots, tickers, quotes, rows, totals: totals(rows), fxNow, fxInfo, fresh }
}

/** Symbols the chart follows: holdings, or until there are any, the first listed watchlist majors. */
/** Holdings drawn as their own lines (up to 8; the combined "Mine" line always counts every lot). No holdings: none, the chart shows only the 3 benchmarks. */
export function chartSymbols(lots: Pick<Lot, 'ticker'>[]): string[] {
  return [...new Set(lots.map((l) => l.ticker.toUpperCase()))].slice(0, 8)
}

export function useChartSymbols(): { symbols: string[]; noHoldings: boolean } {
  const lots = useStore((s) => s.lots)
  return useMemo(() => {
    const symbols = chartSymbols(lots)
    return { symbols, noHoldings: symbols.length === 0 }
  }, [lots])
}

interface ChartBody {
  quote: Quote
  points: (Pt & { o: number; h: number; l: number })[]
}

export function yahooRange(range: RangeId, lots: Lot[]): string {
  if (range === 'Since buy') {
    const first = lots.map((l) => l.date).sort()[0]
    return first ? rangeSince(first, todayPerth()) : '5y'
  }
  return RANGES.find((r) => r.id === range)!.yahoo
}

/** Benchmark chart: my holdings (time-weighted, AUD) + each holding + NDX / SPX / XJO, in % change. */
export function useBenchmark(range: RangeId, symbols: string[], withMine: boolean) {
  const lots = useStore((s) => s.lots)
  const y = yahooRange(range, lots)
  const all = useMemo(() => [...symbols, ...INDEXES.map((i) => i.symbol)], [symbols])
  const urls = useMemo(() => all.map((s) => `/api/chart?s=${encodeURIComponent(s)}&range=${y}`), [all, y])
  const firstBuy = lots.map((l) => l.date).sort()[0] ?? null
  const ccys = useMemo(() => [...new Set(lots.map((l) => l.currency).filter((c) => c !== 'AUD'))], [lots])
  // FX history for the AUD line: from the start of the range (or first buy) to today
  const fxFrom = useMemo(() => {
    const d = new Date()
    const back: Record<string, number> = { '1d': 7, '5d': 10, '1mo': 35, '6mo': 190, '1y': 370, '5y': 1830, max: 3650 }
    d.setUTCDate(d.getUTCDate() - (back[y] ?? 30))
    const from = d.toISOString().slice(0, 10)
    return firstBuy && firstBuy > from && range === 'Since buy' ? firstBuy : from
  }, [y, firstBuy, range])
  const fxUrls = useMemo(() => ccys.map((c) => `/api/fxseries?base=${c}&to=AUD&from=${fxFrom}`), [ccys, fxFrom])
  const tick = useApiTick()
  const intraday = y === '1d' || y === '5d'

  useEffect(() => {
    const age = y === '1d' ? 60_000 : 15 * 60_000
    const run = () => {
      for (const u of urls) void fetchApi(u, age)
      for (const u of fxUrls) void fetchApi(u, 3600_000)
    }
    run()
    // longer ranges too: fetchApi only asks again once the answer is 15 min old, so "updated" never drifts for hours
    const t = window.setInterval(() => document.visibilityState === 'visible' && run(), 60_000)
    // back on screen (phone app reopened, Mac window shown): refresh now, not at the next minute tick
    const onShow = () => document.visibilityState === 'visible' && run()
    document.addEventListener('visibilitychange', onShow)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [urls, fxUrls, y])

  return useMemo(() => {
    void tick
    const bodies = new Map(all.map((s, i) => [s, apiData<ChartBody>(urls[i])]))
    const lines: Line[] = []
    const missing: string[] = []
    const cut = range === 'Since buy' && firstBuy ? Date.parse(firstBuy) / 1000 : -Infinity
    const pts = (s: string) => (bodies.get(s)?.points ?? []).filter((p) => p.t >= cut)
    const pctLine = (s: string) => {
      const b = bodies.get(s)
      if (!b) return []
      return rebase(pts(s), y === '1d' ? b.quote.prevClose : undefined)
    }
    // indexes: thinner, muted
    for (const i of INDEXES) {
      const data = pctLine(i.symbol)
      if (data.length) lines.push({ id: i.symbol, label: i.short, color: i.color, data, width: 1, muted: true })
      else missing.push(i.label)
    }
    symbols.forEach((s, k) => {
      const data = pctLine(s)
      if (data.length) lines.push({ id: s, label: s.replace(/\.AX$/, ''), color: HOLDING_COLORS[k % HOLDING_COLORS.length], data, width: 1, ccy: currencyOf(s) })
      else missing.push(s)
    })
    // my holdings, in AUD incl. currency moves
    let mineNote: string | null = null
    if (withMine && lots.length) {
      const fxSeries = new Map(ccys.map((c, k) => [c, apiData<{ rates: { date: string; rate: number }[] }>(fxUrls[k])?.rates ?? null]))
      const fxFor = (c: string, date: string) => {
        if (c === 'AUD') return 1
        const r = fxSeries.get(c)
        if (!r?.length) return null
        let v: number | null = null
        for (const x of r) if (x.date <= date) v = x.rate
        return v ?? r[0].rate
      }
      const prices: Record<string, Pt[]> = {}
      const held = [...new Set(lots.map((l) => l.ticker.toUpperCase()))]
      // 1D: every holding starts from yesterday's close at one shared moment (US and ASX open at
      // different hours), so the line is the whole of today's move
      const start = Math.min(...held.map((s) => pts(s)[0]?.t ?? Infinity)) - 300
      for (const s of held) {
        const b = bodies.get(s)
        if (!b) continue
        const p = pts(s)
        prices[s] = y === '1d' && b.quote.prevClose && p.length ? [{ t: start, c: b.quote.prevClose }, ...p] : p
      }
      const day = (t: number) => todayPerth(new Date(t * 1000))
      const effLots = y === '1d' || y === '5d' ? lots.map((l) => ({ ...l, date: '0000-01-01' })) : lots // intraday: today's holdings throughout
      const data = portfolioSeries(effLots, prices, fxFor, day)
      if (data.length) lines.push({ id: MINE.id, label: 'Mine', color: MINE.color, data, width: 3, ccy: 'AUD' })
      else mineNote = 'waiting for prices or exchange rates'
    }
    const errs = urls.map((u) => peekApi(u)?.error ?? null).filter(Boolean) as string[]
    // each market's newest price time, as the exchange stamped it (not when we asked), in the order of the lines
    const board = new Map<Market, string | null>()
    for (const l of lines) {
      const m = lineMarket(l.id)
      if (!m) continue
      const at = bodies.get(l.id)?.quote.asOf ?? null
      const had = board.get(m) ?? null
      board.set(m, at && (!had || at > had) ? at : had)
    }
    return { lines, missing, mineNote, intraday, board: [...board].map(([market, asOf]) => ({ market, asOf })), errors: errs, loading: urls.some((u) => !apiData(u)) }
  }, [tick, all, urls, fxUrls, ccys, lots, symbols, withMine, y, range, firstBuy, intraday])
}

/** Stock page price chart + volume. */
export function useStockChart(symbol: string, range: RangeId) {
  const y = range === 'Since buy' ? 'max' : RANGES.find((r) => r.id === range)!.yahoo
  return useApi<ChartBody>(`/api/chart?s=${encodeURIComponent(symbol)}&range=${y}`, y === '1d' ? 60_000 : 15 * 60_000, y === '1d' ? 60_000 : 0)
}
