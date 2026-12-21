// "Now 1:12pm · ASX updated 12:52pm (20 min ago) · US closed, last 5:00am": how far behind the chart is.
// Outside the US main session but inside its 23-hour day: "US overnight, last 5:00am".
// The delay is measured (now minus the price's own time from the exchange), never the usual "about 20 minutes".
import { localParts, SESSIONS, type Holidays, type Market } from '../lib/alerts'
import { hmToMin } from '../lib/schedule'
import { HOLIDAYS, perthWhen, session, usExtended } from './session'

export interface BoardPart {
  market: Market
  open: boolean
  text: string
  /** further behind than this market normally is: worth a warning colour */
  late: boolean
}

/** Minutes behind that are normal: Yahoo's ASX prices run about 20 minutes late, US ones a minute or two. */
const NORMAL: Record<Market, number> = { ASX: 30, US: 10 }

export function ago(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000))
  if (m < 1) return 'just now'
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''} ago`
}

/** An index can be stamped an hour after trading ends (the Nasdaq 100's settlement, 6:15am): the last price is the close. */
function atClose(m: Market, t: number, holidays: Holidays | null): number {
  const lp = localParts(SESSIONS[m].tz, t)
  const over = lp.min - hmToMin(holidays?.[m]?.early?.[lp.date] ?? SESSIONS[m].close)
  return over > 0 ? Math.floor(t / 60_000) * 60_000 - over * 60_000 : t
}

/**
 * One part per market on the chart, in the order given. `asOf` = the newest price time among that market's lines
 * (ISO), null when none has arrived. `slack` = extra minutes before it counts as late (longer ranges refresh less often).
 */
export function boardParts(rows: { market: Market; asOf: string | null }[], now: number, o: { slack?: number; long?: boolean; holidays?: Holidays | null } = {}): BoardPart[] {
  const holidays = o.holidays === undefined ? HOLIDAYS : o.holidays
  return rows.map(({ market, asOf }): BoardPart => {
    const s = session(market, now, holidays)
    const t = asOf ? Date.parse(asOf) : NaN
    if (!Number.isFinite(t)) return { market, open: s.open, text: `${market} [NO DATA: no price time]`, late: false }
    if (!s.open) {
      const last = perthWhen(new Date(atClose(market, t, holidays)), now)
      const ext = market === 'US' ? usExtended(now, holidays) : null
      // shares still trade, but Yahoo sends no chart points for it: say so, and where the lines end (short on the home card: a second line would squeeze the chart)
      if (ext) return { market, open: false, text: o.long ? `US ${ext} trading, chart to ${last}${s.text.replace(/^.*? · opens/, ' · main session opens')}` : `US ${ext}, last ${last}`, late: false }
      return { market, open: false, text: o.long ? s.text.replace(' · ', `, last price ${last} · `) : `${market} closed, last ${last}`, late: false }
    }
    const tz = SESSIONS[market].tz
    // just after the open the newest price is still the last session's: not a delay of 18 hours
    if (localParts(tz, t).date !== localParts(tz, now).date) return { market, open: true, text: `${market} open, no price yet today`, late: false }
    return { market, open: true, text: `${market} updated ${perthWhen(new Date(t), now)} (${ago(now - t)})`, late: now - t > (NORMAL[market] + (o.slack ?? 0)) * 60_000 }
  })
}
