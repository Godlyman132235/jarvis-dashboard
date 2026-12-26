// Every risk figure against a sum done by hand, plus the empty and the one-holding portfolio.
import { describe, expect, test } from 'vitest'
import { addDays, badDay, correlation, CRISES, MIN_WEEKS, prepare, recentRisk, standInFor, stressRisk, togetherRisk, volatility, weeklyMoves, worstFall, type Crashing, type CrisisId, type Recent, type Series, type Stress, type Together } from './risk'
import type { Day } from './maths'

/** Weekdays from a Monday, one per price. */
function weekdays(prices: number[], from = '2026-01-05'): Day[] {
  const out: Day[] = []
  for (let d = from; out.length < prices.length; d = addDays(d, 1)) if (![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) out.push({ date: d, price: prices[out.length] })
  return out
}
const series = (days: Day[]): Series => ({ days, why: null })
const flat = (price: number, n = 71) => Array.from({ length: n }, () => price)
/** 71 closes at 50, with five one-day drops to 40 that come straight back. */
const dips = flat(50).map((p, i) => (i % 10 === 5 && i < 50 ? 40 : p))

describe('sums on one series', () => {
  test('volatility: moves of +1% and −1% (log) by hand', () => {
    const up = 100 * Math.exp(0.01)
    const days = weekdays([100, up, 100, up, 100, up, 100, up, 100])
    // eight moves averaging 0: spread = 0.01 × √(8/7), a year of shares = 252 of them
    expect(volatility(days)).toBeCloseTo(0.01 * Math.sqrt(8 / 7) * Math.sqrt(252), 10)
    expect(volatility(days.slice(0, 2))).toBeNull()
  })
  test('worst fall: from the high of 120 down to 90 is −25%, not the later −10%', () => {
    const days = weekdays([100, 120, 90, 130, 117])
    expect(worstFall(days)).toEqual({ fall: -0.25, peak: days[1].date, low: days[2].date })
    expect(worstFall(weekdays([1, 2, 3])).fall).toBe(0)
  })
  test('a bad day: 5th percentile of 20 moves sits 0.95 of the way from the worst to the second worst', () => {
    const moves = [-0.1, -0.05, ...Array.from({ length: 18 }, () => 0.01)]
    const prices = moves.reduce((p, m) => [...p, p.at(-1)! * (1 + m)], [100])
    expect(badDay(weekdays(prices))).toBeCloseTo(-0.1 + 0.05 * 0.95, 10)
  })
})

describe('the portfolio over the past year or five', () => {
  // 2 units of A (50, dipping to 40) and 1 of B (flat 100): 200 in all, 180 on a dip = −10%
  const two = [
    { symbol: 'AAA', units: 2, series: series(weekdays(dips)) },
    { symbol: 'BBB', units: 1, series: series(weekdays(flat(100))) },
  ]
  const of = (m: 'volatility' | 'drawdown' | 'var', h = two) => recentRisk(m, h) as Recent

  test('volatility', () => {
    // 70 moves: five of ln 0.9, five of −ln 0.9, the rest 0, so they average 0
    expect(of('volatility').value).toBeCloseTo(Math.sqrt((10 * Math.log(0.9) ** 2) / 69) * Math.sqrt(252), 10)
    expect(of('volatility')).toMatchObject({ moves: 70, now: 200, covers: 1, left: [], short: 'AAA' })
  })
  test('worst fall', () => {
    expect(of('drawdown').value).toBeCloseTo(-0.1, 10)
    expect(of('drawdown')).toMatchObject({ peak: two[0].series.days[0].date, low: two[0].series.days[5].date })
  })
  test('a bad day', () => {
    // the five worst of 70 moves are all −10%, and the 5th percentile is between the 4th and 5th worst
    expect(of('var').value).toBeCloseTo(-0.1, 10)
  })
  test('one holding', () => {
    expect(of('drawdown', [two[0]]).value).toBeCloseTo(-0.2, 10)
    expect(of('var', [two[0]]).value).toBeCloseTo(-0.2, 10)
    expect(of('volatility', [two[0]]).value).toBeCloseTo(Math.sqrt((10 * Math.log(0.8) ** 2) / 69) * Math.sqrt(252), 10)
  })
  test('a holding too young is left out, named, with the share of the value that is counted', () => {
    const young = { symbol: 'NEW', units: 1, series: series(weekdays([300, 300], '2026-04-06')) }
    const r = of('var', [...two, young])
    expect(r.left).toEqual([{ symbol: 'NEW', why: 'under 3 months of prices' }])
    expect(r.covers).toBeCloseTo(200 / 500, 10)
    expect(r.value).toBeCloseTo(-0.1, 10)
  })
  test('bad data is left out, and then nothing can say how much is covered', () => {
    const bad = { symbol: 'BAD', units: 1, series: { days: [], why: 'the price jumped' } }
    expect(of('var', [...two, bad])).toMatchObject({ covers: null, left: [{ symbol: 'BAD', why: 'the price jumped' }] })
  })
  test('empty, or nothing usable', () => {
    for (const m of ['volatility', 'drawdown', 'var'] as const) {
      expect(recentRisk(m, [])).toEqual({ why: 'no holdings yet' })
      expect(recentRisk(m, [{ symbol: 'NEW', units: 1, series: series([]) }])).toEqual({ why: 'NEW: under 3 months of prices' })
    }
  })
})

describe('shares and crypto together', () => {
  // 15 weeks from Monday 5 January: a share flat at 100 on weekdays, a coin at 100 every day but for five weekends,
  // when it drops to 80 on the Saturday and is back on the Tuesday
  const calendar = Array.from({ length: 99 }, (_, i) => addDays('2026-01-05', i))
  const coin = calendar.map((date, i) => ({ date, price: i < 36 && [5, 6, 0].includes(i % 7) && i >= 5 ? 80 : 100 }))
  const mixed = [
    { symbol: 'AAA', units: 1, series: series(weekdays(flat(100))) },
    { symbol: 'BTC-USD', units: 1, series: series(coin) },
  ]
  const of = (m: 'volatility' | 'drawdown' | 'var', h = mixed) => recentRisk(m, h) as Recent

  test('moves are counted on share days, so a weekend drop lands whole on Monday', () => {
    // 200 on Friday, 180 on Monday = −10%, five times in 70 moves; over 99 calendar days it would have read about −1%
    expect(of('var').moves).toBe(70)
    expect(of('var').value).toBeCloseTo(-0.1, 10)
    expect(of('var')).toMatchObject({ now: 200, rolled: ['BTC-USD'], covers: 1, left: [] })
    expect(of('volatility').value).toBeCloseTo(Math.sqrt((10 * Math.log(0.9) ** 2) / 69) * Math.sqrt(252), 10)
    expect(of('drawdown').value).toBeCloseTo(-0.1, 10)
  })
  test('a speck of crypto does not soften a bad day', () => {
    const shares = { symbol: 'AAA', units: 2, series: series(weekdays(dips)) }
    const speck = { symbol: 'BTC-USD', units: 1e-7, series: series(coin) }
    expect(of('var', [shares, speck]).value).toBeCloseTo(of('var', [shares]).value, 6)
    expect(of('var', [shares, speck]).moves).toBe(of('var', [shares]).moves)
  })
  test('crypto on its own keeps every day', () => {
    expect(of('var', [mixed[1]])).toMatchObject({ moves: 98, rolled: [] })
  })
  test('a coin with under 3 months of weekdays is left out, not allowed to blank the shares', () => {
    const young = { symbol: 'NEW-USD', units: 1, series: series(coin.slice(-70)) }
    const r = of('var', [mixed[0], young])
    expect(r.left).toEqual([{ symbol: 'NEW-USD', why: 'under 3 months of prices' }])
    expect(r.moves).toBe(70)
  })
})

/** A crash series: 100 when it starts, `low` halfway, `end` when it ends. */
const crash = (id: CrisisId, low: number, end = low): Series => {
  const c = CRISES.find((x) => x.id === id)!
  return series([{ date: c.from, price: 100 }, { date: addDays(c.from, 14), price: low }, { date: c.to, price: end }])
}
const all = (low: number, end?: number) => ({ '2008': crash('2008', low, end), '2020': crash('2020', low, end), '2022': crash('2022', low, end) })
const none = { '2008': series([]), '2020': series([]), '2022': series([]) }
const now = (price: number) => series([{ date: '2026-12-24', price }])

describe('crash tests', () => {
  // today: A is worth 300 (3 × 100), B 100. In each crash A fell 40% and B 10%.
  const a: Crashing = { symbol: 'AAA', units: 3, series: now(100), past: all(60) }
  const b: Crashing = { symbol: 'BBB', units: 1, series: now(100), past: all(90) }
  const run = (h: Crashing[], idx = {}) => stressRisk(h, idx) as Stress

  test('three quarters at −40% and a quarter at −10% is −32.5%', () => {
    const r = run([a, b])
    expect(r.rows.map((x) => x.id)).toEqual(['2008', '2020', '2022'])
    for (const row of r.rows) {
      expect(row.value).toBeCloseTo(-0.325, 10)
      expect(row).toMatchObject({ covers: 1, now: 400, standIns: [], left: [] })
    }
  })
  test('one holding', () => expect(run([b]).rows[0].value).toBeCloseTo(-0.1, 10))
  test('the worst fall inside the dates counts, even if it recovered', () => expect(run([{ ...a, past: all(60, 110) }]).rows[1].value).toBeCloseTo(-0.4, 10))
  test('too young for 2008: the index of its market stands in, and says so', () => {
    const young: Crashing = { symbol: 'NEW', units: 1, series: now(100), past: { ...all(90), '2008': series([]) } }
    const r = run([a, young], { '^GSPC': all(50) })
    expect(r.rows[0].value).toBeCloseTo(-(0.75 * 0.4 + 0.25 * 0.5), 10)
    expect(r.rows[0].standIns).toEqual([{ symbol: '^GSPC', name: 'S&P 500', for: 'NEW' }])
    expect(r.rows[1].standIns).toEqual([])
  })
  test('listed partway through a crash is too young for it too', () => {
    const late = series([{ date: '2008-06-02', price: 100 }, { date: CRISES[0].to, price: 90 }])
    const h: Crashing = { symbol: 'LATE.AX', units: 1, series: now(100), past: { ...all(90), '2008': late } }
    expect(run([h], { '^AXJO': all(46) }).rows[0]).toMatchObject({ standIns: [{ symbol: '^AXJO', name: 'ASX 200', for: 'LATE.AX' }] })
    expect(run([h], { '^AXJO': all(46) }).rows[0].value).toBeCloseTo(-0.54, 10)
  })
  test('no stand-in for crypto or other markets: left out, and says so', () => {
    const coin: Crashing = { symbol: 'BTC-USD', units: 1, series: now(100), past: none }
    const row = run([a, coin]).rows[0]
    expect(row.value).toBeCloseTo(-0.4, 10)
    expect(row.left).toEqual([{ symbol: 'BTC-USD', why: 'no prices that far back' }])
    expect(row.covers).toBeCloseTo(0.75, 10)
    expect(run([coin]).rows[0]).toMatchObject({ value: null, why: 'BTC-USD: no prices that far back' })
  })
  test('which index stands in', () => {
    expect(standInFor('BHP.AX')?.symbol).toBe('^AXJO')
    expect(standInFor('BRK-B')?.symbol).toBe('^GSPC')
    for (const s of ['ETH-AUD', '2222.SR', '^N225', 'AUDUSD=X', 'GC=F']) expect(standInFor(s)).toBeNull()
  })
  test('empty portfolio', () => expect(stressRisk([], {})).toEqual({ why: 'no holdings yet' }))
})

describe('which move together', () => {
  const weeks = (moves: number[]) => new Map(moves.map((m, i) => [addDays('2026-01-05', i * 7), m]))
  const x = Array.from({ length: 28 }, (_, i) => (i % 2 ? -1 : 1))
  const y = Array.from({ length: 28 }, (_, i) => (i % 4 < 2 ? 1 : -1))

  test('same, opposite, unrelated, and a mix by hand', () => {
    expect(correlation(weeks(x), weeks(x.map((v) => 2 * v)))).toBeCloseTo(1, 10)
    expect(correlation(weeks(x), weeks(x.map((v) => -v)))).toBeCloseTo(-1, 10)
    expect(correlation(weeks(x), weeks(y))).toBeCloseTo(0, 10)
    // x + y with x shares half its swing: covariance 1, spreads 1 and √2
    expect(correlation(weeks(x), weeks(x.map((v, i) => v + y[i])))).toBeCloseTo(1 / Math.SQRT2, 10)
  })
  test('too few weeks in common, or a price that never moved, is no number', () => {
    expect(correlation(weeks(x.slice(0, MIN_WEEKS - 1)), weeks(x))).toBeNull()
    expect(correlation(weeks(x), weeks(x.map(() => 0)))).toBeNull()
  })
  test('weekly moves: last close of each week against the week before', () => {
    const days = weekdays([1, 1, 1, 1, 10, 1, 1, 1, 1, 12])
    expect([...weeklyMoves(days)]).toEqual([['2026-01-12', Math.log(1.2)]])
  })
  const saw = (lo: number, hi: number) => series(weekdays(Array.from({ length: 200 }, (_, i) => (Math.floor(i / 5) % 2 ? hi : lo))))
  test('a table of holdings', () => {
    const r = togetherRisk([{ symbol: 'AAA', series: saw(10, 11) }, { symbol: 'BBB', series: saw(20, 22) }, { symbol: 'CCC', series: saw(11, 10) }]) as Together
    expect(r.symbols).toEqual(['AAA', 'BBB', 'CCC'])
    expect(r.cells[0][1]).toBeCloseTo(1, 10)
    expect(r.cells[0][2]).toBeCloseTo(-1, 10)
  })
  test('empty, one holding, or one too young', () => {
    expect(togetherRisk([])).toEqual({ why: 'no holdings yet' })
    expect(togetherRisk([{ symbol: 'AAA', series: saw(10, 11) }])).toEqual({ why: 'needs two or more holdings to compare' })
    expect(togetherRisk([{ symbol: 'AAA', series: saw(10, 11) }, { symbol: 'NEW', series: series(weekdays([1, 2])) }])).toEqual({ why: 'needs two holdings with at least 6 months of prices' })
  })
})

describe('preparing a price history', () => {
  const h = { symbol: 'X', name: null, currency: 'GBp', days: [['2026-01-05', 500], ['2026-01-06', 600]] as [string, number][], splits: [], source: 's', asOf: 'a' }
  test('pence become pounds, and A$ uses each day’s rate', () => {
    expect(prepare(h, null).days.map((d) => d.price)).toEqual([5, 6])
    expect(prepare(h, [{ date: '2026-01-05', rate: 2 }, { date: '2026-01-06', rate: 3 }]).days.map((d) => d.price)).toEqual([10, 18])
  })
  test('nothing between the dates is not a fault; no rates is', () => {
    expect(prepare({ ...h, days: [], currency: null }, null)).toEqual({ days: [], why: null })
    expect(prepare(h, [])).toEqual({ days: [], why: 'no exchange rate into A$' })
  })
})
