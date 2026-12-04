// Holdings maths with the working shown (phase-4 check: "two lots at different prices give
// correct $ and %"). Fixed numbers only, never live calls.
import { describe, expect, it } from 'vitest'
import { asOfLabel, compact, lotResult, money, pct, portfolioSeries, rangeSince, rebase, totals, type Lot, type Quote } from './market'

const lot = (p: Partial<Lot>): Lot => ({
  id: p.id ?? 'l1',
  ticker: 'AAPL',
  exchange: 'US',
  date: '2025-01-10',
  units: 10,
  price: 100,
  fees: 0,
  currency: 'USD',
  source: 'manual',
  ...p,
})
const quote = (p: Partial<Quote>): Quote => ({
  symbol: 'AAPL',
  name: 'Apple Inc.',
  exchange: 'NasdaqGS',
  currency: 'USD',
  price: 150,
  prevClose: 148,
  change: 2,
  changePct: 1.35,
  dayHigh: null,
  dayLow: null,
  volume: null,
  high52: null,
  low52: null,
  tz: 'America/New_York',
  asOf: '2026-11-25T21:00:00Z',
  fetched: '2026-11-25T21:00:05Z',
  source: 'Yahoo Finance',
  delayed: false,
  suspect: false,
  ...p,
})

describe('two lots at different prices', () => {
  // Lot A: 10 × US$100 + US$5 fees = US$1,005.00 cost. Lot B: 5 × US$140 + US$5 = US$705.00 cost.
  // Price now US$150. Value A = 10 × 150 = US$1,500.00; value B = 5 × 150 = US$750.00.
  // Gain A = 1,500 − 1,005 = US$495.00 (49.25%); gain B = 750 − 705 = US$45.00 (6.38%).
  const A = lot({ id: 'a', units: 10, price: 100, fees: 5 })
  const B = lot({ id: 'b', units: 5, price: 140, fees: 5, date: '2025-06-01' })
  const q = quote({ price: 150, prevClose: 148 })

  it('per lot, native currency', () => {
    const a = lotResult(A, q, 1, 1)
    const b = lotResult(B, q, 1, 1)
    expect([a.cost, a.value, a.gain]).toEqual([100500, 150000, 49500])
    expect(a.pct).toBeCloseTo(49.2537, 3)
    expect([b.cost, b.value, b.gain]).toEqual([70500, 75000, 4500])
    expect(b.pct).toBeCloseTo(6.383, 3)
  })

  it('total = summed dollars, not the average of the two percentages', () => {
    // Cost 1,005 + 705 = 1,710. Value 1,500 + 750 = 2,250. Gain 540 → 540 / 1,710 = 31.58%.
    // (The average of 49.25% and 6.38% would wrongly say 27.82%.)
    const t = totals([lotResult(A, q, 1, 1), lotResult(B, q, 1, 1)])
    expect(t.costAud).toBe(171000)
    expect(t.valueAud).toBe(225000)
    expect(t.gainAud).toBe(54000)
    expect(t.pctAud).toBeCloseTo(31.5789, 3)
    // Day: 15 units × (150 − 148) = US$30 on a previous value of 2,250 − 30 = 2,220 → +1.35%.
    expect(t.dayAud).toBe(3000)
    expect(t.dayPct).toBeCloseTo(1.3514, 3)
  })

  it('a lot with no previous close is left out of the day change, not counted as 0%', () => {
    // A has a day change (10 × 2 = US$20 on 1,480); B has no previous close.
    // Old maths: 20 / (2,250 − 20) = 0.90%. Right: 20 / 1,480 = 1.35%, B named as missing.
    const t = totals([lotResult(A, q, 1, 1), lotResult(B, quote({ price: 150, prevClose: null }), 1, 1)])
    expect(t.dayAud).toBe(2000)
    expect(t.dayPct).toBeCloseTo(1.3514, 3)
    expect(t.dayMissing).toEqual(['AAPL'])
  })

  it('AUD view: cost at the buy-date rate, value at today’s rate (incl. currency moves)', () => {
    // Bought when US$1 = A$1.50 → cost A$1,507.50. Today US$1 = A$1.52 → value A$2,280.00.
    const a = lotResult(A, q, 1.5, 1.52)
    expect(a.costAud).toBe(150750)
    expect(a.valueAud).toBe(228000)
    expect(a.gainAud).toBe(77250)
    expect(a.pctAud).toBeCloseTo(51.2438, 3)
  })
})

describe('missing data is never a zero', () => {
  it('no price → lot left out of totals with a reason', () => {
    const r = lotResult(lot({}), undefined, 1.5, 1.5)
    expect(r.value).toBeNull()
    const t = totals([r])
    expect(t.valueAud).toBe(0)
    expect(t.pctAud).toBeNull()
    expect(t.excluded).toEqual([{ ticker: 'AAPL', reason: 'no price yet' }])
  })
  it('no exchange rate → native figures only', () => {
    const r = lotResult(lot({}), quote({}), null, 1.5)
    expect(r.gain).toBe(50000)
    expect(r.gainAud).toBeNull()
    expect(r.missing).toBe('no exchange rate')
  })
  it('quote in another currency than the lot → refused', () => {
    const r = lotResult(lot({ currency: 'AUD' }), quote({ currency: 'USD' }), 1, 1)
    expect(r.value).toBeNull()
    expect(r.missing).toMatch(/USD/)
  })
})

describe('series', () => {
  it('rebase to % from the previous close', () => {
    expect(rebase([{ t: 1, c: 101 }, { t: 2, c: 99 }], 100)).toEqual([
      { time: 1, value: 1, price: 101 },
      { time: 2, value: -1, price: 99 },
    ])
  })

  it('portfolio line is time-weighted: a new buy does not show up as a gain', () => {
    // Day 1: hold 10 × $100. Day 2: price $110 (+10%), and a second lot of 10 is bought that day.
    // Day 3: price $121 (+10% on 20 units). Chained return: 1.10 × 1.10 − 1 = +21%.
    const day = (t: number) => `2025-01-0${t}`
    const lots = [lot({ id: 'a', date: '2025-01-01' }), lot({ id: 'b', date: '2025-01-02', price: 110 })]
    const s = portfolioSeries(lots, { AAPL: [{ t: 1, c: 100 }, { t: 2, c: 110 }, { t: 3, c: 121 }] }, () => 1, day)
    expect(s.map((p) => Math.round(p.value * 100) / 100)).toEqual([0, 10, 21])
  })

  it('currency moves count in the AUD line', () => {
    // Price flat at US$100, AUD per USD goes 1.50 → 1.65: +10% in AUD.
    const fx: Record<string, number> = { '2025-01-01': 1.5, '2025-01-02': 1.65 }
    const s = portfolioSeries([lot({ date: '2025-01-01' })], { AAPL: [{ t: 1, c: 100 }, { t: 2, c: 100 }] }, (_c, d) => fx[d], (t) => `2025-01-0${t}`)
    expect(s[1].value).toBeCloseTo(10, 6)
  })

  it('picks the finest range that covers the first buy', () => {
    expect(rangeSince('2026-11-01', '2026-11-26')).toBe('1mo')
    expect(rangeSince('2024-01-01', '2026-11-26')).toBe('5y')
    expect(rangeSince('2015-01-01', '2026-11-26')).toBe('max')
  })
})

describe('formatting', () => {
  it('signs, true minus, both currencies labelled', () => {
    expect(money(123450, 'AUD')).toBe('A$1,234.50')
    expect(money(-310, 'USD', true)).toBe('−US$3.10')
    expect(money(1200, 'AUD', true)).toBe('+A$12.00')
    expect(pct(1.2449)).toBe('+1.24%')
    expect(pct(-0.8)).toBe('−0.80%')
    expect(pct(null)).toBe('—')
    expect(compact(1_234_000_000)).toBe('1.23B')
  })
  it('as-of in Perth time, 12-hour', () => {
    expect(asOfLabel('2026-11-26T06:32:00Z', new Date('2026-11-26T07:00:00Z'))).toBe('2:32pm AWST')
    expect(asOfLabel('2026-11-25T13:00:00Z', new Date('2026-11-26T07:00:00Z'))).toBe('25 Nov, 9:00pm AWST')
  })
})
