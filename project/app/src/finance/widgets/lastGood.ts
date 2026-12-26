// The last good value of every pinned figure and line, on this device. When a fetch fails (or the app is opened
// with no internet) the widget shows this one with a "stale" pill instead of going blank. Never synced.
import { saveFitting } from '../../lib/live'
import type { Fig } from './figures'

const KEY = 'jarvis.widgets.v1'
const MOST = 250

export interface SavedLine {
  asOf: string
  source: string
  ccy: string | null
  prevClose: number | null
  /** [time, close] */
  points: [number, number][]
}
type Saved = Fig | SavedLine

let kept: Record<string, Saved> = read()
function read(): Record<string, Saved> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Saved>
  } catch {
    return {}
  }
}

let timer: ReturnType<typeof setTimeout> | undefined
/** Remember fresh values; saved to storage a moment later, oldest dropped first when it gets big. */
export function remember(fresh: Record<string, Saved>): void {
  let changed = false
  for (const [k, v] of Object.entries(fresh)) {
    if (kept[k] && kept[k].asOf === v.asOf && ('points' in v || (kept[k] as Fig).value === v.value)) continue
    delete kept[k] // so it moves to the end: the front is the oldest
    kept[k] = v
    changed = true
  }
  if (!changed) return
  for (const k of Object.keys(kept).slice(0, Math.max(0, Object.keys(kept).length - MOST))) delete kept[k]
  clearTimeout(timer)
  timer = setTimeout(() => saveFitting(KEY, kept), 1000)
}

export const figKey = (symbol: string, metric: string, lots: string) => `f|${symbol}|${metric}|${lots}`
export const lineKey = (symbol: string, range: string) => `l|${symbol}|${range}`

/** The figure to show: itself, or the last good one marked stale when it couldn't be fetched. */
export function orLast(key: string, f: Fig): Fig {
  if (f.value !== null || !f.failed) return f
  const old = kept[key]
  return old && 'value' in old ? { ...old, stale: true } : f
}
export function lastLine(key: string): SavedLine | null {
  const old = kept[key]
  return old && 'points' in old ? old : null
}
