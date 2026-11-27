// What the chart legend shows for each line: the real price/value, the % change and the time.
// Pure, so it can be tested. Never fills a gap: a line with no point at the hovered time says so.
import { pct, price as fmtPrice } from '../lib/market'
import type { Line } from './Chart'

export type Reading =
  | { id: string; ok: true; price: string; pct: string; change: number; at: number }
  | { id: string; ok: false; reason: string }

/** The point of a line at exactly `time` (data is sorted ascending), or null. */
function pointAt(data: Line['data'], time: number) {
  let lo = 0
  let hi = data.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const t = data[mid].time
    if (t === time) return data[mid]
    if (t < time) lo = mid + 1
    else hi = mid - 1
  }
  return null
}

/**
 * One reading per line. `time` = the hovered time (UTC seconds), or null for "latest": each line's
 * newest point with its own time (ASX and US lines end at different moments).
 */
export function readings(lines: Line[], time: number | null): Reading[] {
  return lines.map((l): Reading => {
    const p = time === null ? l.data.at(-1) : pointAt(l.data, time)
    if (!p) return { id: l.id, ok: false, reason: time === null ? 'no prices' : 'no price at this time' }
    if (p.price === undefined || !Number.isFinite(p.price)) return { id: l.id, ok: false, reason: 'no price recorded' }
    return { id: l.id, ok: true, price: fmtPrice(p.price, l.ccy), pct: pct(p.value), change: p.value, at: p.time }
  })
}

const perth = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', ...o })
const fDate = perth({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const fClock = perth({ hour: 'numeric', minute: '2-digit', hour12: true })

/** "Fri 27 Nov 2026, 2:15pm AWST" for intraday; the date and "close or latest" for daily points. */
export function timeLabel(t: number, intraday: boolean): string {
  const d = new Date(t * 1000)
  return intraday ? `${fDate.format(d)}, ${fClock.format(d).replace(/\s/g, '').toLowerCase()} AWST` : `${fDate.format(d)} · close or latest`
}

/** Short as-of for a legend cell: "2:15pm" intraday, "27 Nov" daily. */
export function asOfShort(t: number, intraday: boolean): string {
  const d = new Date(t * 1000)
  return intraday ? fClock.format(d).replace(/\s/g, '').toLowerCase() : perth({ day: 'numeric', month: 'short' }).format(d)
}
