// Is each market trading right now, and if not, when does it open next (Perth time)?
// Plain code on the same hours + holiday list the alerts job uses (lib/alerts.ts marketState,
// jobs/market-holidays.json), so a US price from 5:00am reads as "closed", not as a lag.
import holidaysJson from '../../../jobs/market-holidays.json'
import { marketState, type Holidays, type Market } from '../lib/alerts'

export const HOLIDAYS = holidaysJson as unknown as Holidays

/** Which market a chart line or stock trades on; null for "My holdings" (a mix) and for other exchanges (no hours known). */
export function lineMarket(id: string): Market | null {
  if (id === 'mine') return null
  if (id === '^AXJO' || /\.AX$/i.test(id)) return 'ASX'
  if (id === '^NDX' || id === '^GSPC') return 'US'
  if (id.startsWith('^') || id.includes('=') || /\.[A-Z]{1,3}$/i.test(id)) return null
  if (/-(USD|AUD|EUR|GBP|USDT)$/i.test(id)) return null // crypto (BTC-USD) trades around the clock
  return 'US'
}

const STEP = 30 * 60_000 // ASX 10:00 and US 9:30 both fall on whole half-hours in UTC
const perthDay = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', year: 'numeric', month: '2-digit', day: '2-digit' })
const perthWeekday = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', weekday: 'short' })
const perthClock = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', hour: 'numeric', minute: '2-digit', hour12: true })

/** First moment the market is open after `now` (within 8 days), or null. */
export function nextOpen(m: Market, now: number | Date, holidays: Holidays | null = HOLIDAYS): Date | null {
  const t0 = typeof now === 'number' ? now : now.getTime()
  let t = Math.ceil(t0 / STEP) * STEP
  for (let i = 0; i < 8 * 48; i++, t += STEP) if (marketState(m, t, holidays).open) return new Date(t)
  return null
}

/** "10:30pm" today (Perth), else "Mon 10:30pm". */
export function perthWhen(d: Date, now: number | Date): string {
  const clock = perthClock.format(d).replace(/\s/g, '').toLowerCase()
  return perthDay.format(d) === perthDay.format(now) ? clock : `${perthWeekday.format(d)} ${clock}`
}

export interface Session {
  market: Market
  open: boolean
  /** "US open", "ASX open · ~20 min delayed", "US closed · opens Mon 10:30pm" */
  text: string
}

export function session(m: Market, now: number | Date = Date.now(), holidays: Holidays | null = HOLIDAYS): Session {
  const s = marketState(m, now, holidays)
  if (s.open) return { market: m, open: true, text: m === 'ASX' ? 'ASX open · ~20 min delayed' : 'US open' }
  const next = nextOpen(m, now, holidays)
  const why = s.reason?.startsWith('holiday') ? ` (${s.reason})` : ''
  return { market: m, open: false, text: `${m} closed${why}${next ? ` · opens ${perthWhen(next, now)}` : ''}` }
}
