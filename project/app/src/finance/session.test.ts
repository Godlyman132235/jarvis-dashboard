// Market session label: "US closed · opens Mon 10:30pm" (Perth time), the next-open search, and which
// chart line belongs to which market. All times are written as UTC instants; Perth is UTC+8 all year.
//
// Reference points (checked by hand):
//   ASX opens 10:00 Sydney  = 23:00Z (summer, AEDT UTC+11)   = 00:00Z (winter, AEST UTC+10)
//   US  opens  9:30 NewYork = 14:30Z (winter, EST UTC-5)     = 13:30Z (summer, EDT UTC-4)
import { describe, expect, it, vi, afterEach } from 'vitest'
import holidaysJson from '../../../jobs/market-holidays.json'
import type { Holidays } from '../lib/alerts'
import { marketState } from '../lib/alerts'
import { lineMarket, nextOpen, perthWhen, session } from './session'

const HOLIDAYS = holidaysJson as unknown as Holidays
const at = (iso: string) => Date.parse(iso)
const iso = (d: Date | null) => (d ? d.toISOString() : null)

afterEach(() => {
  vi.useRealTimers()
})

describe('session(): weekend (Sun 13 Dec 2026, 11:00am Perth)', () => {
  const now = at('2026-12-13T03:00:00Z')

  it('US is closed and opens Monday 10:30pm Perth', () => {
    const s = session('US', now)
    expect(s).toEqual({ market: 'US', open: false, text: 'US closed · opens Mon 10:30pm' })
  })

  it('ASX is closed and opens Monday 7:00am Perth (10:00 Sydney summer time)', () => {
    const s = session('ASX', now)
    expect(s).toEqual({ market: 'ASX', open: false, text: 'ASX closed · opens Mon 7:00am' })
  })

  it('nextOpen(US) is Mon 14 Dec 09:30 New York = 14:30Z', () => {
    expect(iso(nextOpen('US', now))).toBe('2026-12-14T14:30:00.000Z')
  })

  it('nextOpen(ASX) is Mon 14 Dec 10:00 Sydney = 23:00Z on Sunday', () => {
    expect(iso(nextOpen('ASX', now))).toBe('2026-12-13T23:00:00.000Z')
  })

  it('a weekend is not labelled as a holiday', () => {
    expect(session('US', now).text).not.toContain('holiday')
    expect(session('ASX', now).text).not.toContain('holiday')
  })
})

describe('session(): Monday 14 Dec 2026, 11:00am Perth', () => {
  const now = at('2026-12-14T03:00:00Z')

  it('ASX is open (14:00 in Sydney) and says quotes are delayed', () => {
    expect(session('ASX', now)).toEqual({ market: 'ASX', open: true, text: 'ASX open · ~20 min delayed' })
  })

  it('US is still closed (Sunday night in New York); opens later the same Perth day, so no weekday', () => {
    expect(session('US', now)).toEqual({ market: 'US', open: false, text: 'US closed · opens 10:30pm' })
  })
})

describe('session(): US during the session', () => {
  it('Tue 15 Dec 2026 15:00Z (10:00 New York) is open', () => {
    expect(session('US', at('2026-12-15T15:00:00Z'))).toEqual({ market: 'US', open: true, text: 'US open' })
  })

  it('the bell: 14:29Z is closed, 14:30Z is open (winter)', () => {
    expect(session('US', at('2026-12-15T14:29:00Z')).open).toBe(false)
    expect(session('US', at('2026-12-15T14:30:00Z')).open).toBe(true)
  })

  it('accepts a Date as well as a number', () => {
    expect(session('US', new Date('2026-12-15T15:00:00Z')).text).toBe('US open')
  })

  it('uses the real clock when no time is passed', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'))
    expect(session('US').text).toBe('US open')
    vi.setSystemTime(new Date('2026-12-13T03:00:00Z'))
    expect(session('US').text).toBe('US closed · opens Mon 10:30pm')
  })
})

describe('session(): holidays from jobs/market-holidays.json', () => {
  it('the file lists Christmas 2026 for both markets', () => {
    // guards the fixtures below: if the file is re-checked and changes, these tests say so clearly
    expect(HOLIDAYS.US?.closed?.['2026-12-25']).toBe('Christmas Day')
    expect(HOLIDAYS.ASX?.closed?.['2026-12-25']).toBe('Christmas Day')
    expect(HOLIDAYS.ASX?.closed?.['2026-12-28']).toBe('Boxing Day (substitute)')
  })

  describe('US, Fri 25 Dec 2026 (Christmas Day)', () => {
    const now = at('2026-12-25T15:00:00Z') // 10:00 in New York, would be mid-session on a normal day

    it('is closed, names the holiday, and opens Monday 10:30pm Perth', () => {
      expect(session('US', now)).toEqual({
        market: 'US',
        open: false,
        text: 'US closed (holiday: Christmas Day) · opens Mon 10:30pm',
      })
    })

    it('next open skips Christmas and the weekend: Mon 28 Dec 09:30 New York = 14:30Z', () => {
      expect(iso(nextOpen('US', now))).toBe('2026-12-28T14:30:00.000Z')
    })

    it('from Christmas Eve evening, next open is still Monday, not Friday', () => {
      expect(iso(nextOpen('US', at('2026-12-24T22:00:00Z')))).toBe('2026-12-28T14:30:00.000Z')
    })

    it('with holidays=null the same instant is a normal trading day', () => {
      expect(session('US', now, null)).toEqual({ market: 'US', open: true, text: 'US open' })
    })

    it('with holidays=null, Christmas Eve evening opens the next morning (Fri 25 Dec 14:30Z)', () => {
      expect(iso(nextOpen('US', at('2026-12-24T22:00:00Z'), null))).toBe('2026-12-25T14:30:00.000Z')
    })
  })

  describe('ASX, Fri 25 Dec 2026 (Christmas Day, 09:00 in Sydney)', () => {
    const now = at('2026-12-24T22:00:00Z') // Perth Fri 6:00am

    it('is closed, names the holiday, and skips Christmas, the weekend and Boxing Day (substitute)', () => {
      expect(session('ASX', now)).toEqual({
        market: 'ASX',
        open: false,
        text: 'ASX closed (holiday: Christmas Day) · opens Tue 7:00am',
      })
    })

    it('next open is Tue 29 Dec 10:00 Sydney = 23:00Z on Monday 28 Dec', () => {
      expect(iso(nextOpen('ASX', now))).toBe('2026-12-28T23:00:00.000Z')
    })

    it('with holidays=null it is just "before the open" and opens at 7:00am the same Perth day', () => {
      expect(session('ASX', now, null)).toEqual({ market: 'ASX', open: false, text: 'ASX closed · opens 7:00am' })
      expect(iso(nextOpen('ASX', now, null))).toBe('2026-12-24T23:00:00.000Z')
    })

    it('with holidays=null Christmas morning at 11:00 Sydney would be open', () => {
      expect(session('ASX', at('2026-12-25T00:00:00Z'), null).open).toBe(true) // 11:00 AEDT
      expect(session('ASX', at('2026-12-25T00:00:00Z')).open).toBe(false)
    })
  })

  describe('early close (not a holiday)', () => {
    it('US half day Thu 24 Dec 2026: open at 10:00 New York, closed by 14:00 New York', () => {
      expect(session('US', at('2026-12-24T15:00:00Z')).open).toBe(true) // 10:00 EST
      const after = session('US', at('2026-12-24T19:30:00Z')) // 14:30 EST, past the 13:00 early close + 15 min grace
      expect(after.open).toBe(false)
      expect(after.text).not.toContain('holiday')
    })
  })

  describe('every weekday "closed" date in the file', () => {
    // Noon-ish local time for each market, chosen so the instant is on that calendar date in both DST states:
    //   US 16:30Z = 11:30 EDT or 10:30 EST; ASX 01:30Z = 12:30 AEDT or 11:30 AEST
    const probe: Record<'US' | 'ASX', string> = { US: 'T16:30:00Z', ASX: 'T01:30:00Z' }
    const isWeekday = (d: string) => {
      const w = new Date(`${d}T12:00:00Z`).getUTCDay()
      return w >= 1 && w <= 5
    }

    for (const m of ['US', 'ASX'] as const) {
      const closed = Object.entries(HOLIDAYS[m]?.closed ?? {}).filter(([d]) => isWeekday(d))

      it(`${m}: has weekday holidays to check`, () => {
        expect(closed.length).toBeGreaterThan(10)
      })

      it.each(closed)(`${m} %s (%s): closed with the name in the text, next open lands on a later trading day`, (date, name) => {
        const now = at(`${date}${probe[m]}`)
        const s = session(m, now)
        expect(s.open).toBe(false)
        expect(s.text).toContain(`(holiday: ${name})`)
        // same instant on a normal calendar is open, so the holiday is the only reason it is closed
        expect(session(m, now, null).open).toBe(true)
        // next open is on a different, later local date and is itself open
        const next = nextOpen(m, now)
        expect(next).not.toBeNull()
        const ms = marketState(m, next as Date, HOLIDAYS)
        expect(ms.open).toBe(true)
        expect(ms.date > date).toBe(true)
      })
    }
  })
})

describe('session(): daylight saving', () => {
  it('US before DST starts (Fri 12 Mar 2027): opens 14:30Z = 10:30pm Perth', () => {
    const now = at('2027-03-12T03:00:00Z') // Thu night in New York, still EST
    expect(iso(nextOpen('US', now))).toBe('2027-03-12T14:30:00.000Z')
    expect(session('US', now).text).toBe('US closed · opens 10:30pm')
  })

  it('US after DST starts (Sun 14 Mar 2027): opens 13:30Z = 9:30pm Perth', () => {
    const now = at('2027-03-16T03:00:00Z') // Mon night in New York, now EDT
    expect(iso(nextOpen('US', now))).toBe('2027-03-16T13:30:00.000Z')
    expect(session('US', now).text).toBe('US closed · opens 9:30pm')
  })

  it('US bell moves by an hour of UTC: 13:29Z closed, 13:30Z open on Tue 16 Mar 2027', () => {
    expect(session('US', at('2027-03-16T13:29:00Z')).open).toBe(false)
    expect(session('US', at('2027-03-16T13:30:00Z')).open).toBe(true)
  })

  it('ASX before DST ends (Wed 31 Mar 2027): opens 23:00Z = 7:00am Perth', () => {
    const now = at('2027-03-30T21:00:00Z') // Sydney Wed 08:00 AEDT
    expect(iso(nextOpen('ASX', now))).toBe('2027-03-30T23:00:00.000Z')
    expect(session('ASX', now).text).toBe('ASX closed · opens 7:00am')
  })

  it('ASX after DST ends (Sun 4 Apr 2027): opens 00:00Z = 8:00am Perth', () => {
    const now = at('2027-04-05T22:00:00Z') // Sydney Tue 08:00 AEST
    expect(iso(nextOpen('ASX', now))).toBe('2027-04-06T00:00:00.000Z')
    expect(session('ASX', now).text).toBe('ASX closed · opens 8:00am')
  })

  it('ASX is open at 01:00Z on Tue 6 Apr 2027 (11:00 AEST)', () => {
    expect(session('ASX', at('2027-04-06T01:00:00Z'))).toEqual({
      market: 'ASX',
      open: true,
      text: 'ASX open · ~20 min delayed',
    })
  })

  it('ASX bell moves by an hour of UTC: 23:30Z (09:30 AEST on 6 Apr) closed, 00:00Z open', () => {
    expect(session('ASX', at('2027-04-05T23:30:00Z')).open).toBe(false)
    expect(session('ASX', at('2027-04-06T00:00:00Z')).open).toBe(true)
  })
})

describe('nextOpen()', () => {
  it('accepts a number or a Date and returns the same instant', () => {
    const n = at('2026-12-13T03:00:00Z')
    expect(iso(nextOpen('US', n))).toBe(iso(nextOpen('US', new Date(n))))
  })

  it('rounds a mid-half-hour time up to the next half hour before searching', () => {
    // 22:47Z Sun is 17:47 New York; first open slot is still Monday 14:30Z
    expect(iso(nextOpen('US', at('2026-12-13T22:47:13Z')))).toBe('2026-12-14T14:30:00.000Z')
  })

  it('returns null when nothing opens inside 8 days (holiday list that closes every day)', () => {
    const allClosed: Holidays = { US: { closed: {} } }
    const days: Record<string, string> = {}
    for (let i = 0; i < 12; i++) days[new Date(Date.UTC(2026, 11, 13 + i)).toISOString().slice(0, 10)] = 'Test closure'
    allClosed.US!.closed = days
    const now = at('2026-12-13T03:00:00Z')
    expect(nextOpen('US', now, allClosed)).toBeNull()
    // and the label then has no "opens" part
    expect(session('US', now, allClosed).text).toBe('US closed')
  })
})

describe('perthWhen()', () => {
  it('same Perth day: just the clock, lowercase, no space', () => {
    const d = new Date('2026-12-14T14:30:00Z') // Mon 22:30 Perth
    expect(perthWhen(d, at('2026-12-14T03:00:00Z'))).toBe('10:30pm')
  })

  it('different Perth day: weekday and clock', () => {
    const d = new Date('2026-12-14T14:30:00Z') // Mon 22:30 Perth
    expect(perthWhen(d, at('2026-12-13T03:00:00Z'))).toBe('Mon 10:30pm')
  })

  it('morning times keep minutes: 7:00am', () => {
    const d = new Date('2026-12-13T23:00:00Z') // Mon 07:00 Perth
    expect(perthWhen(d, at('2026-12-13T03:00:00Z'))).toBe('Mon 7:00am')
    expect(perthWhen(d, at('2026-12-13T23:30:00Z'))).toBe('7:00am')
  })

  it('compares Perth calendar days, not UTC days (23:59 Perth vs 00:00 Perth next day)', () => {
    const d = new Date('2026-12-14T15:59:00Z') // Mon 23:59 Perth, still Mon in UTC too
    expect(perthWhen(d, at('2026-12-14T16:00:00Z'))).toBe('Mon 11:59pm') // now is Tue 00:00 Perth
    expect(perthWhen(d, at('2026-12-14T15:00:00Z'))).toBe('11:59pm') // now is Mon 23:00 Perth
  })

  it('midnight and noon read 12:00am / 12:00pm', () => {
    expect(perthWhen(new Date('2026-12-14T16:00:00Z'), at('2026-12-14T16:30:00Z'))).toBe('12:00am') // Tue 00:00 Perth
    expect(perthWhen(new Date('2026-12-14T04:00:00Z'), at('2026-12-14T03:00:00Z'))).toBe('12:00pm') // Mon 12:00 Perth
  })

  it('works across all weekdays', () => {
    const now = at('2026-12-13T03:00:00Z') // Sun 13 Dec Perth
    // Tue 15 Dec .. Sun 20 Dec at 07:00 Perth (23:00Z the day before)
    const cases: Array<[string, string]> = [
      ['2026-12-14T23:00:00Z', 'Tue 7:00am'],
      ['2026-12-15T23:00:00Z', 'Wed 7:00am'],
      ['2026-12-16T23:00:00Z', 'Thu 7:00am'],
      ['2026-12-17T23:00:00Z', 'Fri 7:00am'],
      ['2026-12-18T23:00:00Z', 'Sat 7:00am'],
      ['2026-12-19T23:00:00Z', 'Sun 7:00am'],
    ]
    for (const [when, want] of cases) expect(perthWhen(new Date(when), now)).toBe(want)
  })
})

describe('lineMarket()', () => {
  it.each([
    ['mine', null],
    ['^AXJO', 'ASX'],
    ['CBA.AX', 'ASX'],
    ['cba.ax', 'ASX'],
    ['^NDX', 'US'],
    ['^GSPC', 'US'],
    ['NVDA', 'US'],
    ['BRK-B', 'US'],
    ['VOD.L', null],
    ['^FTSE', null],
    ['AUDUSD=X', null],
  ] as const)('%s -> %s', (id, want) => {
    expect(lineMarket(id)).toBe(want)
  })

  it('other index and futures symbols have no known hours', () => {
    expect(lineMarket('^DJI')).toBeNull() // starts with ^ and is not one of the two known indexes
    expect(lineMarket('GC=F')).toBeNull()
  })
})

describe('lineMarket: crypto has no market hours', () => {
  it('BTC-USD and ETH-AUD give null', () => {
    expect(lineMarket('BTC-USD')).toBeNull()
    expect(lineMarket('ETH-AUD')).toBeNull()
    expect(lineMarket('BRK-B')).toBe('US')
  })
})
