// Coming dates (J17): results and dividend dates for holdings and watchlist, plus RBA, Fed and RBI decision days.
// Pure rules, shared by the app's card and the Discord ping (jobs/calendar.ts). Plain code, no model, no advice words.
//
// Company dates come from research/stocks.json (Alpha Vantage, free, US listings only) and are never confirmed by the
// company there, so they all say "expected". Central bank days come from jobs/central-banks.json (each bank's own page).
// Every event has an id WITHOUT its date: a moved date replaces the old one, it is never listed twice.
import banksFile from '../../../jobs/central-banks.json'
import { FOOTER, cleanText, displayTicker, localParts } from './alerts'
import { addDays, todayPerth, weekday } from './dates'
import type { WebhookMessage } from './discord'
import { exchangeOf } from './market'
import { isUSListing, type ResearchFile } from '../finance/stockResearch'

export type CalKind = 'results' | 'exdiv' | 'paid' | 'bank'

export interface CalEvent {
  id: string
  kind: CalKind
  ticker: string | null
  title: string
  /** the day as the source gives it, on that place's own calendar */
  date: string
  /** the day it is in Perth (the earliest it can be when the source gives no time) */
  perth: string
  /** what the Perth date and time mean, in words */
  when: string
  /** not confirmed by the company, or the bank calls it tentative */
  expected: boolean
  source: string
  url: string | null
  /** day the source was last asked */
  checked: string
  note: string | null
}

export interface BanksFile {
  checked: string
  banks: Record<string, { name: string; place: string; tz: string; time: string | null; source: string; url: string }>
  meetings: { bank: string; date: string; expected?: boolean; note?: string }[]
}
export const BANKS = banksFile as unknown as BanksFile

/** How far ahead company dates and bank meetings are listed (Alpha Vantage's calendar covers 3 months). */
export const HORIZON_DAYS = 92

/** The instant a wall-clock time happens in a time zone (daylight saving handled by Intl). */
export function instantIn(tz: string, date: string, hm: string): number {
  const guess = Date.parse(`${date}T${hm}:00Z`)
  const p = localParts(tz, guess)
  const shown = Date.parse(`${p.date}T00:00:00Z`) + p.min * 60_000
  return guess - (shown - guess)
}

const PERTH = 'Australia/Perth'
export function perthOf(tz: string, date: string, hm: string): { date: string; hm: string } {
  const p = localParts(PERTH, instantIn(tz, date, hm))
  return { date: p.date, hm: `${String(Math.floor(p.min / 60)).padStart(2, '0')}:${String(p.min % 60).padStart(2, '0')}` }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Thu 25 Feb" */
export const dayLabel = (date: string) => `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday(date)]} ${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`

/** A US report: when it lands in Perth. After the close (4 pm New York) is already the next day here. */
export function usReport(date: string, time: 'before-open' | 'after-close' | null | undefined): { perth: string; when: string } {
  if (time === 'after-close') {
    const p = perthOf('America/New_York', date, '16:00')
    return { perth: p.date, when: `after the US close on ${dayLabel(date)} (from ${p.hm} Perth time)` }
  }
  if (time === 'before-open') return { perth: date, when: `before the US open on ${dayLabel(date)} (by ${perthOf('America/New_York', date, '09:30').hm} Perth time)` }
  return { perth: date, when: `${dayLabel(date)} in the US, time of day not given (may be the next morning in Perth)` }
}

const upper = (t: string) => t.trim().toUpperCase()
/** The Perth day of a fetch time: the research job runs at 06:37 Perth, which is still the day before in UTC. */
const day = (iso: string) => todayPerth(new Date(iso))

export function companyEvents(tickers: string[], research: ResearchFile | null | undefined): CalEvent[] {
  const out: CalEvent[] = []
  for (const t of [...new Set(tickers.map(upper))]) {
    const n = research?.names[t]
    if (!n || !isUSListing(t)) continue
    const name = displayTicker(t)
    const e = n.earnings
    if (e) {
      out.push({
        id: `results|${t}|${e.fiscalDateEnding ?? ''}`, kind: 'results', ticker: t, title: `${name} results`, date: e.reportDate,
        ...usReport(e.reportDate, e.time), expected: true, source: e.source, url: null, checked: day(e.fetched), note: null,
      })
    }
    const o = n.overview
    for (const [kind, date, title] of [['exdiv', o?.exDividendDate, `${name} ex-dividend`], ['paid', o?.dividendDate, `${name} dividend paid`]] as const) {
      if (!o || !date) continue
      out.push({
        id: `${kind}|${t}`, kind, ticker: t, title, date, perth: date,
        when: kind === 'exdiv' ? `US trading day ${dayLabel(date)}: shares bought from that day miss this dividend` : `${dayLabel(date)}, US date`,
        expected: true, source: o.source, url: null, checked: day(o.fetched), note: null,
      })
    }
  }
  return out
}

export function bankEvents(banks: BanksFile = BANKS): CalEvent[] {
  return banks.meetings.flatMap((m) => {
    const b = banks.banks[m.bank]
    if (!b) return []
    const at = b.time ? perthOf(b.tz, m.date, b.time) : null
    return [{
      id: `bank|${m.bank}|${m.date.slice(0, 7)}`, kind: 'bank' as const, ticker: null, title: `${b.name} rate decision`, date: m.date,
      perth: at?.date ?? m.date,
      when: at ? `announced about ${at.hm} Perth time (${b.time} on ${dayLabel(m.date)} in ${b.place})` : `${dayLabel(m.date)} in ${b.place}, no announcement time published`,
      expected: !!m.expected, source: b.source, url: b.url, checked: banks.checked, note: m.note ?? null,
    }]
  })
}

/** Everything from today (Perth) up to the horizon, soonest first. A bank's next meeting is always kept. */
export function calendarEvents(a: { tickers: string[]; research: ResearchFile | null | undefined; today: string; banks?: BanksFile }): CalEvent[] {
  const until = addDays(a.today, HORIZON_DAYS)
  const banks = bankEvents(a.banks).filter((e) => e.perth >= a.today).sort((x, y) => x.perth.localeCompare(y.perth))
  const next = new Set(Object.keys((a.banks ?? BANKS).banks).map((k) => banks.find((e) => e.id.startsWith(`bank|${k}|`))?.id))
  return [...companyEvents(a.tickers, a.research).filter((e) => e.perth >= a.today && e.perth <= until), ...banks.filter((e) => e.perth <= until || next.has(e.id))]
    .sort((x, y) => x.perth.localeCompare(y.perth) || x.title.localeCompare(y.title))
}

/** What is missing, and why: names with no company date, and banks whose published list has run out. */
export function missingDates(a: { tickers: string[]; research: ResearchFile | null | undefined; events: CalEvent[]; banks?: BanksFile }): { what: string; reason: string }[] {
  const have = new Set(a.events.map((e) => e.ticker))
  const groups = new Map<string, string[]>()
  for (const t of [...new Set(a.tickers.map(upper))]) {
    if (have.has(t)) continue
    const reason = !isUSListing(t)
      ? exchangeOf(t) === 'ASX' ? 'no free source for ASX dates' : 'the free calendar covers US listings only'
      : !a.research?.names[t] ? 'not fetched yet (the research job runs once a day)' : 'no coming date listed by Alpha Vantage'
    groups.set(reason, [...(groups.get(reason) ?? []), displayTicker(t)])
  }
  const banks = a.banks ?? BANKS
  const banksOut = Object.entries(banks.banks)
    .filter(([k]) => !a.events.some((e) => e.id.startsWith(`bank|${k}|`)))
    .map(([k, b]) => ({ what: b.name, reason: `no later date in the list checked ${dayLabel(banks.checked)} (${k} has not been added yet)` }))
  return [...[...groups].map(([reason, names]) => ({ what: names.join(', '), reason })), ...banksOut]
}

// ---------- the ping the day before ----------

export interface CalState {
  /** event id -> the Perth dates it was pinged for */
  sent?: Record<string, string[]>
  updated?: string
}

const KEEP_DAYS = 120
/** A second date this close to an already pinged one is the same event, moved; further off is the next one.
 *  Results come quarterly. Dividends can come monthly or even weekly and their ids name no period, so their window is
 *  a few days: a bigger move is still pinged for its new date, it just is not called "moved". */
const MOVED_DAYS: Record<CalKind, number> = { results: 45, bank: 45, exdiv: 5, paid: 5 }

/** Events happening tomorrow (Perth) that have not been pinged for that date. On a Saturday, Monday's too: the job
 *  that sends them does not run on a Sunday. */
export function duePings(events: CalEvent[], state: CalState | null | undefined, today: string): { event: CalEvent; movedFrom: string | null }[] {
  const days = [addDays(today, 1), ...(weekday(today) === 6 ? [addDays(today, 2)] : [])]
  return events.filter((e) => days.includes(e.perth) && !state?.sent?.[e.id]?.includes(e.perth)).map((event) => {
    const before = state?.sent?.[event.id]?.at(-1) ?? null
    const near = before !== null && Math.abs(Date.parse(event.perth) - Date.parse(before)) <= MOVED_DAYS[event.kind] * 86400_000
    return { event, movedFrom: near ? before : null }
  })
}

export function markSent(state: CalState | null | undefined, events: CalEvent[], now: Date): CalState {
  const oldest = addDays(localParts(PERTH, now).date, -KEEP_DAYS)
  const sent: Record<string, string[]> = {}
  for (const [id, dates] of Object.entries(state?.sent ?? {})) if (dates.some((d) => d >= oldest)) sent[id] = dates.filter((d) => d >= oldest)
  for (const e of events) sent[e.id] = [...(sent[e.id] ?? []), e.perth]
  return { sent, updated: now.toISOString() }
}

export function calendarMessage(due: { event: CalEvent; movedFrom: string | null }[], today: string): WebhookMessage {
  const label = (date: string) => (date === addDays(today, 1) ? `Tomorrow, ${dayLabel(date)}` : dayLabel(date))
  const days = [...new Set(due.map((d) => d.event.perth))]
  const line = ({ event: e, movedFrom }: (typeof due)[number]) =>
    [
      `**${cleanText(e.title, 80)}**${e.expected ? ' (expected)' : ''}${days.length > 1 ? ` · ${dayLabel(e.perth)}` : ''}`,
      cleanText(e.when.replace(/\(/g, '· ').replace(/\)/g, ''), 200),
      movedFrom ? `Moved: it was ${dayLabel(movedFrom)}` : '',
      `Source: ${cleanText(e.source.replace(/\(.*\)/, ''), 90)}, checked ${dayLabel(e.checked)}`,
    ].filter(Boolean).join('\n')
  return {
    content: `${days.map(label).join(' and ')} (Perth): ${due.length} date${due.length > 1 ? 's' : ''}`,
    embeds: [{ description: due.map(line).join('\n\n'), footer: { text: FOOTER } }],
  }
}
