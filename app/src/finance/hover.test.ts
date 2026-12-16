import { describe, expect, it } from 'vitest'
import { portfolioSeries, rebase, type Lot } from '../lib/market'
import type { Line } from './Chart'
import { asOfShort, pointAt, readings, timeLabel } from './hover'

// 27 Nov 2026 06:15 UTC = 2:15pm Perth
const T1 = Date.UTC(2026, 10, 27, 6, 15) / 1000
const T2 = T1 + 300
const T3 = T1 + 600

const line = (id: string, data: Line['data'], ccy?: string): Line => ({ id, label: id, color: '#fff', data, ccy })

describe('readings (hover legend)', () => {
  const ndx = line('^NDX', [{ time: T1, value: 0, price: 21000 }, { time: T2, value: 1, price: 21210 }, { time: T3, value: -0.5, price: 20895 }])
  const bhp = line('BHP.AX', [{ time: T1, value: 0, price: 44 }, { time: T2, value: 2.5, price: 45.1 }], 'AUD')
  const aapl = line('AAPL', [{ time: T1, value: 0, price: 200 }, { time: T3, value: -1.25, price: 197.5 }], 'USD')

  it('shows the real price, the % and the time of each line at the hovered moment', () => {
    const [n, b, a] = readings([ndx, bhp, aapl], T2)
    expect(n).toMatchObject({ ok: true, price: '21,210.00', pct: '+1.00%', change: 1, at: T2 })
    expect(b).toMatchObject({ ok: true, price: 'A$45.10', pct: '+2.50%' })
    // AAPL has no point at T2: a gap is reported, never filled from T1 or T3
    expect(a).toEqual({ id: 'AAPL', ok: false, reason: 'no price at this time' })
  })

  it('uses a true minus and keeps both currencies visible', () => {
    const [, , a] = readings([ndx, bhp, aapl], T3)
    expect(a).toMatchObject({ ok: true, price: 'US$197.50', pct: '−1.25%' })
  })

  it('with no hover, each line shows its own latest point and time', () => {
    const r = readings([ndx, bhp], null)
    expect(r[0]).toMatchObject({ ok: true, at: T3 })
    expect(r[1]).toMatchObject({ ok: true, at: T2, price: 'A$45.10' })
  })

  it('a line with no data, or a point with no price, is [NO DATA], never 0', () => {
    expect(readings([line('X', [])], null)[0]).toEqual({ id: 'X', ok: false, reason: 'no prices' })
    expect(readings([line('X', [])], T1)[0]).toMatchObject({ ok: false })
    expect(readings([line('Y', [{ time: T1, value: 3 }])], T1)[0]).toEqual({ id: 'Y', ok: false, reason: 'no price recorded' })
    expect(readings([line('Z', [{ time: T1, value: 3, price: NaN }])], T1)[0]).toMatchObject({ ok: false })
  })
})

describe('daily ranges match by trading day', () => {
  // ASX daily bar stamped 07:00 Perth, US daily bar stamped 22:30 Perth, both on 26 Nov; 27 Nov for the next
  const asx = [{ time: Date.UTC(2026, 10, 25, 23, 0) / 1000, value: 1, price: 8800 }, { time: Date.UTC(2026, 10, 26, 23, 0) / 1000, value: 2, price: 8850 }]
  const us = [{ time: Date.UTC(2026, 10, 26, 14, 30) / 1000, value: -1, price: 26000 }]
  it('a US bar and an ASX bar on the same day both answer, though their timestamps differ', () => {
    const hover = us[0].time
    expect(pointAt(asx, hover, false)).toBe(asx[0]) // 26 Nov Perth
    expect(pointAt(us, hover, false)).toBe(us[0])
  })
  it('a day with no bar stays empty (no neighbour is borrowed)', () => {
    expect(pointAt(us, asx[1].time, false)).toBeNull() // 27 Nov Perth: no US bar yet
    expect(readings([line('^NDX', us)], asx[1].time, false)[0]).toMatchObject({ ok: false })
  })
  it('intraday still needs the exact time', () => {
    expect(pointAt(asx, us[0].time, true)).toBeNull()
  })
})

describe('hover times (Perth)', () => {
  it('intraday gives the exact Perth clock time', () => {
    expect(timeLabel(T1, true)).toBe('Fri, 27 Nov 2026, 2:15pm AWST')
    expect(asOfShort(T1, true)).toBe('2:15pm')
  })
  it('daily points show the date and say it is a close or latest, not a clock time', () => {
    expect(timeLabel(T1, false)).toBe('Fri, 27 Nov 2026 · close or latest')
    expect(asOfShort(T1, false)).toBe('27 Nov')
  })
})

describe('the real price travels with the % line', () => {
  it('rebase keeps the price and the % is against the base', () => {
    const r = rebase([{ t: 1, c: 100 }, { t: 2, c: 110 }])
    expect(r).toEqual([{ time: 1, value: 0, price: 100 }, { time: 2, value: 10, price: 110 }])
  })

  it('1D: the % is against the previous close, the price is the real price', () => {
    expect(rebase([{ t: 1, c: 99 }], 100)).toEqual([{ time: 1, value: -1, price: 99 }])
  })

  const lot = (o: Partial<Lot>): Lot => ({ id: 'a', ticker: 'AAPL', units: 10, price: 100, fees: 0, currency: 'USD', date: '2025-01-01', ...o }) as Lot
  const day = (t: number) => `2025-01-0${t}`

  it('Mine: price is the AUD value of the lots held (two lots, FX applied)', () => {
    const fx: Record<string, number> = { '2025-01-01': 1.5, '2025-01-02': 2 }
    const lots = [lot({ id: 'a' }), lot({ id: 'b', date: '2025-01-02', units: 5 })]
    const s = portfolioSeries(lots, { AAPL: [{ t: 1, c: 100 }, { t: 2, c: 110 }] }, (_c, d) => fx[d], day)
    // day 1: 10 × 100 × 1.5 = 1,500. day 2: 15 × 110 × 2 = 3,300
    expect(s.map((p) => p.price)).toEqual([1500, 3300])
  })

  it('Mine: no exchange rate means no point, so the hover says NO DATA instead of guessing', () => {
    const s = portfolioSeries([lot({})], { AAPL: [{ t: 1, c: 100 }] }, () => null, day)
    expect(s).toEqual([])
  })
})
