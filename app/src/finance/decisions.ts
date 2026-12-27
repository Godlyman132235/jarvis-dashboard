// The decision journal (portfolio/decisions.json): what he decided about a share and why, to look back on.
// Plain functions. A record is never deleted: removing marks it, so it can be put back.

export const ACTIONS = { buy: 'Bought', sell: 'Sold', keep: 'Kept', pass: 'Decided not to buy' } as const
export type Action = keyof typeof ACTIONS
export const MAX_REASON = 2000

export interface Decision {
  id: string
  ticker: string
  action: Action
  /** the day he decided, YYYY-MM-DD */
  day: string
  reason: string
  /** the price when it was written down, only when that was the same day; null = not recorded */
  price: { value: number; currency: string; at: string } | null
  /** what he thinks looking back */
  later: string
  removed?: boolean
  created: string
  updated: string
}

const time = (x: unknown) => typeof x === 'string' && Number.isFinite(Date.parse(x))
const words = (x: unknown, min: number, max: number) => typeof x === 'string' && x.length >= min && x.length <= max
const priceOk = (p: Decision['price']) => p === null || (!!p && typeof p.value === 'number' && p.value > 0 && words(p.currency, 1, 8) && time(p.at))
const ok = (d: Decision) =>
  !!d && typeof d === 'object' && words(d.id, 2, 40) && words(d.ticker, 1, 12) && Object.hasOwn(ACTIONS, d.action) && /^\d{4}-\d\d-\d\d$/.test(d.day) &&
  words(d.reason, 1, MAX_REASON) && priceOk(d.price) && words(d.later, 0, MAX_REASON) && (d.removed === undefined || typeof d.removed === 'boolean') && time(d.created) && time(d.updated)
export const decisionsOk = (x: unknown): x is Decision[] => Array.isArray(x) && x.every(ok)

/** Every record from both sides; the newer copy of each. A fixed order, so two devices write the same file. */
export function mergeDecisions(mine: Decision[], theirs: Decision[] | null): Decision[] {
  const all = new Map(mine.map((d) => [d.id, d]))
  for (const d of theirs ?? []) {
    const had = all.get(d.id)
    if (!had || d.updated > had.updated || (d.updated === had.updated && JSON.stringify(d) > JSON.stringify(had))) all.set(d.id, d)
  }
  return [...all.values()].sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id))
}

/** How far the price has moved since, in %. Null when either price is missing or they are in different money. */
export function moveSince(d: Decision, now: { price: number; currency: string | null } | null | undefined): number | null {
  if (!d.price || !now || now.currency !== d.price.currency) return null
  return (now.price / d.price.value - 1) * 100
}
