// The time line above the chart: "Now 12:54pm · ASX updated 12:34pm (20 min ago) · US overnight, last 5:00am".
// Fixed clocks, holidays passed in (null or a fixture) so the answers do not depend on the real calendar.
// Perth is UTC+8 all year. On Thu 17 Dec 2026: ASX trades 07:00-13:10 Perth, US 22:30-05:00 Perth
// (main session; since 6 Dec 2026 also 10:00-22:30 and 05:00-09:00, with a pause 09:00-10:00).
import { describe, expect, it } from 'vitest'
import type { Holidays } from '../lib/alerts'
import { ago, boardParts } from './board'

const at = (iso: string) => Date.parse(iso)
const PERTH_NOON_THU = at('2026-12-17T04:54:00Z') // 12:54pm Thu in Perth; ASX open, US in overnight trading
const US_PAUSE_THU = at('2026-12-17T01:30:00Z') // 9:30am Thu in Perth, 8:30pm Wed in New York: the daily pause
const US_OPEN_THU = at('2026-12-17T15:00:00Z') // 10:00 in New York, 11:00pm in Perth

describe('ago()', () => {
  it('under a minute is "just now", including exactly 59 seconds', () => {
    expect(ago(0)).toBe('just now')
    expect(ago(59_000)).toBe('just now')
  })

  it('a minute and up counts in minutes, then hours', () => {
    expect(ago(60_000)).toBe('1 min ago')
    expect(ago(59 * 60_000)).toBe('59 min ago')
    expect(ago(60 * 60_000)).toBe('1 h ago')
    expect(ago(65 * 60_000)).toBe('1 h 5 min ago')
  })

  it('a negative gap (a price stamped after now) is "just now"', () => {
    expect(ago(-5_000)).toBe('just now')
  })
})

describe('boardParts(): reading the two markets at Thu 12:54pm Perth', () => {
  it('ASX open, 20 min behind: "ASX updated 12:34pm (20 min ago)", not late', () => {
    const [asx] = boardParts([{ market: 'ASX', asOf: '2026-12-17T04:34:00Z' }], PERTH_NOON_THU, { holidays: null })
    expect(asx).toEqual({ market: 'ASX', open: true, text: 'ASX updated 12:34pm (20 min ago)', late: false })
  })

  it('US main session over, shares trading overnight: says so and where the chart ends, not open, not late', () => {
    const [us] = boardParts([{ market: 'US', asOf: '2026-12-16T21:00:00Z' }], PERTH_NOON_THU, { holidays: null })
    expect(us).toEqual({ market: 'US', open: false, text: 'US overnight, last 5:00am', late: false })
  })

  it('in the daily pause (9-10am Perth) the US is closed: "US closed, last 5:00am"', () => {
    const [us] = boardParts([{ market: 'US', asOf: '2026-12-16T21:00:00Z' }], US_PAUSE_THU, { holidays: null })
    expect(us).toEqual({ market: 'US', open: false, text: 'US closed, last 5:00am', late: false })
  })

  it('keeps the order of the input, not a fixed order', () => {
    const rows = [
      { market: 'US' as const, asOf: '2026-12-16T21:00:00Z' },
      { market: 'ASX' as const, asOf: '2026-12-17T04:34:00Z' },
    ]
    expect(boardParts(rows, PERTH_NOON_THU, { holidays: null }).map((p) => p.market)).toEqual(['US', 'ASX'])
  })
})

describe('boardParts(): the delay is measured, not assumed', () => {
  const asx = (minutesBehind: number) => [{ market: 'ASX' as const, asOf: new Date(PERTH_NOON_THU - minutesBehind * 60_000).toISOString() }]

  it('45 min behind shows "(45 min ago)" and is late', () => {
    const [p] = boardParts(asx(45), PERTH_NOON_THU, { holidays: null })
    expect(p.text).toContain('(45 min ago)')
    expect(p.late).toBe(true)
  })

  it('exactly 30 min behind is normal, not late', () => {
    const [p] = boardParts(asx(30), PERTH_NOON_THU, { holidays: null })
    expect(p.late).toBe(false)
  })

  it('slack 15: 45 min behind is not late, 46 min is late', () => {
    expect(boardParts(asx(45), PERTH_NOON_THU, { holidays: null, slack: 15 })[0].late).toBe(false)
    const [p] = boardParts(asx(46), PERTH_NOON_THU, { holidays: null, slack: 15 })
    expect(p.text).toContain('(46 min ago)')
    expect(p.late).toBe(true)
  })

  it('US open: 10 min behind is not late, 11 min behind is late', () => {
    const us = (minutesBehind: number) => [{ market: 'US' as const, asOf: new Date(US_OPEN_THU - minutesBehind * 60_000).toISOString() }]
    expect(boardParts(us(10), US_OPEN_THU, { holidays: null })[0]).toEqual({ market: 'US', open: true, text: 'US updated 10:50pm (10 min ago)', late: false })
    expect(boardParts(us(11), US_OPEN_THU, { holidays: null })[0].late).toBe(true)
  })
})

describe('boardParts(): special cases', () => {
  it('just after the ASX open (07:05 Perth) with yesterday\'s price: "ASX open, no price yet today", not late', () => {
    const now = at('2026-12-16T23:05:00Z') // Thu 7:05am Perth, 10:05am Sydney
    const [p] = boardParts([{ market: 'ASX', asOf: '2026-12-16T06:00:00Z' }], now, { holidays: null })
    expect(p).toEqual({ market: 'ASX', open: true, text: 'ASX open, no price yet today', late: false })
  })

  it('a US session across Perth midnight is still the same session: "(15 min ago)"', () => {
    const now = at('2026-12-17T16:05:00Z') // Fri 12:05am Perth, Thu 11:05am New York
    const [p] = boardParts([{ market: 'US', asOf: '2026-12-17T15:50:00Z' }], now, { holidays: null })
    expect(p.text).toContain('(15 min ago)')
    expect(p.text).not.toContain('no price yet today')
    expect(p.open).toBe(true)
  })

  it('a Saturday price seen on Sunday keeps its day: "Sat 5:00am"', () => {
    const sunday = at('2026-12-20T04:00:00Z') // Sun noon Perth
    const [p] = boardParts([{ market: 'US', asOf: '2026-12-18T21:00:00Z' }], sunday, { holidays: null })
    expect(p.text).toBe('US closed, last Sat 5:00am')
    expect(p.text).toContain('Sat 5:00am')
  })

  it.each([null, 'not a time'])('a missing or garbage price time (%s) is [NO DATA], with no digits and not late', (asOf) => {
    const [p] = boardParts([{ market: 'US', asOf }], US_OPEN_THU, { holidays: null })
    expect(p.text).toBe('US [NO DATA: no price time]')
    expect(p.text).not.toMatch(/\d/)
    expect(p.late).toBe(false)
  })

  it('an index stamped after trading ended (Nasdaq 100 settlement, 6:15am) shows the close, 5:00am', () => {
    const us = (asOf: string, holidays: Holidays | null = null) => boardParts([{ market: 'US', asOf }], US_PAUSE_THU, { holidays })[0].text
    expect(us('2026-12-16T22:15:59Z')).toBe('US closed, last 5:00am')
    // a price from before the close keeps its own time
    expect(us('2026-12-16T20:58:00Z')).toBe('US closed, last 4:58am')
    // an early close (1:00pm in New York) is the close of that day
    expect(us('2026-12-16T22:15:59Z', { US: { early: { '2026-12-16': '13:00' } } })).toBe('US closed, last 2:00am')
  })

  it('long form, closed market: says both the last price and when it opens', () => {
    const [night] = boardParts([{ market: 'US', asOf: '2026-12-16T21:00:00Z' }], PERTH_NOON_THU, { holidays: null, long: true })
    expect(night.text).toBe('US overnight trading, chart to 5:00am · main session opens 10:30pm')
    const [p] = boardParts([{ market: 'US', asOf: '2026-12-16T21:00:00Z' }], US_PAUSE_THU, { holidays: null, long: true })
    expect(p.text).toContain('last price 5:00am')
    expect(p.text).toContain('opens 10:30pm')
    expect(p.text).toBe('US closed, last price 5:00am · opens 10:30pm')
  })

  it('a holiday in the fixture makes a US session that would be open closed', () => {
    const holidays: Holidays = { US: { closed: { '2026-12-17': 'Test holiday' } } }
    const [p] = boardParts([{ market: 'US', asOf: '2026-12-17T14:50:00Z' }], US_OPEN_THU, { holidays })
    expect(p.open).toBe(false)
    expect(p.late).toBe(false)
  })
})
