// Home "Portfolio today": rolling 1-day move of each holding beside NDX / SPX / XJO.
import { asOfLabel, money, tone } from '../lib/market'
import { useHoldings } from './data'
import { Performance } from './Performance'
import { Move, StalePill } from './ui'
import { pickTicker } from '../news/data'

export function PortfolioPanel() {
  const h = useHoldings()
  const has = h.rows.some((r) => r.valueAud !== null)
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-3">
      <div className="flex flex-wrap items-baseline gap-x-3 pb-1">
        {has ? (
          <>
            <span className="num text-[18px] font-medium tracking-[-0.02em] text-ink">{money(h.totals.valueAud, 'AUD')}</span>
            <span className={`num text-[12.5px] ${tone(h.totals.dayAud)}`}>{money(h.totals.dayAud, 'AUD', true)}</span>
            <Move value={h.totals.dayPct} className="text-[12.5px]" />
            <span className="text-[11px] text-faint">today</span>
            {h.totals.dayMissing.length > 0 && <span className="text-[10.5px] text-faint">[NO DATA: day change for {h.totals.dayMissing.join(', ')}]</span>}
            {h.fresh.stale && h.fresh.oldest ? <StalePill at={h.fresh.oldest} /> : h.fresh.oldest && <span className="text-[10.5px] text-faint">{h.fresh.source} · {asOfLabel(h.fresh.oldest)}</span>}
          </>
        ) : (
          <span className="text-[12.5px] text-mute">{h.lots.length ? 'Waiting for prices…' : 'Add holdings in Settings to see your value.'}</span>
        )}
      </div>
      <div className="flex min-h-[170px] flex-1 flex-col">
        <Performance range="1D" compact height="100%" onLinePick={pickTicker} />
      </div>
      <span className="pt-1 text-right text-[10.5px] text-faint">Research only. Not financial advice.</span>
    </div>
  )
}
