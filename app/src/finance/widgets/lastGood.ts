// The last good value of every pinned figure and line, on this device. When a fetch fails (or the app is opened
// with no internet) the widget shows this one with a "stale" pill instead of going blank. Never synced.
import { saveFitting } from '../../lib/live'
import type { Risk } from '../risk'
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
export interface SavedRisk {
  asOf: string
  risk: Risk
}
type Saved = Fig | SavedLine | SavedRisk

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
    if (kept[k] && kept[k].asOf === v.asOf && (!('value' in v) || (kept[k] as Fig).value === v.value)) continue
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
export function orLast(key: string, f: Fig, now = Date.now()): Fig {
  if (!f.partial && (f.value !== null || !f.failed)) return f
  const old = kept[key]
  if (!old || !('value' in old)) return f
  // a total missing a holding: the last whole one is truer for a few days (a long weekend), after that the partial one is
  if (f.partial && now - Date.parse(old.asOf ?? '') > 4 * 86400_000) return f
  return { ...old, stale: true }
}
export const riskKey = (measure: string, symbol: string, lots: string) => `r|${measure}|${symbol}|${lots}`
export function lastRisk(key: string): Risk | null {
  const old = kept[key]
  return old && 'risk' in old ? old.risk : null
}
export function lastLine(key: string): SavedLine | null {
  const old = kept[key]
  return old && 'points' in old ? old : null
}
