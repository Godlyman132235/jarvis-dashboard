// His holdings with the country each one counts in: his picks and limits from the store, a fund's own published
// country figures from /api/fund/countries (Vanguard, Betashares and iShares Australia; the last good answer is kept on this device).
import { useEffect, useMemo } from 'react'
import { apiData, fetchApi, peekApi, useApiTick } from '../../lib/live'
import { useStore } from '../../lib/store'
import { useHoldings } from '../data'
import { kindOf, spreadOf, type Lookup, type Position, type Split } from '../limits'

const url = (t: string) => `/api/fund/countries?s=${encodeURIComponent(t)}`
const HALF_DAY = 12 * 3600_000
function lookup(t: string): Lookup {
  const split = apiData<Split>(url(t))
  if (split) return { split }
  const s = peekApi(url(t))
  return s?.error && !s.loading ? { why: s.error } : { loading: true }
}

/** `also` = the ETF on screen, held or not. */
export function useSpread(also?: string | null) {
  const { rows, quotes } = useHoldings()
  const limits = useStore((s) => s.limits)
  const tick = useApiTick()
  const positions = useMemo<Position[]>(() => rows.map((r) => {
    const q = quotes[r.lot.ticker.toUpperCase()]?.quote
    return { ticker: r.lot.ticker.toUpperCase(), name: q?.name ?? null, type: kindOf(q?.type ?? null, q?.name ?? null), currency: r.lot.currency, valueAud: r.valueAud }
  }), [rows, quotes])
  const key = [...new Set([...positions.filter((p) => p.type === 'ETF').map((p) => p.ticker), ...(also ? [also.toUpperCase()] : [])])].sort().join(',')
  useEffect(() => { for (const t of key ? key.split(',') : []) void fetchApi(url(t), HALF_DAY) }, [key])
  const looks = useMemo(() => {
    void tick
    return Object.fromEntries((key ? key.split(',') : []).map((t) => [t, lookup(t)])) as Record<string, Lookup | undefined>
  }, [key, tick])
  const spread = useMemo(() => spreadOf(positions, limits, looks), [positions, limits, looks])
  /** prices are still on their way: not the same as a price that can't be had */
  const waiting = rows.some((r) => { const q = quotes[r.lot.ticker.toUpperCase()]; return !q?.quote && !q?.error })
  return { positions, limits, looks, spread, waiting }
}
