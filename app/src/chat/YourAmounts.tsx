import { useHoldings } from '../finance/data'
import { asOfLabel, money, pct } from '../lib/market'

/** His own amounts under an answer about his portfolio. Worked out on this device; the online AI never gets them. */
export default function YourAmounts() {
  const { lots, totals: t, fresh } = useHoldings()
  if (!lots.length || !fresh.oldest || t.excluded.length === lots.length) return null
  return (
    <p className="num m-0 mt-3 border-l-2 border-rule-2 pl-3 text-[12.5px] leading-snug text-mute">
      <span className="text-ink">Your amounts now: {money(t.valueAud, 'AUD')}</span>, today {money(t.dayAud, 'AUD', true)} ({pct(t.dayPct)}), since bought {money(t.gainAud, 'AUD', true)} ({pct(t.pctAud)}).{' '}
      <span className="text-faint">
        {fresh.source}, {fresh.stale ? 'old price from' : 'last trade'} {asOfLabel(fresh.oldest)}.{t.excluded.length > 0 && ` Leaves out ${[...new Set(t.excluded.map((e) => e.ticker))].join(', ')}.`} Only shown on this device, not sent to the AI.
      </span>
    </p>
  )
}
