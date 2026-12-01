// 12-hour schedule times: stored values stay "HH:MM" (24-hour), only the display changes.
import { describe, expect, it } from 'vitest'
import { clock12Perth, prettyTime, QUARTER_HOURS, timeRange } from './dates'

describe('12-hour times', () => {
  it('formats stored 24-hour times', () => {
    expect(prettyTime('00:00')).toBe('12am')
    expect(prettyTime('09:00')).toBe('9am')
    expect(prettyTime('12:00')).toBe('12pm')
    expect(prettyTime('12:30')).toBe('12:30pm')
    expect(prettyTime('17:05')).toBe('5:05pm')
    expect(prettyTime('23:45')).toBe('11:45pm')
    expect(prettyTime('24:00')).toBe('12am') // end of day
    expect(prettyTime('9:00')).toBe('9am') // hour labels built without padding
  })
  it('shows a block as a range', () => {
    expect(timeRange('09:00', '10:30')).toBe('9am–10:30am')
    expect(timeRange('11:30', '13:00')).toBe('11:30am–1pm')
  })
  it('lists every 15 minutes of the day as stored values', () => {
    expect(QUARTER_HOURS).toHaveLength(96)
    expect(QUARTER_HOURS[0]).toBe('00:00')
    expect(QUARTER_HOURS[1]).toBe('00:15')
    expect(QUARTER_HOURS[95]).toBe('23:45')
    expect(QUARTER_HOURS.every((t) => /^\d\d:\d\d$/.test(t))).toBe(true)
  })
  it('gives the Perth clock in 12-hour time', () => {
    expect(clock12Perth(new Date('2026-11-30T09:42:00Z'))).toBe('5:42pm') // Perth is UTC+8
    expect(clock12Perth(new Date('2026-11-30T16:00:00Z'))).toBe('12:00am')
    expect(clock12Perth(new Date('2026-11-30T04:05:00Z'))).toBe('12:05pm')
  })
})
