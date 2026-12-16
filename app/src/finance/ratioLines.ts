// The P/E and liquidity charts on the stock page: lines built from the SEC history, with the dates
// where a ratio could not be worked out kept as gaps (never dropped, never bridged), plus the
// readout text for a hovered date. Pure, so it can be tested.
import type { Line } from './Chart'

export interface PeRow {
  end: string
  pe: number | null
}
export interface LiquidityRow {
  end: string
  current: number | null
  quick: number | null
}
export type RatioReading = { label: string; color: string; value: string } | { label: string; color: string; why: string }

const SIX_YEARS = 6 * 365 * 86400000
const sec = (end: string) => Date.parse(end) / 1000
const fmt = (v: number) => `${v.toFixed(1)}×`

/** One line from rows where `pick` is a number; every other row is a gap with `why`. None with a value = no line. */
function ratioLine<R extends { end: string }>(rows: R[], pick: (r: R) => number | null, base: Pick<Line, 'id' | 'label' | 'color'>, why: string): Line[] {
  const data: Line['data'] = []
  const gaps: NonNullable<Line['gaps']> = []
  for (const r of rows) {
    const v = pick(r)
    if (v === null || !Number.isFinite(v)) gaps.push({ time: sec(r.end), why })
    else data.push({ time: sec(r.end), value: v })
  }
  return data.length ? [{ ...base, data, gaps, width: 2 }] : []
}

/** P/E at each quarter end (from peHistory). No positive earnings that quarter = a gap, not a zero. */
export function buildPeLines(rows: PeRow[]): Line[] {
  return ratioLine(rows, (r) => r.pe, { id: 'pe', label: 'P/E', color: '#F2C14E' }, 'none (no profit in those 12 months)')
}

/** Current and quick ratio over the last six years (from liquidityHistory); `now` in ms. */
export function buildLiquidityLines(rows: LiquidityRow[], now: number): Line[] {
  const lh = rows.filter((x) => Date.parse(x.end) > now - SIX_YEARS)
  return [
    ...ratioLine(lh, (r) => r.current, { id: 'cur', label: 'Current', color: '#4FD1C5' }, 'current assets or liabilities not listed in that filing'),
    ...ratioLine(lh, (r) => r.quick, { id: 'quick', label: 'Quick', color: '#C3A6FF' }, 'not reported (inventory not listed in that filing)'),
  ]
}

/**
 * One reading per line at `time` (UTC seconds): its value, or why there is none. The date must match
 * exactly, a neighbour's value is never used. `time` null = each line's newest reported date, which is
 * a gap if the newest filing could not give that ratio (an older value is not passed off as "latest").
 */
export function ratioReadings(lines: Line[], time: number | null): RatioReading[] {
  return lines.map((l): RatioReading => {
    const at = time ?? Math.max(l.data.at(-1)?.time ?? -Infinity, ...(l.gaps ?? []).map((g) => g.time))
    const p = l.data.find((x) => x.time === at)
    if (p && Number.isFinite(p.value)) return { label: l.label, color: l.color, value: fmt(p.value) }
    const g = l.gaps?.find((x) => x.time === at)
    return { label: l.label, color: l.color, why: g?.why ?? (time === null ? 'no data' : 'no filing on this date') }
  })
}

// month names fixed here: en-AU spells them "June" and "Sept", and the spelling changes between ICU versions
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const fParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth', year: 'numeric', month: 'numeric', day: 'numeric' })
/** "30 Jun 2024" (Perth time, like the chart axis). */
export function ratioDate(t: number): string {
  const p = Object.fromEntries(fParts.formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]))
  return `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}`
}
