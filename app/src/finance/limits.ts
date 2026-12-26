// His own limits (Settings → Holdings, portfolio/limits.json): the most he wants in one company, anywhere in the
// world, and the most in all US shares added together. Funds (ETFs and mutual funds) and crypto are neither one
// company nor a US share; they still count in the total the percentages are out of. Empty until he fills them in.
import { shortName } from './headlines'

export interface Limits {
  /** % of everything he holds; null = not set */
  company: number | null
  us: number | null
  updated: string
}
export const NO_LIMITS: Limits = { company: null, us: null, updated: new Date(0).toISOString() }

const pctOk = (x: unknown) => x === null || (typeof x === 'number' && x > 0 && x <= 100)
export const limitsOk = (x: unknown): x is Limits => {
  const l = x as Limits | null
  return !!l && typeof l === 'object' && pctOk(l.company) && pctOk(l.us) && Number.isFinite(Date.parse(l.updated))
}
/** Newest whole file wins. A device that never set them doesn't make the file. */
export function mergeLimits(local: Limits, remote: Limits | null): Limits | null {
  if (!remote) return Date.parse(local.updated) > 0 ? local : null
  return remote.updated > local.updated ? remote : local
}

export interface Position {
  ticker: string
  name: string | null
  /** Yahoo's kind of holding: EQUITY, ETF, MUTUALFUND, CRYPTOCURRENCY, … */
  type: string | null
  currency: string
  /** null = no price or exchange rate */
  valueAud: number | null
}
export interface Check {
  label: string
  /** % of everything held */
  pct: number
  limit: number
  over: boolean
}
export type LimitCheck = { checks: Check[]; notes: string[]; why?: undefined } | { checks?: undefined; notes?: undefined; why: string }

/** One company even when he holds two listings or share classes of it (GOOG and GOOGL, BHP and BHP.AX). */
const companyKey = (p: Pick<Position, 'ticker' | 'name'>) => (p.name ? shortName(p.name).toLowerCase() : p.ticker.toUpperCase())
const share = (p: Position) => p.type === 'EQUITY'

/** The two limits, for the share on screen. Works on everything held or not at all: a missing price would bend every percentage. */
export function checkLimits(o: { symbol: string; name: string | null; type: string | null; positions: Position[]; limits: Limits }): LimitCheck {
  const { positions, limits } = o
  if (limits.company === null && limits.us === null) return { why: 'your limits are not filled in yet: Settings → Holdings → Your limits' }
  if (!positions.length) return { why: 'no holdings yet' }
  const gap = positions.find((p) => p.valueAud === null) ?? positions.find((p) => !p.type)
  if (gap) return { why: `${gap.valueAud === null ? 'no price or exchange rate' : 'no word on whether it is a share or a fund'} for ${gap.ticker}, so the percentages would be wrong` }
  const total = positions.reduce((s, p) => s + p.valueAud!, 0)
  if (!(total > 0)) return { why: 'the holdings add up to nothing' }
  const pct = (ps: Position[]) => Math.round((ps.reduce((s, p) => s + p.valueAud!, 0) / total) * 1000) / 10
  const checks: Check[] = []
  const notes: string[] = []
  if (limits.company === null) notes.push('No limit set for one company.')
  else if (o.type && o.type !== 'EQUITY') notes.push('This isn’t one company’s share, so the one-company limit doesn’t apply.')
  else {
    const key = companyKey({ ticker: o.symbol, name: o.name })
    const p = pct(positions.filter((x) => share(x) && (x.ticker.toUpperCase() === o.symbol.toUpperCase() || companyKey(x) === key)))
    checks.push({ label: 'This company', pct: p, limit: limits.company, over: p > limits.company })
  }
  if (limits.us === null) notes.push('No limit set for US shares.')
  else {
    const p = pct(positions.filter((x) => share(x) && x.currency === 'USD'))
    checks.push({ label: 'All US-listed shares together', pct: p, limit: limits.us, over: p > limits.us })
  }
  return { checks, notes }
}
