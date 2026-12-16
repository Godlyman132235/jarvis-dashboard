// Quiet hours (00-core B1.5, phase-7.md "Tests"): every boundary time, Perth clock.
import { describe, expect, it } from 'vitest'
import { nextFree, perthLabel, quietState, type Term } from './quiet'

/** Perth wall clock -> instant. */
const at = (date: string, hm: string) => new Date(`${date}T${hm}:00+08:00`)
const kind = (date: string, hm: string, terms?: Term[] | null) => quietState(at(date, hm), terms).kind

// 2026-11-23 is a Monday. Fri 27, Sat 28, Sun 29.
describe('sleep 22:00-07:45', () => {
  it('21:59 free, 22:00 sleep (Wed)', () => {
    expect(kind('2026-11-25', '21:59')).toBe('free')
    expect(kind('2026-11-25', '22:00')).toBe('sleep')
  })
  it('07:44 sleep, 07:45 free (Thu)', () => {
    expect(kind('2026-11-26', '07:44')).toBe('sleep')
    expect(kind('2026-11-26', '07:45')).toBe('free')
  })
  it('sleep ends 07:45 and `until` says so', () => {
    const q = quietState(at('2026-11-26', '03:00'))
    expect(q.kind).toBe('sleep')
    expect(q.until).toBe(at('2026-11-26', '07:45').getTime())
  })
})

describe('Friday night runs into Saturday work', () => {
  it('Fri 19:59 free, 20:00 sleep', () => {
    expect(kind('2026-11-27', '19:59')).toBe('free')
    expect(kind('2026-11-27', '20:00')).toBe('sleep')
  })
  it('Sat 03:59 sleep, 04:00 work, 12:59 work, 13:00 free', () => {
    expect(kind('2026-11-28', '03:59')).toBe('sleep')
    expect(kind('2026-11-28', '04:00')).toBe('work')
    expect(kind('2026-11-28', '12:59')).toBe('work')
    expect(kind('2026-11-28', '13:00')).toBe('free')
  })
  it('a Friday-night alert is next free on Saturday 13:00, not 07:45', () => {
    expect(nextFree(at('2026-11-27', '23:00'))).toBe(at('2026-11-28', '13:00').getTime())
    expect(nextFree(at('2026-11-28', '13:00'))).toBe(at('2026-11-28', '13:00').getTime()) // already free
  })
  it('Saturday night sleeps to Sunday 07:45 (not 04:00)', () => {
    expect(kind('2026-11-29', '03:00')).toBe('sleep')
    expect(kind('2026-11-29', '07:44')).toBe('sleep')
    expect(kind('2026-11-29', '07:45')).toBe('free')
  })
})

describe('Muay Thai Mon/Tue/Thu 19:00-21:00', () => {
  it('Mon 18:59 free, 19:00 Muay Thai, 20:59 Muay Thai, 21:00 free', () => {
    expect(kind('2026-11-23', '18:59')).toBe('free')
    expect(kind('2026-11-23', '19:00')).toBe('muaythai')
    expect(kind('2026-11-23', '20:59')).toBe('muaythai')
    expect(kind('2026-11-23', '21:00')).toBe('free')
  })
  it('not on Wednesday', () => {
    expect(kind('2026-11-25', '19:30')).toBe('free')
  })
})

describe('school 08:20-15:05, Mon-Fri, inside a term, from 2027-02-02', () => {
  const term: Term[] = [{ start: '2027-02-02', end: '2027-04-09' }]
  it('Tue 2027-02-02 (first day): 08:19 free, 08:20 school, 15:04 school, 15:05 free', () => {
    expect(kind('2027-02-02', '08:19', term)).toBe('free')
    expect(kind('2027-02-02', '08:20', term)).toBe('school')
    expect(kind('2027-02-02', '15:04', term)).toBe('school')
    expect(kind('2027-02-02', '15:05', term)).toBe('free')
    expect(quietState(at('2027-02-02', '10:00'), term).until).toBe(at('2027-02-02', '15:05').getTime())
  })
  it('the same clock times are free outside the term and in a term break', () => {
    expect(kind('2027-04-13', '08:20', term)).toBe('free') // after the term
    const two: Term[] = [term[0], { start: '2027-04-26', end: '2027-07-02' }]
    expect(kind('2027-04-14', '10:00', two)).toBe('free') // term break
    expect(kind('2027-04-27', '10:00', two)).toBe('school') // next term
  })
  it('never before 2027-02-02, whatever the terms say or leave out', () => {
    expect(kind('2027-01-26', '10:00', null)).toBe('free')
    expect(kind('2027-01-26', '10:00', [{ start: '2027-01-01', end: '2027-04-09' }])).toBe('free')
  })
  it('no term dates entered yet: school is assumed from 2027-02-02 (safe side)', () => {
    expect(kind('2027-03-02', '10:00', null)).toBe('school')
    expect(kind('2027-03-02', '10:00', [])).toBe('school')
  })
  it('not on weekends (Saturday 10:00 is work, Sunday 10:00 is free); Friday sleep starts 20:00', () => {
    expect(kind('2027-02-06', '10:00', term)).toBe('work')
    expect(kind('2027-02-07', '10:00', term)).toBe('free')
    expect(kind('2027-02-05', '15:05', term)).toBe('free')
    expect(kind('2027-02-05', '20:00', term)).toBe('sleep')
  })
  it('a 15% alert during school waits for 15:05', () => {
    expect(nextFree(at('2027-02-02', '10:00'), term)).toBe(at('2027-02-02', '15:05').getTime())
  })
})

describe('18:00 and other free times', () => {
  it('Wed 18:00 is free (the habit message goes out)', () => {
    expect(kind('2026-11-25', '18:00')).toBe('free')
  })
  it('Mon 18:00 is free; 18:00 on a school Monday is free too', () => {
    expect(kind('2026-11-23', '18:00')).toBe('free')
    expect(kind('2027-02-08', '18:00', [{ start: '2027-02-02', end: '2027-04-09' }])).toBe('free')
  })
})

describe('daylight-saving days in New York and Sydney do not move Perth hours', () => {
  // NY ends DST Sun 2026-11-01 and starts Sun 2027-03-14; Sydney starts Sun 2026-10-04 and ends Sun 2027-04-04.
  const days = ['2026-11-01', '2027-03-14', '2026-10-04', '2027-04-04']
  for (const d of days) {
    it(`${d}: sleep still ends 07:45 Perth`, () => {
      expect(kind(d, '07:44')).toBe('sleep')
      expect(kind(d, '07:45')).toBe('free')
      expect(kind(d, '21:59')).toBe('free')
      expect(kind(d, '22:00')).toBe('sleep')
    })
  }
})

describe('labels', () => {
  it('perthLabel', () => {
    expect(perthLabel(at('2026-11-28', '13:00').getTime())).toBe('Sat 13:00')
  })
})
