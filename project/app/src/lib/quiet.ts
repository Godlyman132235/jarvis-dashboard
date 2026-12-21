// Quiet hours (00-core B1.5, Phase 7). Plain code, no browser APIs: the alerts job, the
// reminders timer and the app can all share it. Computed from the routine rules in
// schedule.ts (ROUTINE), never from stored blocks, so a deleted or edited block cannot change it.
//
// Perth has no daylight saving, so these rules never move; only the markets (alerts.ts) do.
import { addDays, weekday } from './dates'
import { ROUTINE, iso, ms, wall } from './schedule'

export type QuietKind = 'free' | 'sleep' | 'school' | 'muaythai' | 'work'

/** schedule/terms.json item: a school term, dates inclusive (Perth calendar days). */
export interface Term {
  id?: string
  name?: string
  start: string
  end: string
  updated?: string
}

export interface Quiet {
  kind: QuietKind
  /** epoch ms when this state ends (for `free`: when the next quiet period starts) */
  until: number
}

interface Period {
  kind: Exclude<QuietKind, 'free'>
  start: number
  end: number
}

/** School never starts before this date, whatever the terms file says (00-core B1.5). */
export const SCHOOL_FROM = ROUTINE.school.terms[0].start

/**
 * Is `date` inside a school term? `terms` null or empty means Sahaj has not entered his term
 * dates yet: assume term time from SCHOOL_FROM (the safe side: an alert is held, not sent into class).
 */
export function inSchoolTerm(date: string, terms: Term[] | null | undefined): boolean {
  if (date < SCHOOL_FROM) return false
  if (!terms || terms.length === 0) return true
  return terms.some((t) => date >= t.start && date <= t.end)
}

/** Every quiet period that starts on Perth date `date` (the sleep that starts that evening included). */
function periodsStartingOn(date: string, terms: Term[] | null | undefined): Period[] {
  const wd = weekday(date)
  const next = addDays(date, 1)
  const out: Period[] = []
  const mk = (kind: Period['kind'], d1: string, s: string, d2: string, e: string) => out.push({ kind, start: ms(iso(d1, s)), end: ms(iso(d2, e)) })
  // sleep: Fri from 20:00; the Friday night runs into Saturday work (04:00), other nights end 07:45
  const sleepStart = wd === 5 ? ROUTINE.sleep.fridayStart : ROUTINE.sleep.start
  const sleepEnd = weekday(next) === ROUTINE.work.day ? ROUTINE.work.start : ROUTINE.sleep.end
  mk('sleep', date, sleepStart, next, sleepEnd)
  if (ROUTINE.school.days.includes(wd) && inSchoolTerm(date, terms)) mk('school', date, ROUTINE.school.start, date, ROUTINE.school.end)
  if (ROUTINE.muayThai.days.includes(wd)) mk('muaythai', date, ROUTINE.muayThai.start, date, ROUTINE.muayThai.end)
  if (wd === ROUTINE.work.day) mk('work', date, ROUTINE.work.start, date, ROUTINE.work.end)
  return out
}

/**
 * Quiet hours someone sets for themselves (the friend's Dashboard has no built-in routine): one window every
 * night, Perth time, e.g. 22:00–07:30. A window whose end is before its start runs past midnight.
 */
export interface OwnQuiet {
  own: { from: string; to: string }
}
/** Sahaj's routine (with his school terms), or someone's own nightly window. */
export type QuietSource = Term[] | null | undefined | OwnQuiet
const isOwn = (x: QuietSource): x is OwnQuiet => !!x && !Array.isArray(x) && typeof (x as OwnQuiet).own === 'object'
const HM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/
/** settings.quietHours as a quiet source, or the routine (terms) when there is none or it is malformed. */
export function quietSource(hours: { from?: string; to?: string } | null | undefined, terms?: Term[] | null): QuietSource {
  return hours?.from && hours?.to && HM.test(hours.from) && HM.test(hours.to) && hours.from !== hours.to ? { own: { from: hours.from, to: hours.to } } : terms
}

function ownPeriods(date: string, own: OwnQuiet['own']): Period[] {
  const end = own.to > own.from ? date : addDays(date, 1)
  return [{ kind: 'sleep', start: ms(iso(date, own.from)), end: ms(iso(end, own.to)) }]
}

function periodsFrom(fromDate: string, days: number, terms: QuietSource): Period[] {
  const all: Period[] = []
  for (let i = 0; i < days; i++) all.push(...(isOwn(terms) ? ownPeriods(addDays(fromDate, i), terms.own) : periodsStartingOn(addDays(fromDate, i), terms)))
  return all.sort((a, b) => a.start - b.start)
}

/** What Sahaj is doing at `now` (Perth routine), and when that ends. */
export function quietState(now: Date | number, terms?: QuietSource): Quiet {
  const t = typeof now === 'number' ? now : now.getTime()
  const ps = periodsFrom(addDays(wall(t).date, -1), 10, terms)
  const cur = ps.find((p) => p.start <= t && t < p.end)
  if (cur) return { kind: cur.kind, until: cur.end }
  const next = ps.find((p) => p.start > t)
  // a sleep period starts every evening, so `next` always exists inside 10 days
  return { kind: 'free', until: next ? next.start : t + 86400_000 }
}

/** The first instant at or after `now` when Sahaj is free (back-to-back periods are chained). */
export function nextFree(now: Date | number, terms?: QuietSource): number {
  let t = typeof now === 'number' ? now : now.getTime()
  for (let i = 0; i < 12; i++) {
    const q = quietState(t, terms)
    if (q.kind === 'free') return t
    t = q.until
  }
  return t
}

/** Perth wall clock for messages, e.g. "Sat 07:45". */
export function perthLabel(t: number): string {
  const w = wall(t)
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weekday(w.date)]} ${w.hm}`
}
