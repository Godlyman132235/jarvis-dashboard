// What only Sahaj's own copy has at the end of a stock page: what big investors think, his limits, and the view last.
// In the friend's build this whole folder is replaced by empty parts (vite.config.ts `ownCopyOnly`), so none of its
// text is in his files. The one switch is `view` in editionCore.ts.
import { useMemo } from 'react'
import { useStore } from '../../lib/store'
import type { Point } from '../bullbear'
import { useHoldings } from '../data'
import type { Force } from '../drivers'
import { checkLimits } from '../limits'
import { BigInvestors } from './BigInvestors'
import { useInvestors } from './useInvestors'
import { ViewBox } from './ViewBox'
import { viewOf } from './view'

export { LimitsEditor } from './LimitsEditor'
// for the "business" widgets too: the friend's build gets an empty one (vite.config.ts)
export { useInvestors }

export interface StockEndProps {
  symbol: string
  name: string | null
  /** Yahoo's kind of holding: a view is only about a company */
  type: string | null
  cases: { bull: Point[]; bear: Point[]; skipped: string[] }
  forces: Force[]
  bank: boolean
  /** every figure has arrived or failed; before that a lean could still flip */
  ready: boolean
}

export function StockEnd({ symbol, name, type, cases, forces, bank, ready }: StockEndProps) {
  const investors = useInvestors()
  const limits = useStore((s) => s.limits)
  const { rows, quotes } = useHoldings()
  const check = useMemo(() => checkLimits({
    symbol, name, type, limits,
    positions: rows.map((r) => {
      const q = quotes[r.lot.ticker.toUpperCase()]?.quote
      return { ticker: r.lot.ticker, name: q?.name ?? null, type: q?.type ?? null, currency: r.lot.currency, valueAud: r.valueAud }
    }),
  }), [symbol, name, type, limits, rows, quotes])
  const view = useMemo(() => (type && type !== 'EQUITY' ? { why: 'a view is about one company, and this isn’t a company’s share' } : ready ? viewOf({ ...cases, forces, bank }) : 'loading'), [type, ready, cases, forces, bank])
  return (
    <>
      <BigInvestors symbol={symbol} {...investors} />
      <ViewBox view={view} limits={check} />
    </>
  )
}
