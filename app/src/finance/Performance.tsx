// Benchmark chart panel: my holdings vs Nasdaq 100, S&P 500 and ASX 200 (home and Portfolio page).
import { useCallback, useMemo, useState } from 'react'
import { pct, RANGES, tone, type RangeId } from '../lib/market'
import { Chart } from './Chart'
import { MINE, useBenchmark, useChartSymbols } from './data'
import { Head, NoData } from './ui'

export function RangeKeys({ value, onChange }: { value: RangeId; onChange: (r: RangeId) => void }) {
  return (
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Chart range">
      {RANGES.map((r) => (
        <button key={r.id} role="radio" aria-checked={value === r.id} onClick={() => onChange(r.id)} title={`Press ${r.key}`}
          className={`num rounded-[5px] px-1.5 py-0.5 text-[11px] ${value === r.id ? 'bg-ember/15 text-ember-hot' : 'text-mute hover:text-ink'}`}>
          {r.id}
        </button>
      ))}
    </div>
  )
}

export function Performance({ range, setRange, height = 380, compact = false, onOpen }: { range: RangeId; setRange?: (r: RangeId) => void; height?: number | '100%'; compact?: boolean; onOpen?: (s: string) => void }) {
  const { symbols, fromWatchlist } = useChartSymbols()
  const b = useBenchmark(range, symbols, true)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const shown = useMemo(() => b.lines.filter((l) => !hidden.has(l.id)), [b.lines, hidden])
  const pick = useCallback((id: string) => id !== MINE.id && id.startsWith('^') === false && onOpen?.(id), [onOpen])
  const toggle = (id: string) => setHidden((h) => { const n = new Set(h); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const legend = [...b.lines].sort((a, z) => (a.id === MINE.id ? -1 : z.id === MINE.id ? 1 : 0))
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!compact && (
        <Head title="Performance vs benchmarks" source={`% change · ${range === '1D' ? 'since previous close' : 'over the range'} · Yahoo Finance`}>
          {setRange && <RangeKeys value={range} onChange={setRange} />}
        </Head>
      )}
      <div className={`flex flex-wrap gap-x-3 gap-y-1 ${compact ? 'pb-1.5' : 'px-3 pt-2'}`}>
        {legend.map((l) => {
          const last = l.data.at(-1)?.value
          return (
            <button key={l.id} onClick={() => toggle(l.id)} aria-pressed={!hidden.has(l.id)} title={hidden.has(l.id) ? 'Show line' : 'Hide line'}
              className={`inline-flex items-center gap-1.5 text-[11.5px] ${hidden.has(l.id) ? 'opacity-40' : ''}`}>
              <span className="h-[2px] w-3 rounded-full" style={{ background: l.color, height: l.width === 3 ? 3 : 2 }} />
              <span className={l.id === MINE.id ? 'font-medium text-ink' : 'text-mute'}>{l.id === MINE.id ? MINE.label : l.label}</span>
              <span className={`num ${tone(last)}`}>{pct(last)}</span>
            </button>
          )
        })}
      </div>
      <div className={`relative min-h-0 flex-1 ${compact ? '' : 'px-1'}`}>
        <Chart lines={shown} mode="percent" height={height} intraday={b.intraday} onPick={onOpen ? pick : undefined} endLabels={!compact} />
        {!b.lines.length && (
          <div className="absolute inset-0 grid place-items-center">
            {b.loading && !b.errors.length ? <span className="ghost h-3 w-40" /> : <NoData reason={b.errors[0] ?? 'no prices for this range'} className="rounded-md bg-night/80 px-2 py-1" />}
          </div>
        )}
      </div>
      {compact ? (
        b.missing.length > 0 && <p className="m-0 pt-1 text-[10.5px] text-faint">[NO DATA: {b.missing.join(', ')}]</p>
      ) : <p className="m-0 px-3 pb-2 text-[11px] text-faint">
        {fromWatchlist ? 'No holdings yet, so the chart shows the first watchlist names. ' : symbols.length ? 'Mine = your holdings in AUD incl. currency moves, price only (dividends not included). ' : ''}
        {b.mineNote && `Mine: ${b.mineNote}. `}
        {b.missing.length > 0 && `[NO DATA: ${b.missing.join(', ')}] `}
        Indexes in their own currency{range === '1D' ? '; ASX and US trade at different hours (Perth time on the axis)' : ''}.
      </p>}
    </div>
  )
}

