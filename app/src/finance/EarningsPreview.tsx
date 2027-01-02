// Earnings preview page for one company (J19), opened from its stock page or from "Coming up". It gathers what
// preview.ts needs through the app's own calls and shows it; the sums and the words are there.
import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { useApi, useQuote } from '../lib/live'
import { displayTicker } from '../lib/market'
import { todayPerth } from '../lib/dates'
import { useStore } from '../lib/store'
import { outsideFor, outsideForce } from './drivers'
import type { Company } from './fundamentals'
import type { HistoryAnswer } from './maths'
import { asxPreview, ASX_SAVED, usPreview, type Figure, type Preview } from './preview'
import { prepare } from './risk'
import { isUSListing } from './stockResearch'
import { Box, Footer, Head, NoData } from './ui'
import { useResearch } from './useResearch'
import type { Accounts } from './value'
import type { ReportsAnswer } from './widgets/useTrend'

const HOUR = 3600_000
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** "source · date", linked when the source has a page. */
function Source({ source, date, url }: { source: string; date: string; url?: string }) {
  const text = `${source} ${day(date)}`
  return <div className="text-[10.5px] text-faint">{url ? <a className="underline decoration-rule-2 underline-offset-2 hover:text-arc-hot" href={url} target="_blank" rel="noreferrer">{text}</a> : text}</div>
}

function Figures({ figures }: { figures: Figure[] }) {
  return (
    <ul className="m-0 grid list-none p-0 sm:grid-cols-2">
      {figures.map((f) => (
        <li key={f.label} className="min-w-0 border-b border-rule/60 px-3 py-2">
          <div className="text-[11px] text-mute">{f.label}</div>
          {f.value === null ? <NoData reason={f.why ?? 'not available'} /> : (
            <>
              <div className="num text-[14px] text-ink">{f.value}</div>
              {f.note && <div className="text-[11.5px] text-mute">{f.note}</div>}
              <Source source={f.source} date={f.date} url={f.url} />
            </>
          )}
        </li>
      ))}
    </ul>
  )
}

const Why = ({ children }: { children: string }) => <div className="px-3 py-2"><NoData reason={children} /></div>

function View({ p, loading }: { p: Preview; loading: boolean }): ReactNode {
  return (
    <>
      <div className="grid gap-3 lg:grid-cols-2">
        <Box label="What is expected">
          <Head title="What is expected" />
          <Figures figures={[p.due, ...p.expected]} />
        </Box>
        <Box label="Three things to watch">
          <Head title="Three things to watch" />
          {p.watch.length ? (
            <ol className="m-0 list-none p-0">
              {p.watch.map((w, i) => (
                <li key={w.title} className="grid grid-cols-[1.25rem_minmax(0,1fr)] border-b border-rule/60 px-3 py-2 last:border-b-0">
                  <span className="num text-[13px] text-arc-hot">{i + 1}</span>
                  <div>
                    <div className="text-[13px] font-semibold text-ink">{w.title}</div>
                    <div className="text-[12.5px] leading-snug text-mute">{w.text}</div>
                    <Source source={w.source} date={w.date} />
                  </div>
                </li>
              ))}
            </ol>
          ) : <Why>{loading ? 'still loading' : 'no figures to build them from'}</Why>}
        </Box>
      </div>

      <Box label="Compare with">
        <Head title={p.compare.title} />
        {p.compare.figures.length > 0 && <Figures figures={p.compare.figures} />}
        {p.compare.why && <Why>{p.compare.why}</Why>}
      </Box>

      <Box label="How the last results went">
        <Head title="How the last results went" />
        {p.past.rows.map((r) => (
          <div key={r.period} className="border-b border-rule/60 px-3 py-2 last:border-b-0">
            <div className="text-[12.5px] font-semibold text-ink">{r.period}</div>
            <dl className="m-0 mt-1 grid grid-cols-2 gap-x-3 gap-y-1 sm:grid-cols-4 lg:grid-cols-5">
              {p.past.columns.map((c, i) => r.cells[i] !== null && r.cells[i] !== undefined && (
                <div key={i}>
                  <dt className="text-[10.5px] text-faint">{c}</dt>
                  <dd className="num m-0 text-[12.5px] text-ink">{r.cells[i]}</dd>
                </div>
              ))}
            </dl>
            <Source source={r.source} date={r.date} url={r.url} />
          </div>
        ))}
        {p.past.why && <Why>{p.past.why}</Why>}
      </Box>

      <Box label="The usual move">
        <Head title="The usual move" source="How far the price moved, not which way it will" />
        {p.move.figures.length > 0 && <Figures figures={p.move.figures} />}
        {p.move.why && <Why>{p.move.why}</Why>}
        {p.move.days.length > 0 && (
          <ul className="num m-0 grid list-none grid-cols-2 gap-x-3 p-0 px-3 py-2 text-[12px] sm:grid-cols-4">
            {p.move.days.map((m) => (
              <li key={m.date} className="flex justify-between gap-2 py-0.5">
                <span className="text-mute">{day(m.date)}</span>
                <span className={m.move > 0 ? 'text-up' : m.move < 0 ? 'text-down' : 'text-mute'}>{m.move > 0 ? '▲ +' : m.move < 0 ? '▼ −' : ''}{Math.abs(m.move * 100).toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        )}
      </Box>
    </>
  )
}

export default function EarningsPreview({ symbol, onBack }: { symbol: string; onBack: () => void }) {
  const asx = symbol.endsWith('.AX')
  const us = !asx && isUSListing(symbol)
  const t = encodeURIComponent(symbol)
  const { quote } = useQuote(symbol)
  const research = useResearch()
  const rn = research.file?.names[symbol]
  const co = useApi<Company>(us ? `/api/sec/company?ticker=${t}` : null, 6 * HOUR)
  const reports = useApi<ReportsAnswer>(us ? `/api/sec/results?ticker=${t}` : null, 6 * HOUR)
  const acc = useApi<Accounts>(asx ? `/api/accounts?s=${t}` : null, 24 * HOUR)
  const history = useApi<HistoryAnswer>(us || asx ? `/api/history?s=${t}` : null, HOUR)
  const me = useStore((s) => s.watch).find((w) => w.ticker?.toUpperCase() === symbol)
  const sector = rn?.overview?.sector ?? null
  const outside = useMemo(() => outsideFor(symbol, me?.industry ?? null, sector, `${rn?.overview?.industry ?? ''} ${me?.source ?? ''}`), [symbol, me?.industry, me?.source, sector, rn?.overview?.industry])
  const outsideUrl = (i: number) => (outside[i] ? `/api/chart?s=${encodeURIComponent(outside[i].symbol)}&range=6mo` : null)
  const out0 = useApi<{ points: { t: number; c: number }[] }>(outsideUrl(0), HOUR)
  const out1 = useApi<{ points: { t: number; c: number }[] }>(outsideUrl(1), HOUR)

  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    top.current?.scrollIntoView({ block: 'nearest' }) // braces: Chrome returns a promise, which React would call as a clean-up
  }, [symbol])

  const days = useMemo(() => (history.data ? prepare(history.data, null).days : []), [history.data])
  const today = todayPerth()
  const pricesTo = days.at(-1)?.date ?? null
  const forces = outside.map((d, i) => outsideForce(d, [out0, out1][i].data?.points, new Date())).filter((f) => f !== null)
  const preview = us
    ? usPreview({
        today, research: rn, days, pricesTo, outside: forces,
        researchWhy: research.error ?? (research.file ? 'the research job has not fetched this name (it covers what you hold or watch)' : 'research job has not run yet'),
        facts: co.data?.facts ?? null, factsWhy: co.error ?? 'SEC filings still loading',
        reports: reports.data?.reports ?? [], reportsWhy: reports.error ?? (reports.data ? 'no results reports (8-K, item 2.02) in its SEC filings' : 'SEC report dates still loading'),
      })
    : asx
      ? asxPreview({ today, company: ASX_SAVED.companies[symbol], accounts: acc.data, accountsWhy: acc.error ?? 'yearly accounts still loading', days, pricesTo, outside: forces })
      : null
  const loading = co.loading || acc.loading || history.loading

  return (
    <div ref={top} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button className="btn btn-quiet min-h-8! text-[12.5px]" onClick={onBack} title="Esc">← {displayTicker(symbol)}</button>
        <div className="min-w-0">
          <h3 className="m-0 font-sans text-[20px] leading-tight font-semibold tracking-[-0.02em]">{displayTicker(symbol)} earnings preview</h3>
          <div className="truncate text-[12px] text-mute">{quote?.name ?? co.data?.name ?? ''}</div>
        </div>
      </div>
      {preview ? <View p={preview} loading={loading} /> : <NoData reason="previews cover US and ASX companies" />}
      <Footer sources={asx ? 'Yahoo Finance · the companies’ own reports' : 'SEC EDGAR · Alpha Vantage · Yahoo Finance'} />
    </div>
  )
}
