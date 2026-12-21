// Settings → Alerts helpers (Phase 7e): pause times, "quiet now" sentence, term checks.
import { describe, expect, it } from 'vitest'
import { describeQuiet, pauseFromInput, pauseLabel, pauseOneHour, pauseUntilMorning, termProblem } from './alertsui'
import { quietState } from './quiet'

const P = (date: string, hm: string) => new Date(`${date}T${hm}:00+08:00`).getTime()

describe('pause', () => {
  it('1 hour from now', () => expect(pauseOneHour(P('2026-12-01', '15:00'))).toBe(new Date(P('2026-12-01', '16:00')).toISOString()))
  it('until 07:45: tomorrow in the evening, this morning when it is earlier', () => {
    expect(pauseUntilMorning(P('2026-12-01', '23:00'))).toBe(new Date(P('2026-12-02', '07:45')).toISOString())
    expect(pauseUntilMorning(P('2026-12-02', '03:00'))).toBe(new Date(P('2026-12-02', '07:45')).toISOString())
    expect(pauseUntilMorning(P('2026-12-02', '07:45'))).toBe(new Date(P('2026-12-03', '07:45')).toISOString())
  })
  it('a custom Perth date-time must be in the future', () => {
    const now = P('2026-12-01', '15:00')
    expect(pauseFromInput('2026-12-02T07:45', now)).toBe(new Date(P('2026-12-02', '07:45')).toISOString())
    expect(pauseFromInput('2026-12-01T14:00', now)).toBeNull()
    expect(pauseFromInput('tomorrow', now)).toBeNull()
  })
  it('label says paused until when, or on', () => {
    const now = P('2026-12-01', '15:00')
    expect(pauseLabel({ snoozeUntil: new Date(P('2026-12-02', '07:45')).toISOString() }, now)).toBe('Paused until Wed 07:45 Perth time. No pings are sent until then.')
    expect(pauseLabel({ snoozeUntil: new Date(P('2026-12-01', '14:00')).toISOString() }, now)).toBe('Pings are on.')
    expect(pauseLabel(null, now)).toBe('Pings are on.')
  })
})

describe('quiet now', () => {
  it('says what is quiet and until when', () => {
    expect(describeQuiet(quietState(P('2026-12-01', '23:30')))).toBe('Quiet: sleep until Wed 07:45.')
    expect(describeQuiet(quietState(P('2026-12-01', '19:30')))).toBe('Quiet: Muay Thai until Tue 21:00.')
    expect(describeQuiet(quietState(P('2026-12-01', '12:00')))).toBe('Free now. Next quiet time starts Tue 19:00.')
    expect(describeQuiet(quietState(P('2026-12-05', '05:00')))).toBe('Quiet: work until Sat 13:00.')
  })
})

describe('school terms', () => {
  it('start must be on or before end (the same day is fine)', () => {
    expect(termProblem({ name: 'Term 1 2027', start: '2027-02-02', end: '2027-04-09' })).toBeNull()
    expect(termProblem({ name: 'One day', start: '2027-02-02', end: '2027-02-02' })).toBeNull()
    expect(termProblem({ name: 'Backwards', start: '2027-04-09', end: '2027-02-02' })).toMatch(/on or before/)
    expect(termProblem({ name: '', start: '2027-02-02', end: '2027-04-09' })).toMatch(/name/)
    expect(termProblem({ name: 'x', start: '', end: '2027-04-09' })).toMatch(/Pick/)
  })
})
