// Is each market trading right now, and if not, when does it open next (Perth time)?
// Plain code on the same hours + holiday list the alerts job uses (lib/alerts.ts marketState,
// jobs/market-holidays.json), so a US price from 5:00am reads as "closed", not as a lag.
import holidaysJson from '../../../jobs/market-holidays.json'
import { localParts, marketState, SESSIONS, type Holidays, type Market } from '../lib/alerts'
import type { Quote } from '../lib/market'
import { hmToMin } from '../lib/schedule'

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

// ---------- US trading outside the main session (23 hours a day, 5 days a week since 6 Dec 2026) ----------

export type Extended = 'overnight' | 'pre-market' | 'after hours'

/**
 * Which US session outside 9:30am-4pm is running, or null (main session, the 8-9pm pause, weekend, holiday).
 * New York time: overnight 9pm-4am, pre-market 4am-9:30am, after hours 4pm-8pm (5pm on early-close days).
 * From 9pm it is already the next trading day, so the night before a holiday or a Saturday has no session.
 */
export function usExtended(now: number | Date = Date.now(), holidays: Holidays | null = HOLIDAYS): Extended | null {
  const t = typeof now === 'number' ? now : now.getTime()
  const { tz, open, close } = SESSIONS.US
  const lp = localParts(tz, t)
  const night = lp.min >= hmToMin('21:00')
  const day = night ? localParts(tz, t + 4 * 3600_000) : lp // 4 hours on from 9pm-midnight is always the next day
  if (day.weekday === 'Sat' || day.weekday === 'Sun' || holidays?.US?.closed?.[day.date]) return null
  if (night || lp.min < hmToMin('04:00')) return 'overnight'
  if (lp.min < hmToMin(open)) return 'pre-market'
  if (marketState('US', t, holidays).open) return null
  const early = holidays?.US?.early?.[lp.date]
  return lp.min >= hmToMin(early ?? close) && lp.min < hmToMin(early ? '17:00' : '20:00') ? 'after hours' : null
}

/** The outside-hours session a symbol trades in right now: US shares only (the indexes are not calculated then). */
export function extendedFor(symbol: string, now: number | Date = Date.now(), holidays: Holidays | null = HOLIDAYS): Extended | null {
  return !symbol.startsWith('^') && lineMarket(symbol) === 'US' ? usExtended(now, holidays) : null
}

/** Prices refresh every minute; one looked up longer ago than this (Mac just woken, phone app reopened) waits for the next refresh. */
const LIVE_MS = 15 * 60_000

/** The outside-hours price to show now, or null. An old lookup, one from another session, or one kept after a failed fetch is not shown as live. */
export function extendedQuote(q: Quote, now: number | Date = Date.now(), holidays: Holidays | null = HOLIDAYS): { kind: Extended; price: number; changePct: number } | null {
  const kind = extendedFor(q.symbol, now, holidays)
  const seen = Date.parse(q.fetched)
  if (!kind || !q.ext || q.stale || !(Number(now) - seen <= LIVE_MS) || usExtended(seen, holidays) !== kind) return null
  return { kind, price: q.ext.price, changePct: q.ext.changePct }
}
