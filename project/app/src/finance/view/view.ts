// The view (J10, Sahaj 26 Dec 2026): a LEAN with how sure it is, the main reason, and what would change its mind.
// Never Buy / Hold / Avoid, never a score. His own copy only: everything in this folder is left out of the
// friend's build (vite.config.ts `ownCopyOnly`, switched by `view` in editionCore.ts).
//
// Fixed rules over the points already on the page, no model: each point counts for its side, business results most
// and mood least. Swap the points that count most and the lean goes: those are "what would change its mind".
import type { Point } from '../bullbear'
import type { Force } from '../drivers'

const WEIGHT: Record<string, number> = {
  revenue: 2, earnings: 2, margin: 1.5, pe: 1.5, debt: 1, sector: 1, insiders: 1, liquidity: 0.5, dividend: 0.5, range: 0.5, target: 0.5, beta: 0.5, news: 0.5,
}
const OUTSIDE = 0.75
const HEADLINE = 0.25
/** A lean on a company needs at least one fact about the business itself, not only its share price. */
const BUSINESS = ['revenue', 'earnings', 'margin', 'debt', 'pe']
const LEAN = 0.25
const CHECKS = 13

/** What would move a point to the other side, for the ones on the bull side and the bear side now. */
export const FLIP: Record<string, { bull: string; bear: string }> = {
  revenue: { bull: 'Revenue shrinking by 5% or more on a year earlier', bear: 'Revenue growing again, by 5% or more on a year earlier' },
  earnings: { bull: 'Earnings falling by 5% or more on a year earlier', bear: 'Earnings growing again, by 5% or more on a year earlier' },
  margin: { bull: 'Slipping into a loss', bear: 'Keeping 15% or more of its revenue as profit' },
  pe: { bull: 'Its P/E climbing to 15% or more above its 5-year middle', bear: 'Its P/E dropping to 15% or more below its 5-year middle' },
  debt: { bull: 'Debt growing to twice its equity or more', bear: 'Debt coming down to half its equity or less' },
  sector: { bull: 'Falling 5 points or more behind its sector over a year', bear: 'Getting 5 points or more ahead of its sector over a year' },
  insiders: { bull: 'Insiders selling far more than they buy on the open market', bear: 'Insiders buying more than they sell on the open market' },
  liquidity: { bull: 'Short-term bills outgrowing its short-term assets', bear: 'Short-term assets of 1.5 times its short-term bills or more' },
  dividend: { bull: 'Its dividend being cut by 10% or more', bear: 'Its dividend growing by 10% or more' },
  range: { bull: 'Its price sinking close to its 52-week low', bear: 'Its price climbing close to its 52-week high' },
  target: { bull: 'Analysts’ average target dropping 10% or more below the price', bear: 'Analysts’ average target rising 10% or more above the price' },
  beta: { bull: 'Its price swinging 1.5 times as much as the market or more', bear: 'Its price settling to 0.8 times the market’s swings or less' },
  news: { bull: 'The tone of its news turning clearly negative', bear: 'The tone of its news turning clearly positive' },
}

interface Item {
  side: 'bull' | 'bear'
  weight: number
  text: string
  source: string
  asOf: string
  flip: string
}
export type Sure = 'high' | 'medium' | 'low'
export interface Lean {
  lean: 'positive' | 'negative' | 'none'
  sure: Sure
  /** points for and against */
  bull: number
  bear: number
  /** the point that counts most on the lean's side; with no clear lean, the biggest on each side */
  reasons: Item[]
  changes: string[]
  /** how many of its strongest points would have to turn, together, before the lean is gone; 0 with no clear lean */
  together: number
}
export type View = (Lean & { why?: undefined }) | { why: string }

const total = (xs: Item[], side: Item['side']) => xs.reduce((s, x) => s + (x.side === side ? x.weight : 0), 0)
const balance = (xs: Item[]) => {
  const [up, down] = [total(xs, 'bull'), total(xs, 'bear')]
  return up + down > 0 ? (up - down) / (up + down) : 0
}
const leanOf = (b: number): Lean['lean'] => (b >= LEAN ? 'positive' : b <= -LEAN ? 'negative' : 'none')

export function viewOf(i: { bull: Point[]; bear: Point[]; skipped: string[]; forces: Force[]; bank?: boolean }): View {
  const points = [...i.bull, ...i.bear]
  const known = CHECKS - (i.bank ? 2 : 0) - i.skipped.length // a bank skips two checks by design, not for want of data
  if (known < 5 || points.length < 3) return { why: `only ${known} of ${CHECKS - (i.bank ? 2 : 0)} checks have data and ${points.length} came out clearly good or bad, which is too few to lean on` }
  if (!points.some((p) => BUSINESS.includes(p.id))) return { why: 'nothing here says how the business itself is doing, only its share price' }
  const items: Item[] = [
    ...points.map((p) => ({ side: p.side, weight: WEIGHT[p.id] ?? 0.5, text: p.text, source: p.source, asOf: p.asOf, flip: FLIP[p.id]?.[p.side] ?? `This turning round: ${p.text}` })),
    ...i.forces.map((f) => ({ side: f.side, weight: f.kind === 'outside' ? OUTSIDE : HEADLINE, text: `${f.label}: ${f.text}`, source: f.source, asOf: f.asOf, flip: f.kind === 'outside' ? `${f.label} turning the other way` : `The news on “${f.label.toLowerCase()}” turning round` })),
  ].sort((a, b) => b.weight - a.weight)
  const b = balance(items)
  const lean = leanOf(b)
  const top = (side: Item['side']) => items.filter((x) => x.side === side)
  const counts = { bull: top('bull').length, bear: top('bear').length }
  if (lean === 'none') {
    const reasons = [top('bull')[0], top('bear')[0]].filter(Boolean)
    return { lean, sure: known >= 10 ? 'medium' : 'low', ...counts, reasons, changes: reasons.map((r) => r.flip), together: 0 }
  }
  const mine = top(lean === 'positive' ? 'bull' : 'bear')
  // turn its strongest points one after another until the lean is gone
  const turned = new Set<Item>()
  const now = () => items.map((x): Item => (turned.has(x) ? { ...x, side: x.side === 'bull' ? 'bear' : 'bull' } : x))
  while (turned.size < mine.length && leanOf(balance(now())) === lean) turned.add(mine[turned.size])
  // never "high" when one point turning would undo it
  const sure: Sure = Math.abs(b) >= 0.6 && known >= 10 && turned.size > 1 ? 'high' : Math.abs(b) >= 0.4 && known >= 7 ? 'medium' : 'low'
  return { lean, sure, ...counts, reasons: [mine[0]], changes: mine.slice(0, 3).map((x) => x.flip), together: turned.size }
}

export const HEADLINES: Record<Lean['lean'], string> = { positive: 'Leans positive', negative: 'Leans negative', none: 'No clear lean either way' }
