import { describe, expect, it } from 'vitest'
import { DEFAULT_REMIND_TIMES, remindTimesOf } from '../lib/alerts'
import type { Term } from '../lib/quiet'
import { busyNote, clock12, habitBusyNote, remindText } from './RemindField'

describe('reminder chips: wording', () => {
  it('clock12 and remindText', () => {
    expect(clock12('17:00')).toBe('5 pm')
    expect(clock12('15:05')).toBe('3:05 pm')
    expect(clock12('00:30')).toBe('12:30 am')
    expect(clock12('12:00')).toBe('12 pm')
    expect(remindText({ time: '20:00' })).toBe('8 pm')
    expect(remindText({ before: 60 })).toBe('1 h before')
    expect(remindText({ before: 30 })).toBe('30 min before')
  })
  it('the two quick times default to 5 pm and 8 pm and ignore bad settings', () => {
    expect(remindTimesOf(null)).toEqual(DEFAULT_REMIND_TIMES)
    expect(remindTimesOf({ remindTimes: ['16:30', '21:00'] })).toEqual(['16:30', '21:00'])
    expect(remindTimesOf({ remindTimes: ['25:00', '21:00'] })).toEqual(DEFAULT_REMIND_TIMES)
  })
})

describe('busy-time note (Perth routine)', () => {
  it('school: held to 3:05 pm, only inside a term', () => {
    expect(busyNote('2027-03-03', '10:00', null)).toBe('Held to 3:05 pm (school)')
    expect(busyNote('2027-03-03', '10:00', [{ start: '2027-02-02', end: '2027-04-09' }] as Term[])).toBe('Held to 3:05 pm (school)')
    expect(busyNote('2027-03-03', '10:00', [{ start: '2027-02-02', end: '2027-02-12' }] as Term[])).toBeNull()
  })
  it('free time has no note; Muay Thai holds to 9 pm', () => {
    expect(busyNote('2026-11-25', '17:00', null)).toBeNull()
    expect(busyNote('2026-11-23', '20:00', null)).toBe('Held to 9 pm (Muay Thai)')
  })
  it('sleep holds into the next morning for a to-do and skips a habit', () => {
    expect(busyNote('2026-11-25', '22:30', null)).toBe('Held to Thu 7:45 am (sleep)')
    expect(busyNote('2026-11-25', '22:30', null, true)).toBe('Skipped (sleep)')
  })
  it('a habit looks at its own days only', () => {
    expect(habitBusyNote([3], '10:00', null, '2027-03-01')).toBe('Wed: Held to 3:05 pm (school)')
    expect(habitBusyNote([3], '17:00', null, '2027-03-01')).toBeNull() // free on Wednesday afternoon
    expect(habitBusyNote([6], '10:00', null, '2027-03-01')).toBe('Sat: Held to 1 pm (work)')
    expect(habitBusyNote([], '10:00', null, '2027-03-01')).toBeNull()
  })
})
