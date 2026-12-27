// The day-before ping for coming dates (J17). Runs inside the news job (every 2 hours, every day, weekends included;
// the prices job never runs on a Perth Sunday, so Monday's dates would be missed there). Plain code, no model.
// Posts ONE message to Discord #alerts (DISCORD_WEBHOOK_URL), only at a free time (00-core B1.5); a quiet or
// paused run does nothing and the next run tries again. Writes alerts/calendar.json (what was pinged).
import { calendarEvents, calendarMessage, duePings, markSent, type BanksFile, type CalState } from '../app/src/lib/calendar'
import { isSnoozed, type AlertSettings } from '../app/src/lib/alerts'
import { todayPerth } from '../app/src/lib/dates'
import { isWebhookUrl, redact, sendWebhook } from '../app/src/lib/discord'
import { quietState, type Term } from '../app/src/lib/quiet'
import type { ResearchFile } from '../app/src/finance/stockResearch'
import type { DataClient } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import { loadUniverse } from './universe'

export const CAL_STATE = 'alerts/calendar.json'

export async function runCalendarPings(
  data: DataClient,
  o: { now?: Date; webhook?: string | null; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; log?: (s: string) => void; banks?: BanksFile } = {},
): Promise<string> {
  const log = o.log ?? ((s: string) => console.error(s))
  const done = (s: string) => (log(`calendar: ${s}`), s)
  const webhook = o.webhook ?? process.env.DISCORD_WEBHOOK_URL ?? null
  if (!isWebhookUrl(webhook)) return done('no DISCORD_WEBHOOK_URL in this run, nothing sent')
  const now = o.now ?? new Date()
  const [{ universe }, research, state, settings, terms] = await Promise.all([
    loadUniverse(data),
    data.readJson<ResearchFile>('research/stocks.json'),
    data.readJson<CalState>(CAL_STATE),
    data.readJson<AlertSettings>('alerts/settings.json'),
    data.readJson<Term[]>('schedule/terms.json'),
  ])
  const today = todayPerth(now)
  const events = calendarEvents({ tickers: [...universe.holdings, ...universe.watchlist], research: research.data, today, banks: o.banks })
  const due = duePings(events, state.data, today)
  if (!due.length) return done('nothing new for tomorrow')
  if (isSnoozed(settings.data, now)) return done(`${due.length} for tomorrow, alerts are paused`)
  const quiet = quietState(now, terms.data)
  if (quiet.kind !== 'free') return done(`${due.length} for tomorrow, waiting (quiet: ${quiet.kind})`)
  const res = await sendWebhook(webhook, calendarMessage(due), { fetch: o.fetch, sleep: o.sleep })
  // not marked as sent: the next run tries again
  if (!res.ok) throw new Error(`calendar ping not sent: ${redact(res.error, webhook)}`)
  const next = markSent(state.data, due.map((d) => d.event), now)
  const problem = validate(CAL_STATE, next)
  if (problem) throw new Error(`Not saved: ${problem}`)
  await data.writeText(CAL_STATE, JSON.stringify(next, null, 2) + '\n', 'calendar: pinged')
  return done(`pinged ${due.length} date(s) for tomorrow`)
}
