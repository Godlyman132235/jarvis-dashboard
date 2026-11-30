// widget.json (Phase 8): one small file the iPhone widget, the Mac menu bar, the Glance window
// and the Status tab all read. Pure buildWidget(); writers (news/map jobs, Jarvis, the app) merge
// with what is stored: a portfolio is replaced when the holdings changed or the prices are at
// least as new, and an unchanged file is not rewritten. Plain code. Never invents a number:
// missing → null.
import { currentBlock, nextBlock, wall, type Block } from '../app/src/lib/schedule'
import { compareTodos, dueInfo, type Todo } from '../app/src/lib/todo'
import { todayPerth } from '../app/src/lib/dates'
import type { Health } from '../app/src/lib/health'

export interface WidgetPortfolio {
  aud: number | null
  usd: number | null
  pctToday: number | null
  /** oldest price used (ISO) */
  asOf: string
  stale: boolean
  /** fingerprint of the holdings the total was made from (lotsKey) */
  lots?: string
}
/**
 * What a writer knows about the portfolio: a value, 'none' (no holdings: clear it), or
 * undefined (can't tell, e.g. a news job or prices still loading: keep what is stored).
 */
export type PortfolioOffer = WidgetPortfolio | 'none' | undefined
export interface Widget {
  v: 1
  written: string
  portfolio: WidgetPortfolio | null
  blocks: { title: string; start: string; end: string; category: string; routine: boolean }[]
  now: { block: string | null; until: string | null } | null
  next: { block: string; at: string } | null
  todos: { title: string; due: string | null; p: number }[]
  headline: { title: string; outlet: string; section: string } | null
  health: Health | null
}

export const MAX_BYTES = 6 * 1024

/** Outside text (headlines, titles): one line, no markup, capped. */
export function cleanText(s: unknown, max = 120): string {
  if (typeof s !== 'string') return ''
  const t = s.replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f`]+/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

/** Short fingerprint of the holdings (same in the app and Jarvis): changes when a lot is added, edited or removed. */
export function lotsKey(lots: { id: string; ticker: string; units: number; price: number; currency: string }[]): string {
  const text = lots.map((l) => `${l.id}|${l.ticker.toUpperCase()}|${l.units}|${l.price}|${l.currency}`).sort().join(';')
  let h = 0x811c9dc5 // FNV-1a, 32-bit
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0
  return `${lots.length}-${h.toString(16).padStart(8, '0')}`
}

/** Portfolio for the widget from the app's totals (cents) and the USD→AUD rate (AUD per 1 USD). */
export function portfolioFrom(t: { valueAud: number; dayPct: number | null; excluded: unknown[]; dayMissing?: string[] }, audPerUsd: number | null, asOf: string | null, stale: boolean, lots?: string): WidgetPortfolio | null {
  if (!asOf || t.valueAud <= 0) return null
  const aud = Math.round(t.valueAud) / 100
  return {
    aud,
    usd: audPerUsd && audPerUsd > 0 ? Math.round((aud / audPerUsd) * 100) / 100 : null,
    // a holding with no previous close: no figure rather than one that silently leaves it out
    pctToday: t.dayPct === null || t.dayMissing?.length ? null : Math.round(t.dayPct * 100) / 100,
    asOf,
    stale,
    ...(lots ? { lots } : {}),
  }
}

export interface WidgetData {
  todos: Todo[]
  /** saved blocks plus routine blocks for today and tomorrow */
  blocks: Block[]
  stories?: { title: string; section: string; articles: { outlet: string }[] }[]
  outletName?: (id: string) => string
  portfolio: PortfolioOffer | null
  health: Health | null
}

/** Next block only if it starts within this window (so "next" is never a block days away). */
export const NEXT_WITHIN_MS = 36 * 3600_000

export function buildWidget(d: WidgetData, now: Date = new Date()): Widget {
  const t = now.getTime()
  const today = todayPerth(now)
  const upcoming = d.blocks
    .filter((b) => Date.parse(b.end) > t && Date.parse(b.start) < t + 24 * 3600_000)
    .sort((a, b) => (a.start < b.start ? -1 : 1))
    .slice(0, 14)
    .map((b) => ({ title: cleanText(b.title, 40), start: b.start, end: b.end, category: cleanText(b.category, 20), routine: b.source === 'routine' }))
  const cur = currentBlock(d.blocks, t)
  const after = nextBlock(d.blocks.filter((b) => !(b.source === 'routine' && b.category === 'Rest')), t)
  const nxt = after && Date.parse(after.start) - t <= NEXT_WITHIN_MS ? after : null
  const open = d.todos.filter((x) => !x.done).sort((a, b) => compareTodos(a, b, today))
  const pick = [...open.filter((x) => x.due && x.due <= today), ...open.filter((x) => x.priority === 1 && !(x.due && x.due <= today))].slice(0, 8)
  const top = d.stories?.[0]
  return {
    v: 1,
    written: now.toISOString(),
    portfolio: typeof d.portfolio === 'object' ? d.portfolio : null,
    blocks: upcoming,
    now: cur ? { block: cleanText(cur.title, 40), until: wall(cur.end).hm } : { block: null, until: null },
    next: nxt ? { block: cleanText(nxt.title, 40), at: nxt.start } : null,
    todos: pick.map((x) => ({ title: cleanText(x.title, 60), due: x.due ? dueInfo(x, today).label : null, p: x.priority })),
    headline: top ? { title: cleanText(top.title, 120), outlet: cleanText(d.outletName?.(top.articles[0]?.outlet ?? '') ?? top.articles[0]?.outlet ?? '', 40), section: top.section } : null,
    health: d.health,
  }
}

/** Keep under 6 KB: fewer blocks, then fewer to-dos. */
export function fit(w: Widget): Widget {
  const out = { ...w, blocks: [...w.blocks], todos: [...w.todos] }
  const size = () => new TextEncoder().encode(JSON.stringify(out)).length
  while (size() > MAX_BYTES && out.blocks.length > 4) out.blocks.pop()
  while (size() > MAX_BYTES && out.todos.length > 3) out.todos.pop()
  return out
}

/**
 * Which portfolio to store. A writer that can't tell keeps the stored one; 'none' clears it;
 * a value replaces it when the holdings changed (new, edited or deleted lot, even on a weekend
 * when prices don't move) or its prices are at least as new. Older prices for the same holdings
 * never overwrite newer ones.
 */
export function pickPortfolio(prev: WidgetPortfolio | null | undefined, offer: PortfolioOffer): WidgetPortfolio | null {
  if (offer === undefined) return prev ?? null
  if (offer === 'none') return null
  if (!prev) return offer
  if (offer.lots && offer.lots !== prev.lots) return offer
  return offer.asOf >= prev.asOf ? offer : prev
}

/** Merge with what is stored: see pickPortfolio; health and headline are kept if this writer has none. */
export function mergeWidget(prev: Partial<Widget> | null, next: Widget, offer: PortfolioOffer = next.portfolio ?? undefined): Widget {
  if (!prev) return { ...next, portfolio: typeof offer === 'object' ? offer : null }
  return {
    ...next,
    portfolio: pickPortfolio(prev.portfolio, offer),
    health: next.health ?? prev.health ?? null,
    headline: next.headline ?? prev.headline ?? null,
  }
}

/** Same content apart from the written time → no write. */
export function sameWidget(a: Partial<Widget> | null, b: Widget): boolean {
  if (!a) return false
  const strip = (w: Partial<Widget>) => JSON.stringify({ ...w, written: undefined })
  return strip(a) === strip(b)
}
