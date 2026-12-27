// The "trend" widgets on screen: moving averages, RSI, and past moves on results days. Each says in one line what its
// figure means. They describe what happened; no signal words. The sums are in finance/trend.ts.
import { asOfLabel, displayTicker, pct, price as money } from '../../lib/market'
import { Chart, type Line } from '../Chart'
import { HOLDING_COLORS } from '../data'
import { AVERAGES, type ResultsDay } from '../trend'
import { Move, StalePill } from '../ui'
import type { SettingsOf, TrendMeasure } from './core'
import { ExportButton, type Cell } from './export'
import { useTrend, type Trend, type TrendAnswer } from './useTrend'

export const TREND_NAME: Record<TrendMeasure, string> = { averages: 'Moving averages', rsi: 'RSI (14 days)', results: 'Past moves on results days' }
const MEANS: Record<TrendMeasure, string> = {
  averages: 'The average closing price of the last 50 and 200 trading days: it smooths out the daily noise.',
  rsi: '0 to 100: how much of the last 14 days’ price movement was upward. 50 means rises and falls were about equal.',
  results: 'How far the price moved from the last close before its results came out to the first close after.',
}

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const size = (fraction: number) => pct(fraction * 100, 1).replace('+', '±')
const BIG = 'num m-0 text-[clamp(22px,7vw,32px)] leading-none font-medium tracking-[-0.02em] text-ink'

export function trendRows(t: Trend, ccy: string | null): Cell[][] {
  const close = `Close (${ccy ?? 'own currency'})`
  if (t.measure === 'averages') return [['Date', close, ...AVERAGES.map((n) => `${n}-day average`)], ...t.rows.map((r) => [r.date, r.close, ...r.averages])]
  if (t.measure === 'rsi') return [['Date', close, 'RSI (14 days)'], ...t.rows.map((r) => [r.date, r.close, r.rsi === null ? null : Number(r.rsi.toFixed(2))])]
  return [
    ['Results report to the SEC (New York date)', 'Time (New York)', 'Released', 'Close before: date', `Close before (${ccy})`, 'Close after: date', `Close after (${ccy})`, 'Move (%)'],
    ...t.days.map((d) => [d.date, d.time, d.when, d.from.date, d.from.price, d.to.date, d.to.price, Number((d.move * 100).toFixed(2))]),
  ]
}

function Averages({ t, ccy }: { t: Extract<Trend, { measure: 'averages' }>; ccy: string | null }) {
  const last = t.rows.at(-1)!
  const at = (d: string) => Date.parse(d) / 1000
  const line = (id: string, label: string, color: string, pick: (r: (typeof t.rows)[number]) => number | null): Line => ({
    id, label, color, ccy: ccy ?? undefined, width: id === 'close' ? 2 : 1,
    data: t.rows.flatMap((r) => { const v = pick(r); return v === null ? [] : [{ time: at(r.date), value: v, price: v }] }),
  })
  const lines = [line('close', 'Close', HOLDING_COLORS[0], (r) => r.close), ...AVERAGES.map((n, i) => line(`a${n}`, `${n}-day`, HOLDING_COLORS[i + 1], (r) => r.averages[i]))]
  return (
    <>
      <p className="num m-0 px-3 pt-2 text-[13px] text-ink">Last close {money(last.close, ccy)} on {day(last.date)}</p>
      <ul className="m-0 p-0">
        {AVERAGES.map((n, i) => {
          const avg = last.averages[i]
          const gap = avg === null ? null : last.close / avg - 1
          return (
            <li key={n} className="num flex list-none flex-wrap justify-between gap-x-3 border-b border-rule/50 px-3 py-1.5 text-[12.5px]">
              <span className="text-mute">{n}-day average <span className="text-ink">{avg === null ? '' : money(avg, ccy)}</span></span>
              <span className="text-ink">{gap === null ? <span className="text-faint">[NO DATA: under {n} days of prices]</span> : Math.abs(gap) < 0.0005 ? 'close is level with it' : `close is ${pct(Math.abs(gap) * 100, 1).replace('+', '')} ${gap > 0 ? 'above' : 'below'} it`}</span>
            </li>
          )
        })}
      </ul>
      <ul className="m-0 flex flex-wrap gap-x-3 px-3 pt-2">
        {lines.map((l) => <li key={l.id} className="flex list-none items-center gap-1.5 text-[11.5px] text-mute"><span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: l.color }} />{l.label}</li>)}
      </ul>
      <div className="px-1 pt-1"><Chart lines={lines} mode="price" height={200} endLabels={false} guideLabels={false} /></div>
    </>
  )
}

function Rsi({ t }: { t: Extract<Trend, { measure: 'rsi' }> }) {
  const v = t.rows.at(-1)!.rsi!
  return (
    <div className="px-3 pt-2.5">
      <p className={BIG}>{v.toFixed(0)} <span className="text-[13px] text-mute">out of 100</span></p>
      <div aria-hidden className="relative mt-2.5 h-1.5 rounded-full bg-rule-2">
        {[30, 70].map((x) => <span key={x} className="absolute -top-0.5 h-2.5 w-px bg-mute" style={{ left: `${x}%` }} />)}
        <span className="absolute -top-1 h-3.5 w-1 -translate-x-1/2 rounded-full bg-arc" style={{ left: `${v}%` }} />
      </div>
      <p aria-hidden className="num relative m-0 h-4 text-[10px] text-faint">{[30, 70].map((x) => <span key={x} className="absolute -translate-x-1/2" style={{ left: `${x}%` }}>{x}</span>)}</p>
      <p className="m-0 mt-1 text-[12.5px] leading-snug text-ink">
        {v >= 70 ? 'Most of the recent movement was up. 70 or more is often called “stretched high”.' : v <= 30 ? 'Most of the recent movement was down. 30 or less is often called “stretched low”.' : 'Between 30 and 70: neither rises nor falls have been far in front.'}
      </p>
    </div>
  )
}

function ResultsDays({ t }: { t: Extract<Trend, { measure: 'results' }> }) {
  const n = t.days.length
  return (
    <>
      <p className="num m-0 px-3 pt-2 text-[clamp(20px,6vw,28px)] leading-tight font-medium text-ink">{size(t.typical)}</p>
      <p className="m-0 px-3 text-[12px] leading-snug text-mute">middle-sized move over its last {n} results {n === 1 ? 'day' : 'days'}. A middle-sized day over the same stretch: {size(t.usual)}.</p>
      <table className="num mt-2 w-full border-collapse border-y border-rule text-[12.5px]">
        <thead>
          <tr className="border-b border-rule text-[10.5px] text-faint">
            <th scope="col" className="py-1 pl-3 text-left font-sans font-medium">Results report</th>
            <th scope="col" className="px-2 text-left font-sans font-medium">Released</th>
            <th scope="col" className="pr-3 pl-2 text-right font-sans font-medium">Price moved</th>
          </tr>
        </thead>
        <tbody>
          {t.days.map((d: ResultsDay) => (
            <tr key={d.date} className="border-b border-rule/50 last:border-b-0">
              <th scope="row" className="py-1 pl-3 text-left font-medium whitespace-nowrap text-ink">{day(d.date)}</th>
              <td className="px-2 py-1 text-left font-sans text-[11.5px] leading-[14px] text-mute">{d.when}</td>
              <td className="py-1 pr-3 pl-2 text-right" title={`${day(d.from.date)} close to ${day(d.to.date)} close`}><Move value={d.move * 100} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {t.waiting.map((w) => <p key={w.date} className="m-0 px-3 pt-1 text-[11.5px] text-faint">Results of {day(w.date)}: no close after them yet.</p>)}
    </>
  )
}

export function TrendView({ s, a }: { s: SettingsOf['trend']; a: TrendAnswer }) {
  const t = a.trend
  const notes = [
    s.measure === 'results' && t ? 'Days are when the SEC got the company’s results report (New York time), usually minutes after the announcement. Some reports are early or partial figures.' : null,
    s.measure === 'rsi' ? 'Worked out Wilder’s way. It can stay high or low for weeks.' : null,
    'This describes the past, not what comes next.',
  ]
  const source = t && [`${a.source}, to ${day(a.to!)}`, t.measure === 'results' && `SEC EDGAR 8-K results reports, fetched ${asOfLabel(t.reportsAsOf)}`].filter(Boolean).join(' · ')
  return (
    <>
      <p className="m-0 px-3 pt-1 text-[12px] text-mute">{displayTicker(s.symbol)} · {TREND_NAME[s.measure]}</p>
      <p className="m-0 px-3 pt-0.5 text-[12.5px] leading-snug text-ink">{MEANS[s.measure]}</p>
      {!t ? <div className="px-3 pt-2.5">{a.why === 'loading' ? <span className="ghost block h-8 w-28" aria-label="Loading" /> : <p className="num m-0 text-[12px] text-faint">[NO DATA: {a.why}]</p>}</div>
        : t.measure === 'averages' ? <Averages t={t} ccy={a.currency} /> : t.measure === 'rsi' ? <Rsi t={t} /> : <ResultsDays t={t} />}
      <div className="mt-auto space-y-0.5 px-3 pt-2.5 pb-2.5 text-[10.5px] leading-[15px] text-faint">
        {source && <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5"><span>{source}</span>{a.stale && <StalePill at={`${a.to}T00:00:00Z`} />}</p>}
        {notes.map((n) => n && <p key={n} className="m-0">{n}</p>)}
        <p className="m-0">Research only. Not financial advice.</p>
        {t && <ExportButton rows={() => trendRows(t, a.currency)} about={[source, a.stale && 'Stale: the prices could not be refreshed', ...notes]} />}
      </div>
    </>
  )
}

export function TrendWidget({ s }: { s: SettingsOf['trend'] }) {
  const a = useTrend(s)
  return <TrendView s={s} a={a} />
}
