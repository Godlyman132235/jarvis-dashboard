// Small pure helpers for Settings → Alerts (Phase 7e): pause times, the "quiet now" sentence and
// school-term checks. No browser APIs, so they are tested without a page.
import { addDays } from './dates'
import { isSnoozed, type AlertSettings } from './alerts'
import { perthLabel, type Quiet } from './quiet'
import { iso, ms, wall } from './schedule'

const KIND_WORD: Record<Quiet['kind'], string> = { free: 'free', sleep: 'sleep', school: 'school', muaythai: 'Muay Thai', work: 'work' }

/** "Quiet: sleep until Sat 07:45" or "Free: nothing quiet until Mon 19:00". */
export function describeQuiet(q: Quiet): string {
  return q.kind === 'free' ? `Free now. Next quiet time starts ${perthLabel(q.until)}.` : `Quiet: ${KIND_WORD[q.kind]} until ${perthLabel(q.until)}.`
}

export const pauseOneHour = (now: number): string => new Date(now + 3600_000).toISOString()

/** The next 07:45 Perth after `now` ("until tomorrow 07:45"; before 07:45 it means this morning). */
export function pauseUntilMorning(now: number): string {
  const today = wall(now).date
  const t = ms(iso(today, '07:45'))
  return new Date(t > now ? t : ms(iso(addDays(today, 1), '07:45'))).toISOString()
}

/** A `datetime-local` value ("2026-12-01T07:45", Perth time) as an ISO time, or null if unusable or not in the future. */
export function pauseFromInput(v: string, now: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null
  const t = Date.parse(`${v}:00+08:00`)
  return Number.isFinite(t) && t > now ? new Date(t).toISOString() : null
}

export function pauseLabel(s: AlertSettings | null | undefined, now: number): string {
  return isSnoozed(s, now) ? `Paused until ${perthLabel(Date.parse(s!.snoozeUntil!))} Perth time. No pings are sent until then.` : 'Pings are on.'
}

/** Why a school term cannot be saved, in plain words (null = fine). Dates are YYYY-MM-DD. */
export function termProblem(t: { name: string; start: string; end: string }): string | null {
  if (!t.name.trim()) return 'Give the term a name, for example "Term 1 2027".'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.start) || !/^\d{4}-\d{2}-\d{2}$/.test(t.end)) return 'Pick a start and an end date.'
  if (t.start > t.end) return 'The start date must be on or before the end date.'
  return null
}
