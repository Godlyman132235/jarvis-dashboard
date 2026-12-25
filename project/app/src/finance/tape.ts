// The stock ticker's plain logic (finance/TickerTape.tsx draws it): what is on the tape and in which
// order, which status word an item carries, and the sums that keep the loop seamless.
import { displayTicker, INDEXES, type Lot, type Quote } from '../lib/market'

export interface TapeItem {
  symbol: string
  label: string
  /** Show the currency in front of the price (shares); an index or an FX rate is a plain number. */
  money: boolean
}

/** The 3 benchmarks, then every stock held (once each, A to Z), then AUD/USD. */
export function tapeItems(lots: Pick<Lot, 'ticker'>[]): TapeItem[] {
  const held = [...new Set(lots.map((l) => l.ticker.trim().toUpperCase()).filter(Boolean))].sort()
  const short = held.map(displayTicker)
  return [
    ...INDEXES.map((i) => ({ symbol: i.symbol, label: i.label, money: false })),
    // BHP.AX and BHP held together would both read "BHP": then each keeps its full ticker
    ...held.map((t, i) => ({ symbol: t, label: short.indexOf(short[i]) === short.lastIndexOf(short[i]) ? short[i] : t, money: true })),
    { symbol: 'AUDUSD=X', label: 'AUD/USD', money: false },
  ]
}

/** The word after the move. Old price first, then a shut market, then Yahoo's ASX delay. `open` is null when the hours are not known. */
export function tapeStatus(q: Pick<Quote, 'stale' | 'delayed'>, open: boolean | null): 'stale' | 'closed' | 'delayed' | null {
  if (q.stale) return 'stale'
  if (open === false) return 'closed'
  return q.delayed ? 'delayed' : null
}

/** One pass of the animation at playback rate 1. The rate is set from the real width, so the speed is the same for 4 stocks or 40. */
export const LOOP_MS = 60_000
/** Calm enough to read, in pixels a second. */
export const SPEED = 20

/** How many times the list repeats in each half of the track, so a short list still fills a wide screen. */
export function repeats(box: number, group: number): number {
  return box > 0 && group > 0 ? Math.max(1, Math.ceil(box / group)) : 1
}

/** Playback rate that moves a half track (`half` px) at SPEED. */
export function loopRate(half: number): number {
  return half > 0 ? (SPEED * LOOP_MS) / (half * 1000) : 1
}

/** Where the loop carries on after the paused tape was swiped `scrolled` px: same picture, scroll back at 0. */
export function resumeAt(current: number, scrolled: number, half: number): number {
  if (half <= 0) return current
  return (current + (scrolled / half) * LOOP_MS) % LOOP_MS
}
