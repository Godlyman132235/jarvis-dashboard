// US trading outside 9:30am-4pm: overnight, pre-market, after hours (23 hours a day, 5 days a week).
// Every instant below is a UTC time worked out by hand from the New York clock, never by calling the code under test:
//   winter (EST, UTC-5): New York clock + 5 hours = UTC     e.g. 09:30 NY = 14:30Z
//   summer (EDT, UTC-4): New York clock + 4 hours = UTC     e.g. 09:30 NY = 13:30Z
// Calendar (checked by hand): Sun 13 Dec 2026 -> Tue 15 Dec, Thu 24 Dec (half day, 13:00), Fri 25 Dec (Christmas), Sat 26 Dec;
// Mon 18 Jan 2027 (Martin Luther King Jr. Day); Mon 5 Jul 2027 (Independence Day, observed), Tue 13 Jul 2027.
// Hours: overnight 21:00-04:00 (from 21:00 it counts as the NEXT day), pre-market 04:00-09:30, main session 09:30-16:00
// (+15 min grace, so no outside session until 16:15), after hours 16:15-20:00 (13:15-17:00 on a half day), 20:00-21:00 pause.
import { describe, expect, it, vi, afterEach } from 'vitest'
import holidaysJson from '../../../jobs/market-holidays.json'
import type { Holidays } from '../lib/alerts'
import type { Quote } from '../lib/market'
import { extendedFor, extendedQuote, usExtended, type Extended } from './session'

const HOLIDAYS = holidaysJson as unknown as Holidays
const at = (iso: string) => Date.parse(iso)

afterEach(() => {
  vi.useRealTimers()
})

type Row = readonly [label: string, utc: string, want: Extended | null]

/** One test per row: the New York time in words, the UTC instant, and what is running then. */
const rows = (list: Row[], holidays: Holidays | null = HOLIDAYS) =>
  it.each(list)('%s = %s -> %s', (_label, utc, want) => {
    expect(usExtended(at(utc), holidays)).toBe(want)
  })

/** Count what is running in each of the 1440 minutes of one New York day, from its midnight (given as UTC). */
function tally(midnightUtc: string, holidays: Holidays | null = HOLIDAYS) {
  const start = at(midnightUtc)
  const n = { overnight: 0, 'pre-market': 0, 'after hours': 0, none: 0 }
  for (let i = 0; i < 1440; i++) n[usExtended(start + i * 60_000, holidays) ?? 'none']++
  return n
}

describe('the holiday list the tests below rely on', () => {
  it('has Christmas 2026, Thanksgiving 2026, Martin Luther King Day 2027 and Independence Day 2027 closed; 27 Nov and 24 Dec 2026 close at 13:00', () => {
    // guards the fixtures: if jobs/market-holidays.json is re-checked and changes, this says so clearly
    expect(HOLIDAYS.US?.closed?.['2026-12-25']).toBe('Christmas Day')
    expect(HOLIDAYS.US?.closed?.['2026-11-26']).toBe('Thanksgiving Day')
    expect(HOLIDAYS.US?.closed?.['2027-01-18']).toBe('Martin Luther King Jr. Day')
    expect(HOLIDAYS.US?.closed?.['2027-07-05']).toBe('Independence Day (observed)')
    expect(HOLIDAYS.US?.early?.['2026-12-24']).toBe('13:00')
    expect(HOLIDAYS.US?.early?.['2026-11-27']).toBe('13:00')
    // and the normal days used are not on it
    for (const d of ['2026-12-15', '2026-12-16', '2026-12-18', '2026-12-23', '2027-01-19', '2027-07-13']) {
      expect(HOLIDAYS.US?.closed?.[d]).toBeUndefined()
    }
  })
})

describe('usExtended(): a normal winter day (Tue 15 Dec 2026, EST, New York + 5h = UTC)', () => {
  rows([
    ['Tue 03:59 NY', '2026-12-15T08:59:00Z', 'overnight'],
    ['Tue 04:00 NY', '2026-12-15T09:00:00Z', 'pre-market'],
    ['Tue 06:00 NY', '2026-12-15T11:00:00Z', 'pre-market'],
    ['Tue 09:29 NY', '2026-12-15T14:29:00Z', 'pre-market'],
    ['Tue 09:30 NY', '2026-12-15T14:30:00Z', null],
    ['Tue 12:00 NY', '2026-12-15T17:00:00Z', null],
    ['Tue 16:00 NY', '2026-12-15T21:00:00Z', null],
    ['Tue 16:14 NY', '2026-12-15T21:14:00Z', null],
    ['Tue 16:15 NY', '2026-12-15T21:15:00Z', 'after hours'],
    ['Tue 18:00 NY', '2026-12-15T23:00:00Z', 'after hours'],
    ['Tue 19:59 NY', '2026-12-16T00:59:00Z', 'after hours'],
    ['Tue 20:00 NY', '2026-12-16T01:00:00Z', null],
    ['Tue 20:30 NY', '2026-12-16T01:30:00Z', null],
    ['Tue 20:59 NY', '2026-12-16T01:59:00Z', null],
    ['Tue 21:00 NY', '2026-12-16T02:00:00Z', 'overnight'],
    ['Tue 23:59 NY', '2026-12-16T04:59:00Z', 'overnight'],
    ['Wed 00:00 NY', '2026-12-16T05:00:00Z', 'overnight'],
    ['Wed 03:59 NY', '2026-12-16T08:59:00Z', 'overnight'],
    ['Wed 04:00 NY', '2026-12-16T09:00:00Z', 'pre-market'],
  ])

  it('minute by minute: overnight 420 (00:00-04:00 and 21:00-24:00), pre-market 330, after hours 225, nothing 465', () => {
    // 00:00 NY Tue 15 Dec = 05:00Z. Nothing = main session 09:30-16:15 (405) + the 20:00-21:00 pause (60).
    expect(tally('2026-12-15T05:00:00Z')).toEqual({ overnight: 420, 'pre-market': 330, 'after hours': 225, none: 465 })
  })
})

describe('usExtended(): a normal summer day (Tue 13 Jul 2027, EDT, New York + 4h = UTC)', () => {
  rows([
    ['Tue 03:59 NY', '2027-07-13T07:59:00Z', 'overnight'],
    ['Tue 04:00 NY', '2027-07-13T08:00:00Z', 'pre-market'],
    ['Tue 09:29 NY', '2027-07-13T13:29:00Z', 'pre-market'],
    ['Tue 09:30 NY', '2027-07-13T13:30:00Z', null],
    ['Tue 16:14 NY', '2027-07-13T20:14:00Z', null],
    ['Tue 16:15 NY', '2027-07-13T20:15:00Z', 'after hours'],
    ['Tue 19:59 NY', '2027-07-13T23:59:00Z', 'after hours'],
    ['Tue 20:00 NY', '2027-07-14T00:00:00Z', null],
    ['Tue 20:59 NY', '2027-07-14T00:59:00Z', null],
    ['Tue 21:00 NY', '2027-07-14T01:00:00Z', 'overnight'],
    ['Tue 23:59 NY', '2027-07-14T03:59:00Z', 'overnight'],
    ['Wed 04:00 NY', '2027-07-14T08:00:00Z', 'pre-market'],
  ])

  it('minute by minute: the same shape as winter (420 / 330 / 225 / 465)', () => {
    // 00:00 NY Tue 13 Jul = 04:00Z
    expect(tally('2027-07-13T04:00:00Z')).toEqual({ overnight: 420, 'pre-market': 330, 'after hours': 225, none: 465 })
  })

  it('the same UTC clock gives a different answer in summer: 13:30Z is pre-market in December (08:30 EST) but the bell in July (09:30 EDT)', () => {
    expect(usExtended(at('2026-12-15T13:30:00Z'), HOLIDAYS)).toBe('pre-market')
    expect(usExtended(at('2027-07-13T13:30:00Z'), HOLIDAYS)).toBeNull()
  })

  it('and 00:00Z is still after hours in December (19:00 EST) but the pause in July (20:00 EDT)', () => {
    expect(usExtended(at('2026-12-16T00:00:00Z'), HOLIDAYS)).toBe('after hours')
    expect(usExtended(at('2027-07-14T00:00:00Z'), HOLIDAYS)).toBeNull()
  })
})

describe('usExtended(): the weekend (closed from Fri 20:00 NY to Sun 21:00 NY)', () => {
  describe('winter: Fri 18 Dec to Mon 21 Dec 2026 (EST, +5h)', () => {
    rows([
      ['Fri 03:00 NY', '2026-12-18T08:00:00Z', 'overnight'], // the night before Friday is a trading night
      ['Fri 19:59 NY', '2026-12-19T00:59:00Z', 'after hours'],
      ['Fri 20:00 NY', '2026-12-19T01:00:00Z', null],
      ['Fri 21:00 NY', '2026-12-19T02:00:00Z', null], // from 21:00 it counts as Saturday
      ['Fri 23:59 NY', '2026-12-19T04:59:00Z', null],
      ['Sat 00:00 NY', '2026-12-19T05:00:00Z', null],
      ['Sat 04:00 NY', '2026-12-19T09:00:00Z', null],
      ['Sat 12:00 NY', '2026-12-19T17:00:00Z', null],
      ['Sat 21:00 NY', '2026-12-20T02:00:00Z', null], // counts as Sunday
      ['Sun 04:00 NY', '2026-12-20T09:00:00Z', null],
      ['Sun 09:30 NY', '2026-12-20T14:30:00Z', null],
      ['Sun 16:15 NY', '2026-12-20T21:15:00Z', null],
      ['Sun 20:59 NY', '2026-12-21T01:59:00Z', null],
      ['Sun 21:00 NY', '2026-12-21T02:00:00Z', 'overnight'], // the week opens
      ['Mon 03:59 NY', '2026-12-21T08:59:00Z', 'overnight'],
      ['Mon 04:00 NY', '2026-12-21T09:00:00Z', 'pre-market'],
    ])

    it('Friday minute by minute: overnight 240 (00:00-04:00 only: 21:00 is already Saturday), pre-market 330, after hours 225', () => {
      // 00:00 NY Fri 18 Dec = 05:00Z
      expect(tally('2026-12-18T05:00:00Z')).toEqual({ overnight: 240, 'pre-market': 330, 'after hours': 225, none: 645 })
    })

    it('Saturday has nothing, Sunday only the 3 hours of overnight from 21:00', () => {
      expect(tally('2026-12-19T05:00:00Z')).toEqual({ overnight: 0, 'pre-market': 0, 'after hours': 0, none: 1440 })
      expect(tally('2026-12-20T05:00:00Z')).toEqual({ overnight: 180, 'pre-market': 0, 'after hours': 0, none: 1260 })
    })
  })

  describe('summer: Fri 9 Jul to Mon 12 Jul 2027 (EDT, +4h)', () => {
    rows([
      ['Fri 19:59 NY', '2027-07-09T23:59:00Z', 'after hours'],
      ['Fri 20:00 NY', '2027-07-10T00:00:00Z', null],
      ['Fri 21:00 NY', '2027-07-10T01:00:00Z', null],
      ['Sat 12:00 NY', '2027-07-10T16:00:00Z', null],
      ['Sun 20:59 NY', '2027-07-12T00:59:00Z', null],
      ['Sun 21:00 NY', '2027-07-12T01:00:00Z', 'overnight'],
      ['Mon 04:00 NY', '2027-07-12T08:00:00Z', 'pre-market'],
    ])
  })

  describe('across a clock change', () => {
    rows([
      // Sun 14 Mar 2027: clocks went forward at 2am, so Sunday evening is EDT (+4h)
      ['Sun 14 Mar 20:59 NY (EDT)', '2027-03-15T00:59:00Z', null],
      ['Sun 14 Mar 21:00 NY (EDT)', '2027-03-15T01:00:00Z', 'overnight'],
      // Sun 7 Nov 2027: clocks went back at 2am, so Sunday evening is EST (+5h)
      ['Sun 7 Nov 20:59 NY (EST)', '2027-11-08T01:59:00Z', null],
      ['Sun 7 Nov 21:00 NY (EST)', '2027-11-08T02:00:00Z', 'overnight'],
    ])
  })
})

describe('usExtended(): holidays and early closes (jobs/market-holidays.json)', () => {
  describe('Christmas 2026: Thu 24 Dec is a half day (closes 13:00), Fri 25 Dec is closed (EST, +5h)', () => {
    rows([
      ['Wed 23 Dec 21:00 NY', '2026-12-24T02:00:00Z', 'overnight'], // the half day is still a trading day
      ['Thu 24 Dec 03:59 NY', '2026-12-24T08:59:00Z', 'overnight'],
      ['Thu 24 Dec 04:00 NY', '2026-12-24T09:00:00Z', 'pre-market'],
      ['Thu 24 Dec 09:29 NY', '2026-12-24T14:29:00Z', 'pre-market'],
      ['Thu 24 Dec 09:30 NY', '2026-12-24T14:30:00Z', null],
      ['Thu 24 Dec 12:59 NY', '2026-12-24T17:59:00Z', null],
      ['Thu 24 Dec 13:00 NY', '2026-12-24T18:00:00Z', null], // early close + 15 min grace
      ['Thu 24 Dec 13:14 NY', '2026-12-24T18:14:00Z', null],
      ['Thu 24 Dec 13:15 NY', '2026-12-24T18:15:00Z', 'after hours'],
      ['Thu 24 Dec 16:59 NY', '2026-12-24T21:59:00Z', 'after hours'],
      ['Thu 24 Dec 17:00 NY', '2026-12-24T22:00:00Z', null], // a normal day would run to 20:00
      ['Thu 24 Dec 19:59 NY', '2026-12-25T00:59:00Z', null],
      ['Thu 24 Dec 20:59 NY', '2026-12-25T01:59:00Z', null],
      ['Thu 24 Dec 21:00 NY', '2026-12-25T02:00:00Z', null], // the night before Christmas: from 21:00 it is Christmas
      ['Thu 24 Dec 23:59 NY', '2026-12-25T04:59:00Z', null],
    ])

    it('the same hours the day before (Wed 23 Dec) run to 20:00: 17:00 NY = 22:00Z and 19:59 NY = 00:59Z are after hours', () => {
      expect(usExtended(at('2026-12-23T22:00:00Z'), HOLIDAYS)).toBe('after hours')
      expect(usExtended(at('2026-12-24T00:59:00Z'), HOLIDAYS)).toBe('after hours')
    })

    it('Christmas Eve minute by minute: overnight only 240 (00:00-04:00), pre-market 330, after hours 225 (13:15-17:00)', () => {
      // 00:00 NY Thu 24 Dec = 05:00Z. Nothing = 09:30-13:15 (225) + 17:00-24:00 (420).
      expect(tally('2026-12-24T05:00:00Z')).toEqual({ overnight: 240, 'pre-market': 330, 'after hours': 225, none: 645 })
    })

    it('all of Fri 25 Dec has no session: every 15 minutes from 00:00 NY (05:00Z) to 23:45 NY (04:45Z on the 26th)', () => {
      const start = at('2026-12-25T05:00:00Z')
      for (let i = 0; i < 96; i++) {
        const t = start + i * 15 * 60_000
        expect(usExtended(t, HOLIDAYS), new Date(t).toISOString()).toBeNull()
      }
    })

    it('Christmas minute by minute: 1440 minutes of nothing', () => {
      expect(tally('2026-12-25T05:00:00Z')).toEqual({ overnight: 0, 'pre-market': 0, 'after hours': 0, none: 1440 })
    })

    rows([
      ['Fri 25 Dec 04:00 NY', '2026-12-25T09:00:00Z', null], // pre-market hour on a holiday
      ['Fri 25 Dec 16:30 NY', '2026-12-25T21:30:00Z', null], // after-hours time on a holiday
      ['Fri 25 Dec 21:00 NY', '2026-12-26T02:00:00Z', null], // counts as Saturday
    ])
  })

  describe('Martin Luther King Day: Mon 18 Jan 2027 (EST, +5h)', () => {
    rows([
      ['Sun 17 Jan 21:00 NY', '2027-01-18T02:00:00Z', null], // the evening before: it would be Monday's session, and Monday is closed
      ['Sun 17 Jan 23:59 NY', '2027-01-18T04:59:00Z', null],
      ['Mon 18 Jan 00:00 NY', '2027-01-18T05:00:00Z', null],
      ['Mon 18 Jan 04:00 NY', '2027-01-18T09:00:00Z', null],
      ['Mon 18 Jan 16:30 NY', '2027-01-18T21:30:00Z', null],
      ['Mon 18 Jan 20:59 NY', '2027-01-19T01:59:00Z', null],
      ['Mon 18 Jan 21:00 NY', '2027-01-19T02:00:00Z', 'overnight'], // the evening of the holiday opens for Tuesday
      ['Mon 18 Jan 23:59 NY', '2027-01-19T04:59:00Z', 'overnight'],
      ['Tue 19 Jan 03:59 NY', '2027-01-19T08:59:00Z', 'overnight'],
      ['Tue 19 Jan 04:00 NY', '2027-01-19T09:00:00Z', 'pre-market'],
    ])

    it('the holiday minute by minute: only the 3 evening hours from 21:00 (180 minutes of overnight)', () => {
      // 00:00 NY Mon 18 Jan = 05:00Z
      expect(tally('2027-01-18T05:00:00Z')).toEqual({ overnight: 180, 'pre-market': 0, 'after hours': 0, none: 1260 })
    })

    it('with holidays=null the Sunday evening is just the start of a normal week', () => {
      expect(usExtended(at('2027-01-18T02:00:00Z'), null)).toBe('overnight')
    })
  })

  describe('Independence Day (observed): Mon 5 Jul 2027 (EDT, +4h)', () => {
    rows([
      ['Sun 4 Jul 21:00 NY', '2027-07-05T01:00:00Z', null],
      ['Mon 5 Jul 04:00 NY', '2027-07-05T08:00:00Z', null],
      ['Mon 5 Jul 12:00 NY', '2027-07-05T16:00:00Z', null],
      ['Mon 5 Jul 20:59 NY', '2027-07-06T00:59:00Z', null],
      ['Mon 5 Jul 21:00 NY', '2027-07-06T01:00:00Z', 'overnight'],
      ['Tue 6 Jul 04:00 NY', '2027-07-06T08:00:00Z', 'pre-market'],
    ])
  })

  describe('Thanksgiving 2026: Thu 26 Nov closed, Fri 27 Nov half day (EST, +5h)', () => {
    rows([
      ['Wed 25 Nov 21:00 NY', '2026-11-26T02:00:00Z', null], // would be Thanksgiving's session
      ['Thu 26 Nov 10:00 NY', '2026-11-26T15:00:00Z', null],
      ['Thu 26 Nov 20:59 NY', '2026-11-27T01:59:00Z', null],
      ['Thu 26 Nov 21:00 NY', '2026-11-27T02:00:00Z', 'overnight'], // the half day opens the evening before
      ['Fri 27 Nov 13:14 NY', '2026-11-27T18:14:00Z', null],
      ['Fri 27 Nov 13:15 NY', '2026-11-27T18:15:00Z', 'after hours'],
      ['Fri 27 Nov 16:59 NY', '2026-11-27T21:59:00Z', 'after hours'],
      ['Fri 27 Nov 17:00 NY', '2026-11-27T22:00:00Z', null],
    ])
  })

  describe('with holidays=null (no list) every weekday is a normal day', () => {
    rows(
      [
        ['Thu 24 Dec 13:30 NY', '2026-12-24T18:30:00Z', null], // main session until 16:15 without the half day
        ['Thu 24 Dec 17:30 NY', '2026-12-24T22:30:00Z', 'after hours'],
        ['Thu 24 Dec 21:00 NY', '2026-12-25T02:00:00Z', 'overnight'],
        ['Fri 25 Dec 04:00 NY', '2026-12-25T09:00:00Z', 'pre-market'],
        ['Fri 25 Dec 16:30 NY', '2026-12-25T21:30:00Z', 'after hours'],
        ['Fri 25 Dec 21:00 NY', '2026-12-26T02:00:00Z', null], // weekends still count
      ],
      null,
    )
  })
})

describe('usExtended(): inputs', () => {
  it('accepts a Date as well as a number', () => {
    expect(usExtended(new Date('2026-12-16T02:00:00Z'), HOLIDAYS)).toBe('overnight')
    expect(usExtended(new Date('2026-12-16T01:59:00Z'), HOLIDAYS)).toBeNull()
  })

  it('uses the real holiday list when none is passed', () => {
    // Fri 25 Dec 16:30 NY = 21:30Z: Christmas with the real list, an ordinary after-hours time without one
    expect(usExtended(at('2026-12-25T21:30:00Z'))).toBeNull()
    expect(usExtended(at('2026-12-25T21:30:00Z'), null)).toBe('after hours')
  })

  it('uses the real clock when no time is passed', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-16T02:30:00Z')) // Tue 21:30 NY
    expect(usExtended()).toBe('overnight')
    vi.setSystemTime(new Date('2026-12-16T11:00:00Z')) // Wed 06:00 NY
    expect(usExtended()).toBe('pre-market')
    vi.setSystemTime(new Date('2026-12-16T16:00:00Z')) // Wed 11:00 NY
    expect(usExtended()).toBeNull()
    vi.setSystemTime(new Date('2026-12-16T22:00:00Z')) // Wed 17:00 NY
    expect(usExtended()).toBe('after hours')
  })

  it('reads closed days and early closes from whatever list it is given', () => {
    // Tue 15 Dec 2026 closed by an invented list (so Tue 06:00 NY = 11:00Z and Mon 21:00 NY = 02:00Z on Tue are both empty)
    const closedTue: Holidays = { US: { closed: { '2026-12-15': 'Test closure' } } }
    expect(usExtended(at('2026-12-15T11:00:00Z'), closedTue)).toBeNull() // Tue 06:00 NY would be pre-market
    expect(usExtended(at('2026-12-15T11:00:00Z'), HOLIDAYS)).toBe('pre-market')
    expect(usExtended(at('2026-12-15T02:00:00Z'), closedTue)).toBeNull() // Mon 21:00 NY: next day is Tue
    // Tue 15 Dec 2026 closing at 12:00: grace to 12:15 (17:15Z), after hours to 17:00 (22:00Z)
    const earlyTue: Holidays = { US: { early: { '2026-12-15': '12:00' } } }
    expect(usExtended(at('2026-12-15T17:14:00Z'), earlyTue)).toBeNull()
    expect(usExtended(at('2026-12-15T17:15:00Z'), earlyTue)).toBe('after hours')
    expect(usExtended(at('2026-12-15T21:59:00Z'), earlyTue)).toBe('after hours')
    expect(usExtended(at('2026-12-15T22:00:00Z'), earlyTue)).toBeNull()
  })

  it('an empty list means no holidays', () => {
    expect(usExtended(at('2026-12-25T21:30:00Z'), {})).toBe('after hours')
  })
})

describe('extendedFor(): US shares only', () => {
  // one instant per kind of moment, all on Tue 15 / Wed 16 Dec 2026 (EST, +5h)
  const overnight = '2026-12-16T02:30:00Z' // Tue 21:30 NY
  const preMarket = '2026-12-16T11:00:00Z' // Wed 06:00 NY
  const main = '2026-12-16T16:00:00Z' // Wed 11:00 NY
  const afterHours = '2026-12-16T22:00:00Z' // Wed 17:00 NY
  const pause = '2026-12-17T01:30:00Z' // Wed 20:30 NY
  const saturday = '2026-12-19T17:00:00Z' // Sat 12:00 NY
  const christmas = '2026-12-25T21:30:00Z' // Fri 25 Dec 16:30 NY

  it.each([
    ['overnight', overnight],
    ['pre-market', preMarket],
    ['after hours', afterHours],
  ] as const)('US shares and ETFs get the %s session', (kind, utc) => {
    for (const s of ['NVDA', 'AAPL', 'BRK-B', 'SPY']) expect(extendedFor(s, at(utc), HOLIDAYS), s).toBe(kind)
  })

  it.each([
    ['the main session', main],
    ['the 8pm-9pm pause', pause],
    ['a Saturday', saturday],
    ['Christmas', christmas],
  ])('US shares have nothing outside hours during %s', (_what, utc) => {
    expect(extendedFor('NVDA', at(utc), HOLIDAYS)).toBeNull()
  })

  it.each([
    ['the Nasdaq-100 index', '^NDX'],
    ['the S&P 500 index', '^GSPC'],
    ['the ASX 200 index', '^AXJO'],
    ['an ASX share', 'CBA.AX'],
    ['a lower-case ASX share', 'cba.ax'],
    ['a London share', 'VOD.L'],
    ['a currency pair', 'AUDUSD=X'],
    ['bitcoin', 'BTC-USD'],
    ['ethereum in dollars', 'ETH-USD'],
    ['ethereum in Australian dollars', 'ETH-AUD'],
    ['a future', 'GC=F'],
    ['the "my holdings" line', 'mine'],
  ])('%s (%s) never has an outside-hours session', (_what, symbol) => {
    for (const utc of [overnight, preMarket, afterHours]) expect(extendedFor(symbol, at(utc), HOLIDAYS), `${symbol} at ${utc}`).toBeNull()
  })

  it('accepts a Date, holidays=null, and the real clock', () => {
    expect(extendedFor('NVDA', new Date(overnight), HOLIDAYS)).toBe('overnight')
    expect(extendedFor('NVDA', at(christmas), null)).toBe('after hours')
    vi.useFakeTimers()
    vi.setSystemTime(new Date(afterHours))
    expect(extendedFor('NVDA')).toBe('after hours')
    expect(extendedFor('^NDX')).toBeNull()
  })
})

describe('extendedQuote(): the outside-hours price to show now', () => {
  // NVDA with the numbers from the proxy test: close 123.28, newest price 127.22 (+3.94, +3.196%)
  const quote = (over: Partial<Quote> = {}): Quote => ({
    symbol: 'NVDA',
    name: 'NVIDIA Corporation',
    exchange: 'NasdaqGS',
    currency: 'USD',
    price: 123.28,
    prevClose: 119.22,
    change: 4.06,
    changePct: 3.4055,
    dayHigh: null,
    dayLow: null,
    volume: null,
    high52: null,
    low52: null,
    tz: 'America/New_York',
    asOf: '2026-12-16T21:00:00.000Z', // 16:00 NY on Wed 16 Dec
    fetched: '2026-12-17T02:00:00.000Z',
    source: 'Yahoo Finance',
    delayed: false,
    suspect: false,
    ext: { price: 127.22, change: 3.94, changePct: 3.196 },
    ...over,
  })
  const ext = { price: 127.22, changePct: 3.196 }

  describe('a good quote, fetched in the session that is running now', () => {
    it('overnight (EST): fetched Wed 21:20 NY (Thu 02:20Z), now 21:30 NY', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-17T02:20:00Z' }), at('2026-12-17T02:30:00Z'), HOLIDAYS)).toEqual({ kind: 'overnight', ...ext })
    })

    it('pre-market (EST): fetched Wed 05:55 NY (10:55Z), now 06:00 NY', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-16T10:55:00Z' }), at('2026-12-16T11:00:00Z'), HOLIDAYS)).toEqual({ kind: 'pre-market', ...ext })
    })

    it('after hours (EST): fetched Wed 16:50 NY (21:50Z), now 17:00 NY', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-16T21:50:00Z' }), at('2026-12-16T22:00:00Z'), HOLIDAYS)).toEqual({ kind: 'after hours', ...ext })
    })

    it('after hours (EDT): fetched Tue 13 Jul 2027 16:50 NY (20:50Z), now 17:00 NY (21:00Z)', () => {
      expect(extendedQuote(quote({ fetched: '2027-07-13T20:50:00Z' }), at('2027-07-13T21:00:00Z'), HOLIDAYS)).toEqual({ kind: 'after hours', ...ext })
    })

    it('gives the outside-hours price and move, not the official close (price 123.28, +3.4055%)', () => {
      const r = extendedQuote(quote({ fetched: '2026-12-16T21:50:00Z' }), at('2026-12-16T22:00:00Z'), HOLIDAYS)
      expect(r?.price).toBe(127.22)
      expect(r?.changePct).toBe(3.196)
      expect(Object.keys(r ?? {}).sort()).toEqual(['changePct', 'kind', 'price'])
    })

    it('a fall is passed on as a negative percentage', () => {
      const down = quote({ fetched: '2026-12-16T21:50:00Z', ext: { price: 120, change: -3.28, changePct: -2.6606 } })
      expect(extendedQuote(down, at('2026-12-16T22:00:00Z'), HOLIDAYS)).toEqual({ kind: 'after hours', price: 120, changePct: -2.6606 })
    })

    it('one overnight session spans midnight: fetched Tue 23:55 NY (04:55Z), now Wed 00:05 NY (05:05Z)', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-16T04:55:00Z' }), at('2026-12-16T05:05:00Z'), HOLIDAYS)).toEqual({ kind: 'overnight', ...ext })
    })

    it('and the weekend-opening one too: fetched Sun 23:55 NY (Mon 04:55Z), now Mon 00:05 NY (05:05Z)', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-21T04:55:00Z' }), at('2026-12-21T05:05:00Z'), HOLIDAYS)).toEqual({ kind: 'overnight', ...ext })
    })
  })

  describe('nothing to show', () => {
    const now = at('2026-12-16T22:00:00Z') // Wed 17:00 NY, after hours
    const fetched = '2026-12-16T21:50:00Z' // Wed 16:50 NY, after hours

    it('no ext on the quote (shares closed at the official price, or the proxy had nothing newer)', () => {
      expect(extendedQuote(quote({ fetched, ext: undefined }), now, HOLIDAYS)).toBeNull()
    })

    it('the quote is stale (the last fetch failed): never shown as live', () => {
      expect(extendedQuote(quote({ fetched, stale: true }), now, HOLIDAYS)).toBeNull()
      // and the same quote is shown when it is not stale
      expect(extendedQuote(quote({ fetched, stale: false }), now, HOLIDAYS)).toEqual({ kind: 'after hours', ...ext })
      expect(extendedQuote(quote({ fetched }), now, HOLIDAYS)).toEqual({ kind: 'after hours', ...ext })
    })

    it('fetched in the main session, now after hours: the price is the official one, not an outside-hours price', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-16T20:00:00Z' }), now, HOLIDAYS)).toBeNull() // Wed 15:00 NY
    })

    it('fetched in the 8pm-9pm pause, now overnight', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-17T01:30:00Z' }), at('2026-12-17T02:30:00Z'), HOLIDAYS)).toBeNull() // Wed 20:30 NY -> 21:30 NY
    })

    it('fetched in a different outside session: overnight, now pre-market', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-16T07:00:00Z' }), at('2026-12-16T11:00:00Z'), HOLIDAYS)).toBeNull() // Wed 02:00 NY -> 06:00 NY
    })

    it('fetched in a different outside session: pre-market, now after hours', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-16T11:00:00Z' }), now, HOLIDAYS)).toBeNull() // Wed 06:00 NY -> 17:00 NY
    })

    it('fetched after hours, now overnight', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-16T21:50:00Z' }), at('2026-12-17T02:30:00Z'), HOLIDAYS)).toBeNull() // Wed 16:50 NY -> 21:30 NY
    })

    it('boundaries of the fetch time: one minute before a session starts is a different session, the first minute is the same', () => {
      const cases: Array<[string, string, string, Extended | null]> = [
        // [what, fetched, now, want kind]
        ['overnight 21:00 NY: 20:59 NY is the pause', '2026-12-17T01:59:00Z', '2026-12-17T02:05:00Z', null],
        ['overnight 21:00 NY: 21:00 NY is the session', '2026-12-17T02:00:00Z', '2026-12-17T02:05:00Z', 'overnight'],
        ['pre-market 04:00 NY: 03:59 NY is still overnight', '2026-12-16T08:59:00Z', '2026-12-16T09:05:00Z', null],
        ['pre-market 04:00 NY: 04:00 NY is the session', '2026-12-16T09:00:00Z', '2026-12-16T09:05:00Z', 'pre-market'],
        ['after hours 16:15 NY: 16:14 NY is the end of the main session', '2026-12-16T21:14:00Z', '2026-12-16T21:20:00Z', null],
        ['after hours 16:15 NY: 16:15 NY is the session', '2026-12-16T21:15:00Z', '2026-12-16T21:20:00Z', 'after hours'],
        ['after hours ends 20:00 NY: fetched 19:59 NY, now 19:59 NY', '2026-12-17T00:59:00Z', '2026-12-17T00:59:00Z', 'after hours'],
        ['after hours ends 20:00 NY: now 20:00 NY has nothing', '2026-12-17T00:59:00Z', '2026-12-17T01:00:00Z', null],
      ]
      for (const [what, f, n, kind] of cases) {
        const r = extendedQuote(quote({ fetched: f }), at(n), HOLIDAYS)
        expect(r === null ? null : r.kind, what).toBe(kind)
      }
    })

    it('an old lookup is not live: 15 minutes is still shown, a second more is not', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-16T21:45:00Z' }), now, HOLIDAYS)).toEqual({ kind: 'after hours', ...ext })
      expect(extendedQuote(quote({ fetched: '2026-12-16T21:44:59Z' }), now, HOLIDAYS)).toBeNull()
    })

    it('a price fetched a day earlier in the same part of the day is a different session (Tue 16:30 NY seen on Wed 17:00 NY)', () => {
      // Tue 15 Dec 16:30 NY = 21:30Z and Wed 16 Dec 17:00 NY = 22:00Z are both "after hours" but 24.5 hours apart:
      // Tuesday's price must not be shown as Wednesday's live price.
      expect(extendedQuote(quote({ fetched: '2026-12-15T21:30:00Z' }), now, HOLIDAYS)).toBeNull()
    })

    it.each([
      ['the main session', '2026-12-16T16:00:00Z'], // Wed 11:00 NY
      ['the 8pm-9pm pause', '2026-12-17T01:30:00Z'], // Wed 20:30 NY
      ['a Saturday', '2026-12-19T17:00:00Z'], // Sat 12:00 NY
      ['Christmas Day', '2026-12-25T21:30:00Z'], // Fri 16:30 NY
    ])('now is %s: nothing, even with a fresh ext', (_what, nowUtc) => {
      expect(extendedQuote(quote({ fetched: nowUtc }), at(nowUtc), HOLIDAYS)).toBeNull()
    })

    it.each([
      ['an ASX share', 'CBA.AX'],
      ['the Nasdaq-100 index', '^NDX'],
      ['the S&P 500 index', '^GSPC'],
      ['bitcoin', 'BTC-USD'],
      ['a currency pair', 'AUDUSD=X'],
    ])('%s (%s) never shows an outside-hours price, even if it carries an ext', (_what, symbol) => {
      expect(extendedQuote(quote({ symbol, fetched }), now, HOLIDAYS)).toBeNull()
    })
  })

  describe('inputs', () => {
    it('accepts a Date for now', () => {
      expect(extendedQuote(quote({ fetched: '2026-12-16T21:50:00Z' }), new Date('2026-12-16T22:00:00Z'), HOLIDAYS)).toEqual({ kind: 'after hours', ...ext })
    })

    it('uses the real holiday list when none is passed, and none when holidays=null', () => {
      // Christmas Day 16:50 NY (21:50Z): fetched and now both inside the "after hours" time of day
      const q = quote({ fetched: '2026-12-25T21:50:00Z' })
      expect(extendedQuote(q, at('2026-12-25T22:00:00Z'))).toBeNull()
      expect(extendedQuote(q, at('2026-12-25T22:00:00Z'), null)).toEqual({ kind: 'after hours', ...ext })
    })

    it('uses the real clock when no time is passed', () => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-16T22:00:00Z')) // Wed 17:00 NY
      expect(extendedQuote(quote({ fetched: '2026-12-16T21:50:00Z' }))).toEqual({ kind: 'after hours', ...ext })
      vi.setSystemTime(new Date('2026-12-16T16:00:00Z')) // Wed 11:00 NY
      expect(extendedQuote(quote({ fetched: '2026-12-16T21:50:00Z' }))).toBeNull()
    })
  })
})
