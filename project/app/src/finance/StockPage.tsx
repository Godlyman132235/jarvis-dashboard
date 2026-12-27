// One company, terminal-style: price + volume, key stats (valuation, trading liquidity,
// balance-sheet liquidity), P/E and liquidity over time, statements, earnings, insiders, filings.
// US companies: SEC EDGAR. ASX and others: price data only, the rest says why it is missing.
import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { useApi, useQuote } from '../lib/live'
import { asOfLabel, compact, displayTicker, full, money, num, pct, RANGES, tone, type RangeId } from '../lib/market'
import { useStore } from '../lib/store'
import { Chart, type Line } from './Chart'
import { useHoldings, useStockChart } from './data'
import { liquidityHistory, peHistory, periods, quarters, REVENUE, STATEMENT, statementTable, stats, type Company } from './fundamentals'
import { buildLiquidityLines, buildPeLines } from './ratioLines'
import { RatioReadout } from './RatioReadout'
import { Box, DelayedPill, ExtPrice, Head, LivePrice, Move, NoData, StalePill } from './ui'
import { BullBearBox, EarningsChip, Headlines, ResearchNumbers, SectorContext, type Dividends } from './analyst'
import { outsideFor, outsideForce, newsForces } from './drivers'
import { FEATURES } from '../edition'
import type { Accounts } from './value'
import { StockEnd } from './view'
import { benchmarkFor, bullBear, median, type Fact } from './bullbear'
import { newsTone, storiesFor } from './headlines'
import { isUSListing } from './stockResearch'
import { useResearch } from './useResearch'
import { useNews } from '../news/data'
import { INDUSTRIES } from '../lib/watchlist'
import { extendedFor, extendedQuote, lineMarket, session } from './session'
import { ShowAllButton, useShowAll } from './ShowAll'
import { filterRows, stockRows, type Group, type LiveRow } from './insiders'
import { GroupTabs, InsiderGaps, InsiderTable } from './InsiderTrades'
import { useInsiders } from './useInsiders'
import { WhatIfs } from './WhatIfs'
import { Widgets } from './widgets/Widgets'
import { AskButton } from '../chat/AskButton'
import { Decisions } from './DecisionJournal'

const isUS = (s: string) => !/\.[A-Z]{1,3}$/.test(s) && !s.startsWith('^') && !s.includes('=')
const usd = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `US$${compact(v)}`)

function Stat({ label, value, sub, title }: { label: string; value: ReactNode; sub?: ReactNode; title?: string }) {
  return (
    <div className="min-w-0 border-b border-rule/60 px-3 py-1.5" title={title}>
      <div className="text-[10.5px] text-faint">{label}</div>
      <div className="num truncate text-[13px] text-ink">{value}</div>
      {sub && <div className="truncate text-[10px] text-faint">{sub}</div>}
    </div>
  )
}

function Ranges({ value, onChange }: { value: RangeId; onChange: (r: RangeId) => void }) {
  return (
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Chart range">
      {RANGES.map((r) => {
        const label = r.id === 'Since buy' ? 'Max' : r.id
        return (
          <button key={r.id} role="radio" aria-checked={value === r.id} onClick={() => onChange(r.id)}
            className={`num rounded-[5px] px-1.5 py-0.5 text-[11px] ${value === r.id ? 'bg-arc/15 text-arc-hot' : 'text-mute hover:text-ink'}`}>{label}</button>
        )
      })}
    </div>
  )
}

export default function StockPage({ symbol, onBack, onOpen }: { symbol: string; onBack: () => void; onOpen: (s: string) => void }) {
  const [range, setRange] = useState<RangeId>('1Y')
  const { quote, error } = useQuote(symbol)
  const mkt = lineMarket(symbol) ? session(lineMarket(symbol)!) : null // open/closed + next open, Perth time
  const ext = extendedFor(symbol) // US shares: overnight, pre-market or after hours
  const chart = useStockChart(symbol, range)
  const sixMonth = useApi<{ points: { t: number; c: number; v: number | null }[] }>(`/api/chart?s=${encodeURIComponent(symbol)}&range=6mo`, 15 * 60_000)
  const fiveYear = useApi<{ points: { t: number; c: number }[] }>(isUS(symbol) ? `/api/chart?s=${encodeURIComponent(symbol)}&range=5y` : null, 60 * 60_000)
  const co = useApi<Company>(isUS(symbol) ? `/api/sec/company?ticker=${encodeURIComponent(symbol)}` : null, 6 * 3600_000)
  const ins = useApi<{ rows: LiveRow[]; cik?: number; read?: number; unread?: number; asOf: string }>(isUS(symbol) ? `/api/sec/insiders?ticker=${encodeURIComponent(symbol)}` : null, 6 * 3600_000)
  const lots = useStore((s) => s.lots).filter((l) => l.ticker.toUpperCase() === symbol)
  const h = useHoldings()
  const myRows = h.rows.filter((r) => r.lot.ticker.toUpperCase() === symbol)

  const lines: Line[] = useMemo(() => {
    const pts = chart.data?.points ?? []
    if (!pts.length) return []
    const up = pts[pts.length - 1].c >= (range === '1D' ? chart.data!.quote.prevClose ?? pts[0].c : pts[0].c)
    return [{ id: symbol, label: displayTicker(symbol), color: up ? '#2BB673' : '#E5484D', data: pts.map((p) => ({ time: p.t, value: p.c })), width: 2 }]
  }, [chart.data, symbol, range])
  const vol = useMemo(() => (chart.data?.points ?? []).filter((p) => p.v !== null).map((p) => ({ time: p.t, value: p.v as number, up: p.c >= p.o })), [chart.data])
  const rangeMove = lines[0]?.data.length ? ((lines[0].data.at(-1)!.value - (range === '1D' ? chart.data!.quote.prevClose ?? lines[0].data[0].value : lines[0].data[0].value)) / (range === '1D' ? chart.data!.quote.prevClose ?? lines[0].data[0].value : lines[0].data[0].value)) * 100 : null

  // trading liquidity: last ~3 months of sessions
  const liq = useMemo(() => {
    const p = (sixMonth.data?.points ?? []).filter((x) => x.v !== null).slice(-63)
    if (p.length < 20) return null
    const avgVol = p.reduce((s, x) => s + (x.v as number), 0) / p.length
    const avgValue = p.reduce((s, x) => s + (x.v as number) * x.c, 0) / p.length
    return { avgVol, avgValue, sessions: p.length }
  }, [sixMonth.data])

  const facts = co.data?.facts
  const st = useMemo(() => (facts ? stats(facts, quote?.currency === 'USD' ? quote.price : null) : null), [facts, quote?.price, quote?.currency])
  const peLines: Line[] = useMemo(() => (facts && fiveYear.data ? buildPeLines(peHistory(facts, fiveYear.data.points)) : []), [facts, fiveYear.data])
  const liqLines: Line[] = useMemo(() => (facts ? buildLiquidityLines(liquidityHistory(facts), Date.now()) : []), [facts])
  const [peT, setPeT] = useState<number | null>(null) // date under the crosshair on each ratio chart
  const [liqT, setLiqT] = useState<number | null>(null)
  const table = useMemo(() => (facts ? statementTable(facts) : null), [facts])
  const qtrs = useMemo(() => {
    if (!facts) return []
    const eps = quarters(periods(facts, ['EarningsPerShareDiluted'], 'USD/shares'))
    const rev = quarters(periods(facts, REVENUE, 'USD'))
    return eps.slice(-8).map((e) => {
      const r = rev.find((x) => x.end === e.end)
      const prior = eps.find((x) => Math.abs(Date.parse(x.end) - (Date.parse(e.end) - 365 * 86400000)) < 10 * 86400000)
      return { end: e.end, eps: e.val, derived: e.derived, rev: r?.val ?? null, yoy: prior && prior.val !== 0 ? ((e.val - prior.val) / Math.abs(prior.val)) * 100 : null, filed: e.filed }
    }).reverse()
  }, [facts])
  const insiders = ins.data?.rows ?? []
  // politicians + company insiders: the live SEC list, plus the shared lists the Portfolio page shows
  const shared = useInsiders()
  const [who, setWho] = useState<Group | 'all'>('all')
  const cik = ins.data?.cik ?? (co.data ? Number(co.data.cik) : null)
  const traders = useMemo(() => (isUS(symbol) ? stockRows({ ticker: symbol, cik, live: ins.data?.rows ?? [], company: shared.company.rows, politicians: shared.politicians.rows }) : []), [symbol, cik, ins.data, shared.company.rows, shared.politicians.rows])
  const picked = useMemo(() => filterRows(traders, { group: who, side: 'all', q: '', only: null }), [traders, who])
  const insiderRows = useShowAll(picked, 8, `${symbol}|${who}`)
  const filingRows = useShowAll((co.data?.filings ?? []).filter((f) => f.form !== '4').slice(0, 14), 8, symbol)
  const open = insiders.filter((r) => r.code === 'P' || r.code === 'S')
  const buys = open.filter((r) => r.code === 'P')
  const sells = open.filter((r) => r.code === 'S')
  const value = (rs: LiveRow[]) => rs.reduce((s, r) => s + (r.shares && r.price ? r.shares * r.price : 0), 0)
  const secWhy = isUS(symbol) ? co.error ?? null : symbol.endsWith('.AX') ? 'not available free for ASX' : 'not an SEC filer'
  const sec = (fresh: ReactNode) => (facts ? fresh : co.loading ? <span className="ghost inline-block h-3 w-24" /> : <NoData reason={secWhy ?? 'no SEC data'} />)
  const asOfSec = co.data ? `SEC EDGAR · fetched ${asOfLabel(co.data.asOf)}` : undefined

  // ---------- analyst sections (Step 6) ----------
  const research = useResearch()
  const rn = research.file?.names[symbol]
  const ov = rn?.overview
  const avWhy = !isUSListing(symbol) ? (symbol.endsWith('.AX') ? 'not available free for ASX' : 'Alpha Vantage covers US listings only') : research.error ?? (research.file ? 'research job has not fetched this name yet' : research.loading ? 'loading' : 'research job has not run yet')
  const div = useApi<Dividends>(`/api/dividends?s=${encodeURIComponent(symbol)}`, 6 * 3600_000)
  const year = useApi<{ points: { t: number; c: number }[] }>(`/api/chart?s=${encodeURIComponent(symbol)}&range=1y`, 60 * 60_000)
  const watch = useStore((s) => s.watch)
  const me = watch.find((w) => w.ticker?.toUpperCase() === symbol)
  const bench = benchmarkFor(symbol, me?.industry ?? null, ov?.sector ?? null)
  const benchYear = useApi<{ points: { t: number; c: number }[] }>(`/api/chart?s=${encodeURIComponent(bench.symbol)}&range=1y`, 60 * 60_000)
  const move = (pts?: { c: number }[]) => (pts && pts.length > 1 && pts[0].c > 0 ? (pts.at(-1)!.c / pts[0].c - 1) * 100 : null)
  const move1y = move(year.data?.points)
  const benchMove = move(benchYear.data?.points)
  const peers = me ? watch.filter((w) => w.industry === me.industry && w.listed && w.ticker && w.ticker.toUpperCase() !== symbol).map((w) => ({ t: w.ticker!.toUpperCase(), name: w.name })).slice(0, 8) : []
  const news = useNews()
  const mine = useMemo(() => storiesFor(news.stories, { ticker: symbol }), [news.stories, symbol])
  const toneNow = useMemo(() => newsTone(storiesFor(news.stories, { ticker: symbol }, 50), new Date()), [news.stories, symbol])
  const sectorLine = [me ? `Watchlist industry: ${INDUSTRIES.find((i) => i.id === me.industry)?.label}` : null, ov?.sector ? `Sector: ${ov.sector}${ov.industry ? ` · ${ov.industry}` : ''} (Alpha Vantage)` : null].filter(Boolean).join(' · ') || null
  const peMed = useMemo(() => {
    if (!facts || !fiveYear.data) return null
    const h5 = peHistory(facts, fiveYear.data.points).filter((x) => x.pe !== null && x.pe > 0)
    const m = median(h5.map((x) => x.pe!))
    return m !== null && h5.length >= 8 ? { value: m, source: 'Yahoo weekly closes ÷ SEC EPS', asOf: h5.at(-1)!.end } : null
  }, [facts, fiveYear.data])
  const divChange = useMemo(() => {
    const pays = div.data?.payments ?? []
    const now = Date.now()
    const sum = (a: number, b: number) => pays.filter((p) => { const t = Date.parse(p.date); return t > now - b * 86400000 && t <= now - a * 86400000 }).reduce((x, p) => x + p.amount, 0)
    const last = sum(0, 365), prev = sum(365, 730)
    return prev > 0 && div.data ? { value: (last / prev - 1) * 100, source: 'Yahoo dividend history', asOf: div.data.asOf } : null
  }, [div.data])
  // what its business hangs on outside the company (at most two prices), and themes in its headlines
  const outside = useMemo(() => outsideFor(symbol, me?.industry ?? null, ov?.sector ?? null, `${ov?.industry ?? ''} ${me?.source ?? ''}`), [symbol, me?.industry, me?.source, ov?.sector, ov?.industry])
  const outsideUrl = (i: number) => (outside[i] ? `/api/chart?s=${encodeURIComponent(outside[i].symbol)}&range=6mo` : null)
  const out0 = useApi<{ points: { t: number; c: number }[] }>(outsideUrl(0), 60 * 60_000)
  const out1 = useApi<{ points: { t: number; c: number }[] }>(outsideUrl(1), 60 * 60_000)
  const forces = useMemo(() => {
    const now = new Date()
    return [...outside.map((d, i) => outsideForce(d, [out0, out1][i].data?.points, now)).filter((f) => f !== null), ...newsForces(storiesFor(news.stories, { ticker: symbol }, 50), { symbol, name: quote?.name ?? ov?.name ?? null }, news.outlets, now)]
  }, [outside, out0.data, out1.data, news.stories, news.outlets, symbol, quote?.name, ov?.name])
  // no SEC reports outside the US: the last full year of Yahoo's accounts instead
  const accountsUrl = isUS(symbol) || quote?.type !== 'EQUITY' ? null : `/api/accounts?s=${encodeURIComponent(symbol)}`
  const acc = useApi<Accounts>(accountsUrl, 24 * 3600_000)
  const yearly = useMemo(() => {
    const [b, y] = (acc.data?.years ?? []).slice(-2)
    if (!y) return null
    const grew = (now?: number, then?: number) => (now !== undefined && then !== undefined && then > 0 ? (now / then - 1) * 100 : null)
    return {
      asOf: y.year, revenue: grew(y.sales, b.sales), earnings: grew(y.netIncome, b.netIncome),
      margin: y.netIncome !== undefined && (y.sales ?? 0) > 0 ? (y.netIncome / y.sales!) * 100 : null,
      debt: y.totalDebt !== undefined && (y.equity ?? 0) > 0 ? y.totalDebt / y.equity! : null,
    }
  }, [acc.data])
  const bank = me?.industry === 'banking-fintech' || /financ|bank/i.test(ov?.sector ?? '')
  const cases = useMemo(() => {
    const f = (v: number | null | undefined, source: string, asOf: string | null | undefined): Fact | null => (v === null || v === undefined || !Number.isFinite(v) || !asOf ? null : { value: v, source, asOf })
    const avAt = ov?.latestQuarter ?? ov?.fetched
    const yq = quote ? `Yahoo Finance` : ''
    const ya = (v: number | null | undefined) => f(v, 'Yahoo yearly accounts', yearly?.asOf)
    return bullBear({
      currency: quote?.currency ?? null,
      price: f(quote?.price, yq, quote?.asOf),
      growthOver: yearly ? 'the year before' : undefined,
      revenueGrowth: yearly ? ya(yearly.revenue) : f(ov?.revenueGrowthYoY != null ? ov.revenueGrowthYoY * 100 : null, 'Alpha Vantage (latest quarter vs a year ago)', avAt),
      earningsGrowth: yearly ? ya(yearly.earnings) : f(ov?.earningsGrowthYoY != null ? ov.earningsGrowthYoY * 100 : qtrs[0]?.yoy ?? null, ov?.earningsGrowthYoY != null ? 'Alpha Vantage (latest quarter vs a year ago)' : 'SEC 10-Q diluted EPS', ov?.earningsGrowthYoY != null ? avAt : qtrs[0]?.end),
      pe: f(st?.pe ?? null, 'Yahoo price ÷ SEC EPS', st?.ttmEps?.end),
      peMedian5y: peMed,
      target: quote?.currency === 'USD' ? f(ov?.targetPrice, 'Alpha Vantage analysts’ average', ov?.fetched) : null,
      high52: f(quote?.high52, yq, quote?.asOf),
      low52: f(quote?.low52, yq, quote?.asOf),
      move1y: f(move1y, 'Yahoo 1-year closes', quote?.asOf ?? null),
      sectorMove1y: benchMove !== null ? { value: benchMove, source: 'Yahoo 1-year closes', asOf: quote?.asOf ?? new Date().toISOString(), label: bench.label } : null,
      netMargin: yearly ? ya(yearly.margin) : f(st?.netMargin?.val ?? (ov?.profitMargin != null ? ov.profitMargin * 100 : null), st?.netMargin ? 'SEC 10-K/10-Q' : 'Alpha Vantage', st?.netMargin?.end ?? avAt),
      debtToEquity: yearly ? ya(yearly.debt) : f(st?.debtToEquity?.val, 'SEC balance sheet', st?.debtToEquity?.end),
      currentRatio: f(st?.current?.val, 'SEC balance sheet', st?.current?.end),
      dividendChange: divChange,
      dividendYield: null,
      beta: f(ov?.beta, 'Alpha Vantage', ov?.fetched),
      newsSentiment: toneNow ? { value: toneNow.value, stories: toneNow.stories, source: 'Alpha Vantage news scores', asOf: toneNow.asOf } : null,
      insiderBuys: ins.data ? { value: value(buys), source: 'SEC Form 4', asOf: ins.data.asOf } : null,
      insiderSells: ins.data ? { value: value(sells), source: 'SEC Form 4', asOf: ins.data.asOf } : null,
      bank,
    })
  }, [quote?.price, quote?.asOf, ov, st, peMed, move1y, benchMove, divChange, toneNow, ins.data, qtrs, bank, yearly])
  const arrived = (a: { data: unknown; error: string | null }, asked = true) => !asked || a.data !== null || a.error !== null
  const settled = (quote !== null || !!error) && (research.file !== null || !!research.error) && [year, benchYear, div].every((a) => arrived(a)) &&
    [co, ins, fiveYear].every((a) => arrived(a, isUS(symbol))) && arrived(out0, outside.length > 0) && arrived(out1, outside.length > 1) && arrived(acc, !!accountsUrl)

  return (
    <div className="flex flex-col gap-3">
      {/* header */}
      <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
        <button className="btn btn-quiet min-h-8! text-[12.5px]" onClick={onBack} title="Esc">← Portfolio</button>
        <AskButton make={(a) => a.aboutShare(symbol)} about={displayTicker(symbol)} />
        {(isUSListing(symbol) || symbol.endsWith('.AX')) && (!quote || quote.type === 'EQUITY') && (
          <button className="btn min-h-8! text-[12.5px]" onClick={() => onOpen(`preview:${symbol}`)}>Earnings preview</button>
        )}
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h3 className="m-0 font-sans text-[24px] leading-none font-semibold tracking-[-0.02em]">{displayTicker(symbol)}</h3>
            <span className="truncate text-[14px] text-mute">{quote?.name ?? co.data?.name ?? ''}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-faint">
            <span>{quote?.exchange ?? ''}{ov?.sector ? ` · ${ov.sector}` : co.data?.sic ? ` · ${co.data.sic} (SEC industry code)` : ''}</span>
            <EarningsChip e={rn?.earnings} />
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-baseline justify-end gap-x-3">
          {quote ? (
            <>
              <LivePrice q={quote} className="text-[26px] leading-none font-medium" />
              <span className="num text-[12px] text-faint">{quote.currency}</span>
              <span className={`num text-[14px] ${tone(quote.change)}`}>{quote.change !== null ? `${quote.change > 0 ? '+' : quote.change < 0 ? '−' : ''}${Math.abs(quote.change).toFixed(2)}` : ''}</span>
              <Move value={quote.changePct} className="text-[14px]" />
              {quote.delayed && <DelayedPill />}
              {quote.stale && <StalePill at={quote.asOf} />}
              {extendedQuote(quote) ? <ExtPrice q={quote} className="text-[14px]" /> : ext && !quote.stale && <span className="text-[11.5px] text-faint">no {ext} price</span>}
            </>
          ) : error ? <NoData reason={error} /> : <span className="ghost h-6 w-40" />}
        </div>
      </div>
      {quote && <p className="-mt-1 m-0 text-right text-[10.5px] text-faint">{quote.source}, last trade {asOfLabel(quote.asOf)}{mkt ? ` · ${mkt.open ? `${mkt.market} open` : ext ? mkt.text.replace(/^.*? · opens/, `US ${ext} trading${extendedQuote(quote) ? `, checked ${asOfLabel(quote.fetched)}` : ''} · main session opens`) : mkt.text}` : ''}</p>}

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* price chart */}
        <Box label="Price chart" className="flex flex-col">
          <Head title="Price" source={rangeMove !== null ? <span>Range change <Move value={rangeMove} /></span> : 'Yahoo Finance'}>
            <Ranges value={range} onChange={setRange} />
          </Head>
          <div className="relative px-1">
            <Chart lines={lines} mode="price" volume={vol} height={360} intraday={range === '1D' || range === '5D'} />
            {!lines.length && <div className="absolute inset-0 grid place-items-center">{chart.error ? <NoData reason={chart.error} /> : <span className="ghost h-3 w-40" />}</div>}
          </div>
        </Box>

        {/* key stats */}
        <Box label="Key stats">
          <Head title="Key stats" source={asOfSec ?? (quote ? `Yahoo Finance · ${asOfLabel(quote.asOf)}` : undefined)} />
          <div className="grid grid-cols-2">
            <Stat label="Day range" value={quote?.dayLow != null && quote.dayHigh != null ? `${num(quote.dayLow)} – ${num(quote.dayHigh)}` : '—'} sub="Yahoo Finance" />
            <Stat label="52-week range" value={quote?.low52 != null && quote.high52 != null ? `${num(quote.low52)} – ${num(quote.high52)}` : '—'} sub="Yahoo Finance" />
            <Stat label="Volume today" value={quote?.volume != null ? compact(quote.volume) : '—'} title={quote?.volume != null ? full(quote.volume) : undefined} sub="shares" />
            <Stat label="Avg daily volume" value={liq ? compact(liq.avgVol) : '—'} sub={liq ? `last ${liq.sessions} sessions` : 'needs 20+ sessions'} />
            <Stat label="Avg daily value traded" value={liq ? `${quote?.currency === 'AUD' ? 'A$' : quote?.currency === 'USD' ? 'US$' : ''}${compact(liq.avgValue)}` : '—'} sub="trading liquidity: volume × close" />
            <Stat label="Market cap" value={sec(st?.marketCap ? usd(st.marketCap.val) : <NoData reason="no recent share count on the SEC cover page" />)} sub={st?.marketCap ? `price × ${compact(st.marketCap.shares)} shares (${st.marketCap.sharesAsOf})` : undefined} />
            <Stat label="P/E (trailing 12 months)" value={sec(st?.pe != null ? `${st.pe.toFixed(1)}×` : <NoData reason={st?.peNote ?? 'no EPS in filings'} />)} sub={st?.ttmEps ? `price ÷ EPS US$${st.ttmEps.val.toFixed(2)} (to ${st.ttmEps.end})` : undefined} />
            <Stat label="Price / sales" value={sec(st?.ps != null ? `${st.ps.toFixed(1)}×` : '—')} sub={st?.ttmRevenue ? `revenue ${usd(st.ttmRevenue.val)} (12 m to ${st.ttmRevenue.end})` : undefined} />
            <Stat label="Net margin" value={sec(st?.netMargin ? pct(st.netMargin.val, 1).replace('+', '') : '—')} sub={st?.netMargin ? `12 months to ${st.netMargin.end}` : undefined} />
            <Stat label="Debt / equity" value={sec(st?.debtToEquity ? `${st.debtToEquity.val.toFixed(2)}×` : '—')} sub={st?.debtToEquity ? `long-term debt, ${st.debtToEquity.end}` : undefined} />
            <Stat label="Current ratio" value={sec(st?.current ? `${st.current.val.toFixed(2)}×` : <NoData reason="current assets not reported (common for banks)" />)} sub={st?.current ? `current assets ÷ current liabilities, ${st.current.end}` : undefined} />
            <Stat label="Quick ratio" value={sec(st?.quick ? `${st.quick.val.toFixed(2)}×` : <NoData reason="needs inventory and current assets" />)} sub={st?.quick ? `(current assets − inventory) ÷ current liabilities` : undefined} />
          </div>
        </Box>
      </div>

      <Widgets ticker={symbol} onOpen={onOpen} />
      {FEATURES.pinned && <Decisions key={`decisions ${symbol}`} ticker={symbol} quote={quote} />}
      <WhatIfs key={symbol} symbol={symbol} />

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <ResearchNumbers symbol={symbol} r={rn} why={avWhy} div={div} price={quote?.price ?? null} currency={quote?.currency ?? null} />
        <SectorContext symbol={symbol} bench={bench} sectorLine={sectorLine} move1y={move1y} benchMove={benchMove} benchAsOf={quote?.asOf ?? null} benchLoading={!benchYear.data && !benchYear.error}
          peers={peers} peOf={(t) => research.file?.names[t]?.overview?.peTrailing ?? null} onOpen={onOpen} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Headlines stories={mine} outlets={news.outlets} builtAt={news.meta?.built ?? null} error={news.error} />
        <div className="flex min-w-0 flex-col gap-3">
          <Box label="Filings">
            <Head title="Latest filings" source="SEC EDGAR" />
            {co.data ? (
              <>
                <ul className="m-0 p-0">
                  {filingRows.shown.map((f) => (
                    <li key={f.url} className="flex list-none items-center gap-3 border-b border-rule/50 px-3 py-1 text-[12px]">
                      <span className="num w-20 text-mute">{f.date}</span>
                      <span className="num w-16 font-semibold text-ink">{f.form}</span>
                      <a className="min-w-0 flex-1 truncate text-mute hover:text-arc-hot" href={f.url} target="_blank" rel="noreferrer">{f.desc ?? f.form}{f.report ? ` · period ${f.report}` : ''}</a>
                    </li>
                  ))}
                </ul>
                <ShowAllButton list={filingRows} />
              </>
            ) : <div className="p-3">{sec(null)}</div>}
          </Box>
          <Box label="Supply chain">
            <Head title="Supply chain · partial, from filings" />
            <div className="space-y-2 p-3 text-[12.5px]">
              <NoData reason="reading customers, suppliers and concentration from the 10-K text is not built yet" />
              {co.data?.filings.find((f) => f.form === '10-K') && (
                <p className="m-0 text-[12px] text-mute">Until then, the latest annual report lists them under “Customers” and “Concentration”:{' '}
                  <a className="text-arc-hot hover:underline" href={co.data.filings.find((f) => f.form === '10-K')!.url} target="_blank" rel="noreferrer">open the 10-K</a>.
                </p>
              )}
            </div>
          </Box>
        </div>
      </div>

      {myRows.length > 0 && (
        <Box label="Your lots">
          <Head title={`Your lots · ${lots.length}`} source="Cost at the buy-date rate, value at today’s rate (incl. currency moves)" />
          <div className="scroll-quiet overflow-x-auto">
            <table className="num w-full min-w-[560px] border-collapse text-[12.5px]">
              <thead><tr className="border-b border-rule text-[10.5px] text-faint">{['Bought', 'Units', 'Paid', 'Cost', 'Value', 'Gain', 'Gain A$', 'Gain % A$'].map((x, i) => <th key={x} scope="col" className={`px-2 py-1.5 font-medium ${i ? 'text-right' : 'pl-3 text-left'}`}>{x}</th>)}</tr></thead>
              <tbody>
                {myRows.map((r) => (
                  <tr key={r.lot.id} className="border-b border-rule/60">
                    <td className="py-1.5 pl-3 text-left text-mute">{r.lot.date}</td>
                    <td className="px-2 text-right">{r.lot.units}</td>
                    <td className="px-2 text-right">{money(Math.round(r.lot.price * 100), r.lot.currency)}</td>
                    <td className="px-2 text-right">{money(r.cost, r.lot.currency)}</td>
                    <td className="px-2 text-right">{r.value !== null ? money(r.value, r.lot.currency) : '—'}</td>
                    <td className={`px-2 text-right ${tone(r.gain)}`}>{r.gain !== null ? `${money(r.gain, r.lot.currency, true)} (${pct(r.pct)})` : r.missing}</td>
                    <td className={`px-2 text-right ${tone(r.gainAud)}`}>{r.gainAud !== null ? money(r.gainAud, 'AUD', true) : '—'}</td>
                    <td className="px-2 text-right"><Move value={r.pctAud} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Box>
      )}

      {/* valuation and liquidity over time */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Box label="P/E over time">
          <Head title="P/E over 5 years" source="Weekly close (Yahoo) ÷ trailing-12-month diluted EPS (SEC), at each quarter end" />
          <RatioReadout lines={peLines} time={peT} />
          <div className="relative px-1">
            <Chart lines={peLines} mode="ratio" height={200} onHover={setPeT} guideLabels={false} />
            {!peLines.length && <div className="absolute inset-0 grid place-items-center">{sec(<NoData reason="no positive earnings in this window" />)}</div>}
          </div>
        </Box>
        <Box label="Liquidity over time">
          <Head title="Liquidity: current and quick ratio" source="SEC balance sheets, each quarter" />
          <RatioReadout lines={liqLines} time={liqT} />
          <div className="relative px-1">
            <Chart lines={liqLines} mode="ratio" height={200} onHover={setLiqT} guideLabels={false} />
            {!liqLines.length && <div className="absolute inset-0 grid place-items-center">{sec(<NoData reason="current assets and liabilities not reported (common for banks)" />)}</div>}
          </div>
          <p className="m-0 px-3 pb-2 text-[11px] text-faint">Above 1× means short-term assets cover short-term bills. Quick ratio leaves out inventory.</p>
        </Box>
      </div>

      {/* statements */}
      <Box label="Financial statements" className={co.loading && !facts ? 'min-h-[640px]' : ''}>
        <Head title="Financial statements · 5 fiscal years" source={table?.years.length ? `SEC EDGAR 10-K · last filed ${table.years.at(-1)!.filed}` : 'SEC EDGAR'} />
        {table?.years.length ? (
          <div className="scroll-quiet overflow-x-auto">
            <table className="num w-full min-w-[640px] border-collapse text-[12.5px]">
              <thead className="sticky top-0 bg-[#08111a]">
                <tr className="border-b border-rule text-[10.5px] text-faint">
                  <th scope="col" className="py-1.5 pl-3 text-left font-medium">US$ · fiscal year to</th>
                  {table.years.map((y) => <th key={y.end} scope="col" className="px-2 text-right font-medium" title={`10-K filed ${y.filed}`}>{y.end}</th>)}
                </tr>
              </thead>
              <tbody>
                {[...STATEMENT, { section: 'Derived', rows: [{ label: 'Free cash flow' }] }].map((grp) => (
                  <Fragment key={grp.section}>
                    <tr><td colSpan={table.years.length + 1} className="pt-2 pb-0.5 pl-3 font-sans text-[10.5px] font-semibold tracking-[0.06em] text-mute uppercase">{grp.section === 'Derived' ? 'Free cash flow = operating cash flow − capital spending' : grp.section}</td></tr>
                    {grp.rows.map((r) => (
                      <tr key={r.label} className="border-b border-rule/50 hover:bg-white/[0.03]">
                        <td className="py-1 pl-3 text-left font-sans text-mute">{r.label}</td>
                        {table.values[r.label].map((v, i) => (
                          <td key={i} className={`px-2 text-right ${v !== null && v < 0 ? 'text-down' : ''}`} title={v !== null ? full(v) : 'not reported in this 10-K'}>
                            {v === null ? <span className="text-faint">—</span> : r.label === 'Diluted EPS' ? num(v) : compact(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-3">{sec(<NoData reason="no annual figures in filings" />)}</div>
        )}
      </Box>

      <div className="grid gap-3 lg:grid-cols-2">
        {/* earnings */}
        <Box label="Earnings">
          <Head title="Earnings · last 8 quarters" source="SEC 10-Q / 10-K (Q4 = full year − Q1–Q3)" />
          {qtrs.length ? (
            <table className="num w-full border-collapse text-[12.5px]">
              <thead><tr className="border-b border-rule text-[10.5px] text-faint"><th scope="col" className="py-1.5 pl-3 text-left font-medium">Quarter to</th><th scope="col" className="px-2 text-right font-medium">Diluted EPS</th><th scope="col" className="px-2 text-right font-medium">vs year ago</th><th scope="col" className="px-2 text-right font-medium">Revenue</th><th scope="col" className="pr-3 pl-2 text-right font-medium">Estimate</th></tr></thead>
              <tbody>
                {qtrs.map((q) => (
                  <tr key={q.end} className="border-b border-rule/50">
                    <td className="py-1 pl-3 text-left text-mute">{q.end}{q.derived ? <span className="text-faint" title="Worked out as the full year minus the first three quarters"> *</span> : ''}</td>
                    <td className={`px-2 text-right ${q.eps < 0 ? 'text-down' : ''}`}>{num(q.eps)}</td>
                    <td className="px-2 text-right"><Move value={q.yoy} /></td>
                    <td className="px-2 text-right">{q.rev !== null ? compact(q.rev) : '—'}</td>
                    <td className="pr-3 pl-2 text-right"><NoData reason="estimates" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <div className="p-3">{sec(<NoData reason="no quarterly EPS in filings" />)}</div>}
          <p className="m-0 px-3 py-2 text-[11px] text-faint">[NO DATA: analyst estimates and the next earnings date need a free Alpha Vantage key, not added yet]</p>
        </Box>

        {/* insiders */}
        <Box label="Insider trades">
          <Head title="Insider trades · politicians and company insiders" source={`SEC Form 4 + US House Clerk${ins.data ? ` · fetched ${asOfLabel(ins.data.asOf)}` : ''}`} />
          {traders.length ? (
            <>
              <div className="space-y-1.5 border-b border-rule px-3 py-1.5 text-[11.5px] text-mute">
                <GroupTabs rows={traders} value={who} onChange={setWho} />
                {ins.data && (
                  <p className="m-0">
                    Company insiders, last {ins.data.read ?? 15} reports, open market: <span className="text-up">{buys.length} buys{value(buys) ? ` (US$${compact(value(buys))})` : ''}</span> · <span className="text-down">{sells.length} sales{value(sells) ? ` (US$${compact(value(sells))})` : ''}</span>. Awards and tax withholding are not trades by choice.
                  </p>
                )}
              </div>
              {picked.length ? <InsiderTable rows={insiderRows.shown} held /> : <p className="m-0 px-3 py-3 text-[13px] text-faint">Nobody in this group has reported a trade here.</p>}
              <ShowAllButton list={insiderRows} />
            </>
          ) : <div className="p-3">{!isUS(symbol) ? <NoData reason={secWhy ?? 'not an SEC filer'} /> : ins.loading || shared.loading ? <span className="ghost inline-block h-3 w-32" /> : <NoData reason={ins.error ?? 'no insider or politician trades on file'} />}</div>}
          {isUS(symbol) && (
            <div className="space-y-1 border-t border-rule px-3 py-2 text-[11px] text-faint">
              {traders.length > 0 && ins.error && <p className="m-0">[NO DATA: live SEC reports: {ins.error}]</p>}
              {!!ins.data?.unread && <p className="m-0">[NO DATA: {ins.data.unread} of the last {ins.data.unread + (ins.data.read ?? 0)} SEC reports could not be read just now]</p>}
              <InsiderGaps s={shared} group="politician" />
              <p className="m-0">Politicians: US House members, last 12 months, as dollar ranges. No US Senate data.</p>
            </div>
          )}
          {!FEATURES.view && <p className="m-0 border-t border-rule px-3 py-2 text-[11px] text-faint">[NO DATA: what big managers hold (SEC 13F) is not part of this app]</p>}
        </Box>
      </div>

      {/* both cases, then what big investors think, then his limits and the view: last on purpose (00-core B1.1) */}
      <BullBearBox symbol={symbol} name={quote?.name ?? ov?.name ?? null} bull={cases.bull} bear={cases.bear} skipped={cases.skipped} forces={forces} />
      {FEATURES.view && <StockEnd symbol={symbol} name={quote?.name ?? null} type={quote?.type ?? null} cases={cases} forces={forces} bank={bank} ready={settled} />}
    </div>
  )
}
