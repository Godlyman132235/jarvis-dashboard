// Benchmark chart panel: my holdings vs Nasdaq 100, S&P 500 and ASX 200 (home and Portfolio page).
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Market } from '../lib/alerts'
import { arrow, RANGES, tone, type RangeId } from '../lib/market'
import { boardParts } from './board'
import { Chart } from './Chart'
import { MINE, useBenchmark, useChartSymbols } from './data'
import { asOfShort, readings, timeLabel } from './hover'
import { extendedFor, lineMarket, perthWhen, session, type Session } from './session'
import { Head, NoData } from './ui'
import { useNews, usePickedTicker } from '../news/data'

export function RangeKeys({ value, onChange }: { value: RangeId; onChange: (r: RangeId) => void }) {
  return (
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Chart range">
      {RANGES.map((r) => (
        <button key={r.id} role="radio" aria-checked={value === r.id} onClick={() => onChange(r.id)} title={`Press ${r.key}`}
          className={`num rounded-[5px] px-1.5 py-0.5 text-[11px] ${value === r.id ? 'bg-arc/15 text-arc-hot' : 'text-mute hover:text-ink'}`}>
          {r.id}
        </button>
      ))}
    </div>
  )
}

/**
 * "Now 1:12pm · ASX updated 12:52pm (20 min ago) · US closed, last 5:00am". Its own component, so the clock does not
 * redraw the chart. It stays put while the chart is hovered (the hovered time is on the chart's own time axis).
 */
export function BoardTimes({ rows, long = false, slack = 0 }: { rows: { market: Market; asOf: string | null }[]; long?: boolean; slack?: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    // wake once a minute, just after the minute turns (was every second; the line only shows minutes)
    let t = 0
    const tick = () => setNow((was) => (Math.floor(Date.now() / 60_000) === Math.floor(was / 60_000) ? was : Date.now()))
    const arm = () => {
      t = window.setTimeout(() => {
        tick()
        arm()
      }, 60_000 - (Date.now() % 60_000) + 50)
    }
    arm()
    document.addEventListener('visibilitychange', tick) // a window shown again catches up at once
    return () => {
      window.clearTimeout(t)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])
  const at = Math.max(now, Date.now()) // new prices can arrive between two ticks
  return (
    <p className="m-0 flex flex-wrap gap-x-2.5 pb-1 text-[10.5px] text-faint" data-board title="Perth time. “Updated” is the time the exchange stamped on the newest price shown, so the gap to now is the real delay.">
      <span className="text-mute">Now <span className="num text-ink">{perthWhen(new Date(at), at)}</span>{long ? ' AWST' : ''}</span>
      {boardParts(rows, at, { long, slack }).map((p) => (
        <span key={p.market} className={p.late ? 'text-warn' : ''}>{p.text}</span>
      ))}
    </p>
  )
}

export function Performance({ range, setRange, height = 380, compact = false, onOpen, onLinePick }: { range: RangeId; setRange?: (r: RangeId) => void; height?: number | '100%'; compact?: boolean; onOpen?: (s: string) => void; onLinePick?: (s: string) => void }) {
  const { stories } = useNews()
  const picked = usePickedTicker()
  const { symbols, noHoldings } = useChartSymbols()
  const b = useBenchmark(range, symbols, true)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const [hoverT, setHoverT] = useState<number | null>(null) // time under the crosshair (UTC seconds)
  const shown = useMemo(() => b.lines.filter((l) => !hidden.has(l.id)), [b.lines, hidden])
  const pick = useCallback((id: string) => {
    if (id === MINE.id || id.startsWith('^')) return
    if (onLinePick) onLinePick(id)
    else onOpen?.(id)
  }, [onOpen, onLinePick])
  // news about a ticker: a mark on its line (finance stories in the last two days)
  const markers = useMemo(() => {
    const m: Record<string, { time: number; text: string }[]> = {}
    for (const s of stories) if (s.section === 'finance') for (const t of s.tickers) (m[t.toUpperCase()] ??= []).push({ time: Math.floor(Date.parse(s.first) / 1000), text: s.title })
    return m
  }, [stories])
  const toggle = (id: string) => setHidden((h) => { const n = new Set(h); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const read = useMemo(() => new Map(readings(b.lines, hoverT, b.intraday).map((r) => [r.id, r])), [b.lines, hoverT, b.intraday])
  // which markets are on the chart, and whether each is trading (so a 5:00am US price reads as "closed", not as a lag)
  const minute = Math.floor(Date.now() / 60_000)
  const sessions = useMemo(() => {
    const out = new Map<string, Session>()
    for (const l of b.lines) {
      const m = lineMarket(l.id)
      if (m && !out.has(m)) out.set(m, session(m, minute * 60_000))
    }
    return out
  }, [b.lines, minute])
  const legend = [...b.lines].sort((a, z) => (a.id === MINE.id ? -1 : z.id === MINE.id ? 1 : 0))
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!compact && (
        <Head title="Performance vs benchmarks" source={`% change · ${range === '1D' ? 'since previous close' : 'over the range'} · Yahoo Finance`}>
          {setRange && <RangeKeys value={range} onChange={setRange} />}
        </Head>
      )}
      <div className={compact ? 'pb-1.5' : 'px-3 pt-2'}>
        <BoardTimes rows={b.board} long={!compact} slack={range === '1D' ? 0 : 15} />
        {!compact && (
          // the hovered time lies over the resting text, which keeps its place: nothing below moves
          <p className="relative m-0 pb-1 text-[10.5px] text-faint" aria-live="off">
            <span className={hoverT === null ? '' : 'invisible'}>Latest price of each line, at its own time (Perth). Hover the chart for any moment.</span>
            {hoverT !== null && <span className="absolute inset-x-0 top-0 truncate">{timeLabel(hoverT, b.intraday)}</span>}
          </p>
        )}
        {[
          { key: 'bench', title: compact ? 'Benchmarks' : 'Benchmarks (market indexes)', rows: legend.filter((l) => l.id.startsWith('^')) },
          { key: 'mine', title: compact ? 'Yours' : 'Your holdings · Mine = all of them combined', rows: legend.filter((l) => !l.id.startsWith('^')) },
        ].filter((g) => g.rows.length).map((g) => compact ? (
          // home card: the stock ticker above has the prices, so the key is one short line and the chart gets the room
          <div key={g.key} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pb-0.5">
            <span className="text-[9.5px] tracking-[0.08em] text-faint uppercase">{g.title}</span>
            {g.rows.map((l) => {
              const r = read.get(l.id)
              const off = hidden.has(l.id)
              return (
                <button key={l.id} onClick={() => toggle(l.id)} aria-pressed={!off} className={`flex items-center gap-1 text-[11px] ${off ? 'opacity-40' : ''}`}
                  title={`${off ? 'Show' : 'Hide'} line${hoverT !== null && !r?.ok ? ` · [NO DATA: ${r?.reason ?? 'no prices'}]` : ''}${r?.ok ? ` · ${r.price}, ${asOfShort(r.at, b.intraday)}` : ''}${l.id === MINE.id ? ' · all your holdings combined' : ''}`}>
                  <span className="w-2 shrink-0 rounded-full" style={{ background: l.color, height: l.width === 3 ? 3 : 2 }} />
                  <span className={l.id === MINE.id || l.id === picked ? 'font-medium text-ink' : 'text-mute'}>{l.label}</span>
                  {/* a fixed slot: if it grew while hovering, the key would wrap, squash the chart and make it flicker */}
                  {r?.ok ? <span className={`num w-[8ch] whitespace-nowrap ${tone(r.change)}`}>{arrow(r.change)}{r.pct}</span>
                    : hoverT !== null && l.data.length ? <span className="num w-[8ch] whitespace-nowrap text-faint">no price</span>
                    : <NoData reason={r?.reason ?? 'no prices'} />}
                </button>
              )
            })}
          </div>
        ) : (
        <div key={g.key} className="pb-0.5">
        <p className="m-0 text-[9.5px] tracking-[0.08em] text-faint uppercase">{g.title}</p>
        <div className="grid gap-x-4 gap-y-0.5" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 290px), 1fr))' }}>
          {g.rows.map((l) => {
            const r = read.get(l.id)
            return (
              <button key={l.id} onClick={() => toggle(l.id)} aria-pressed={!hidden.has(l.id)} title={hidden.has(l.id) ? 'Show line' : 'Hide line'}
                className={`flex h-[18px] items-center gap-1.5 overflow-hidden text-left text-[11.5px] whitespace-nowrap ${hidden.has(l.id) ? 'opacity-40' : ''}`}>
                <span className="w-3 shrink-0 rounded-full" style={{ background: l.color, height: l.width === 3 ? 3 : 2 }} />
                <span className={`w-14 shrink-0 truncate ${l.id === MINE.id || l.id === picked ? 'font-medium text-ink' : 'text-mute'}`}>{l.label}</span>
                {r?.ok ? (
                  <>
                    <span className="num text-ink">{r.price}</span>
                    <span className={`num ${tone(r.change)}`}>{arrow(r.change)} {r.pct}</span>
                    {hoverT === null && <span className="num text-[10px] text-faint">{asOfShort(r.at, b.intraday)}{b.intraday && lineMarket(l.id) && sessions.get(lineMarket(l.id)!)?.open === false ? (extendedFor(l.id, minute * 60_000) ? ' · at the close' : ' · closed') : ''}</span>}
                  </>
                ) : (
                  <span className="truncate text-[10.5px] text-faint" title={r?.reason ?? 'no prices'}>[NO DATA: {r?.reason ?? 'no prices'}]</span>
                )}
              </button>
            )
          })}
        </div>
        </div>
        ))}
      </div>
      <div className={`relative min-h-0 flex-1 ${compact ? '' : 'px-1'}`}>
        <Chart lines={shown} mode="percent" height={height} intraday={b.intraday} onPick={onOpen || onLinePick ? pick : undefined} endLabels={!compact} markers={markers} onHover={setHoverT} />
        {!b.lines.length && (
          <div className="absolute inset-0 grid place-items-center">
            {b.loading && !b.errors.length ? <span className="ghost h-3 w-40" /> : <NoData reason={b.errors[0] ?? 'no prices for this range'} className="rounded-md bg-night/80 px-2 py-1" />}
          </div>
        )}
      </div>
      {compact ? (
        b.missing.length > 0 && <p className="m-0 pt-1 text-[10.5px] text-faint">[NO DATA: {b.missing.join(', ')}]</p>
      ) : <p className="m-0 px-3 pb-2 text-[11px] text-faint">
        {noHoldings ? 'No holdings yet: add one in Settings and it appears here, with a combined “Mine” line for all of them. ' : 'Mine = all your holdings combined, in AUD incl. currency moves, price only (dividends not included). '}
        {b.mineNote && `Mine: ${b.mineNote}. `}
        {b.missing.length > 0 && `[NO DATA: ${b.missing.join(', ')}] `}
        Indexes in their own currency{range === '1D' ? '; ASX and US trade at different hours (Perth time on the axis)' : ''}.
      </p>}
    </div>
  )
}

