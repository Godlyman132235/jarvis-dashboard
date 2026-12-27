// Short-term figures (the "trend" widgets) as plain functions over daily closes: no storage, network or React. They
// only describe what already happened; nothing here says what to do or what comes next.
//
//   averages  the average close of the last 50 and 200 trading days
//   rsi       Wilder's 14-day Relative Strength Index, 0 to 100
//   results   how the price moved from the last close before a company's results to the first close after them
import { apart, percentileSorted, type Day } from './maths'

export const AVERAGES = [50, 200] as const
export const RSI_DAYS = 14
export const RESULTS_SHOWN = 8

/** The average of the last n values at each place; null until there are n of them. */
export function movingAverage(values: number[], n: number): (number | null)[] {
  let sum = 0
  return values.map((v, i) => {
    sum += v - (i >= n ? values[i - n] : 0)
    return i >= n - 1 ? sum / n : null
  })
}

/**
 * Wilder's RSI: the first average rise and fall are plain averages of the first 14 daily changes, each later one is
 * (previous × 13 + today's) ÷ 14. 100 × rise ÷ (rise + fall). null until then, and when nothing has moved at all.
 */
export function rsi(values: number[], n = RSI_DAYS): (number | null)[] {
  let up = 0
  let down = 0
  return values.map((v, i) => {
    if (!i) return null
    const move = v - values[i - 1]
    const [gain, loss] = [Math.max(move, 0), Math.max(-move, 0)]
    if (i <= n) {
      up += gain / n
      down += loss / n
    } else {
      up = (up * (n - 1) + gain) / n
      down = (down * (n - 1) + loss) / n
    }
    return i >= n && up + down > 0 ? (100 * up) / (up + down) : null
  })
}

/** When the SEC got the results report, New York time. */
export interface Report {
  date: string
  time: string
}
export type When = 'before the open' | 'during trading' | 'after the close'
export interface ResultsDay extends Report {
  when: When
  /** the closes the move is measured between */
  from: Day
  to: Day
  /** a fraction: 0.05 = up 5% */
  move: number
}
export interface Results {
  /** newest first, at most eight */
  days: ResultsDay[]
  /** reports with no close after them yet */
  waiting: Report[]
  /** the middle size (up or down) of those moves, and of every day's move over the same stretch */
  typical: number
  usual: number
}

const middle = (moves: number[]) => percentileSorted(moves.map(Math.abs).sort((a, b) => a - b), 50)

/** `days` oldest first. After the close: that day's close to the next. Otherwise: the close before to that day's. */
export function resultsMoves(days: Day[], reports: Report[]): Results | { why: string } {
  const out: ResultsDay[] = []
  const waiting: Report[] = []
  for (const r of [...reports].sort((a, b) => (a.date < b.date ? 1 : -1))) {
    if (out.length === RESULTS_SHOWN) break
    const when: When = r.time >= '16:00' ? 'after the close' : r.time < '09:30' ? 'before the open' : 'during trading'
    const i = days.findLastIndex((d) => (when === 'after the close' ? d.date <= r.date : d.date < r.date))
    const [from, to] = [days[i], days[i + 1]]
    // older than the prices, or a hole in them: no figure rather than a move over weeks
    if (!from || apart(from.date, r.date) > 7) continue
    if (!to) waiting.push(r)
    else if (apart(r.date, to.date) <= 7) out.push({ ...r, when, from, to, move: to.price / from.price - 1 })
  }
  if (!out.length) return { why: waiting.length ? 'no close after its latest results yet' : 'no results report filed with the SEC falls inside the prices we have' }
  const since = days.findIndex((d) => d.date === out.at(-1)!.from.date)
  const all = days.slice(since + 1).map((d, k) => d.price / days[since + k].price - 1)
  return { days: out, waiting, typical: middle(out.map((d) => d.move)), usual: middle(all) }
}
