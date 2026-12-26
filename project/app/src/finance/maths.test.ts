// The maths engine against answers worked out another way: formulas, hand sums, and the assistant's own calculator.
import { describe, expect, it } from 'vitest'
import { cleanDays, closesAYear, convertDays, LEVELS, logMoves, mean, mulberry32, normalAt, percentileSorted, simulate, stdev, whatIfs, type HistoryAnswer } from './maths'

/** 13 months of made-up weekdays, priced from daily moves. */
const dayAt = (i: number) => new Date(Date.UTC(2025, 0, 6 + Math.floor(i / 5) * 7 + (i % 5))).toISOString().slice(0, 10)
const series = (n: number, move: (i: number) => number, first = 100) => {
  let p = first
  return Array.from({ length: n }, (_, i): [string, number] => [dayAt(i), i ? (p *= 1 + move(i)) : p])
}
const wavy = (i: number) => Math.sin(i * 13) / 50 + 0.0004
const answer = (over: Partial<HistoryAnswer> = {}): HistoryAnswer => ({ symbol: 'TEST', name: 'Test', currency: 'USD', days: series(601, wavy), splits: [], source: 'made up', asOf: '2026-12-26T00:00:00Z', ...over })
const drawn = (r: ReturnType<typeof whatIfs>) => { if ('why' in r) throw new Error(r.why); return r }
const Z = [-1.6448536, -0.6744898, 0, 0.6744898, 1.6448536]

describe('small sums, checked by hand', () => {
  it('mean, spread and percentiles', () => {
    expect(mean([1, 2, 6])).toBe(3)
    expect(stdev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(Math.sqrt(32 / 7), 12)
    expect(stdev([1])).toBeNull()
    expect(percentileSorted([10, 20, 30, 40], 50)).toBe(25)
    expect(percentileSorted([10, 20, 30, 40], 5)).toBeCloseTo(11.5, 12)
  })
  it('the bell curve backwards matches the printed tables, both sides', () => {
    for (const [p, z] of [[0.5, 0], [0.84134475, 1], [0.95, 1.644853627], [0.975, 1.959963985], [0.99, 2.326347874], [0.999, 3.090232306]]) {
      expect(normalAt(p)).toBeCloseTo(z, 6)
      expect(normalAt(1 - p)).toBeCloseTo(-z, 6)
    }
  })
})

describe('Monte Carlo, smooth', () => {
  const moves = logMoves(cleanDays(series(1300, wavy)).days)
  const [m, s] = [mean(moves), stdev(moves)!]
  it('the middle and the spread match the formula within 1%, whatever the seed, at 1 and 5 years', () => {
    for (const days of [252, 1260]) for (let seed = 1; seed <= 12; seed++) {
      const { bands } = simulate(moves, { way: 'smooth', days, seed })
      const end = bands.map((b) => b.at(-1)!)
      // log prices are a bell curve: middle m·days, spread s·√days
      expect(Math.abs(end[2] / Math.exp(m * days) - 1)).toBeLessThan(0.01)
      const spread = Math.log(end[4] / end[0]) / (Z[4] - Z[0])
      expect(Math.abs(spread / (s * Math.sqrt(days)) - 1)).toBeLessThan(0.01)
    }
  })
  it('every band matches the formula all the way along, not only at the end', () => {
    const { at, bands } = simulate(moves, { way: 'smooth', days: 252 })
    at.forEach((d, k) => LEVELS.forEach((_, i) => {
      const exact = m * d + Z[i] * s * Math.sqrt(d)
      // luck alone places the outer bands of 10,000 runs to about 0.02 spreads; 0.08 is four times that
      expect(Math.abs(Math.log(bands[i][k]) - exact)).toBeLessThan(0.08 * s * Math.sqrt(d) + 1e-12)
    }))
  })
  it('the share ending below the start matches the formula', () => {
    const { below } = simulate(moves, { way: 'smooth', days: 252 })
    const z = (-m * 252) / (s * Math.sqrt(252))
    expect(normalAt(below)).toBeCloseTo(z, 1)
  })
})

describe('Monte Carlo, replay', () => {
  const moves = Array.from({ length: 600 }, (_, i) => Math.log1p(wavy(i)))
  it('ends on the same figures as the assistant’s calculator (same past, seed and runs)', () => {
    // printed by bootstrap() in Roamies sahaj-finance-calc.mjs, 26 Dec 2026
    const theirs: Record<number, number[]> = {
      252: [0.7612023741789408, 0.9512346285417654, 1.11588598772106, 1.2975600274333978, 1.618625162525902, 0.3197],
      1260: [0.7397749113611045, 1.222210838526918, 1.7202638865103146, 2.426290438096937, 3.9891757086454045, 0.1448],
      50: [0.8417533293093599, 0.9386965354827305, 1.0216224152229345, 1.1064533342450185, 1.2353969696991254, 0.44],
    }
    for (const [days, want] of Object.entries(theirs)) {
      const { bands, below } = simulate(moves, { way: 'replay', days: Number(days) })
      ;[...bands.map((b) => b.at(-1)!), below].forEach((x, i) => expect(x).toBeCloseTo(want[i], 9))
    }
  })
  it('matches walking every day of the same stretches', () => {
    const random = mulberry32(9)
    const { at, bands } = simulate(moves, { way: 'replay', days: 100, runs: 1, seed: 9 })
    const walked = [0]
    for (let b = 0; b < 5; b++) { const from = Math.floor(random() * 600); for (let j = 0; j < 21; j++) walked.push(walked.at(-1)! + moves[(from + j) % 600]) }
    at.forEach((d, k) => expect(bands[2][k]).toBeCloseTo(Math.exp(walked[d]), 9))
  })
  it('keeps the crashes: one −50% day in the past widens the low side more than smooth does', () => {
    const crash = moves.map((x, i) => (i === 300 ? Math.log(0.5) : x))
    const low = (way: 'smooth' | 'replay') => simulate(crash, { way, days: 50 }).bands[0].at(-1)!
    expect(low('replay')).toBeLessThan(low('smooth'))
  })
})

describe('same seed, same picture', () => {
  it.each(['smooth', 'replay'] as const)('%s', (way) => {
    const run = (seed?: number) => whatIfs(answer(), { way, years: 1, seed })
    expect(run()).toEqual(run())
    expect(run(1)).toEqual(run())
    expect(run(2)).not.toEqual(run())
  })
  it('a price that never moves gives a flat line, not an error', () => {
    const r = drawn(whatIfs(answer({ days: series(300, () => 0) }), { way: 'smooth', years: 1 }))
    expect(r.bands.flat().every((x) => Math.abs(x - 100) < 1e-9)).toBe(true)
    expect(r.below).toBe(0)
  })
})

describe('gaps, splits, too little history', () => {
  it('a missing day stays missing: its move counts once and nothing is filled in', () => {
    const { days, pauses, why } = cleanDays([['2026-03-04', 121], ['2026-03-02', 100], ['2026-03-03', NaN], ['2026-03-05', 0], ['2026-03-06', 121]])
    expect(days.map((d) => d.date)).toEqual(['2026-03-02', '2026-03-04', '2026-03-06'])
    expect(logMoves(days).map(Math.exp).map((x) => +x.toFixed(9))).toEqual([1.21, 1])
    expect([pauses, why]).toEqual([0, null])
  })
  it('a long break in trading is counted, so the widget can say so', () => {
    const d = series(600, wavy).filter((_, i) => i < 300 || i > 320)
    expect(drawn(whatIfs(answer({ days: d }), { way: 'replay', years: 1 })).pauses).toBe(1)
  })
  it('a split already adjusted for is fine; one that was not is refused, even 2 for 1', () => {
    const d = series(400, wavy)
    const splits = [{ date: d[200][0], ratio: 2 }]
    expect(cleanDays(d, splits).why).toBeNull()
    const raw = d.map(([day, p], i): [string, number] => [day, i < 200 ? p * 2 : p])
    expect(whatIfs(answer({ days: raw, splits }), { way: 'smooth', years: 1 })).toEqual({ why: `the prices are not adjusted for the share split on ${d[200][0]}` })
  })
  it('a one-day jump over 60% is refused, never smoothed over', () => {
    const d = series(400, wavy).map(([day, p], i): [string, number] => [day, i < 200 ? p * 10 : p])
    expect(whatIfs(answer({ days: d }), { way: 'smooth', years: 1 })).toMatchObject({ why: expect.stringContaining('−90% in one day') })
  })
  it('under a year of moves is no fan, with the reason', () => {
    expect(whatIfs(answer({ days: series(252, wavy) }), { way: 'replay', years: 1 })).toMatchObject({ why: expect.stringContaining('only 251 daily moves') })
    expect(whatIfs(answer({ days: [] }), { way: 'replay', years: 1 })).toMatchObject({ why: expect.stringContaining('only 0 daily moves') })
    drawn(whatIfs(answer({ days: series(253, wavy) }), { way: 'replay', years: 1 }))
    // 5 years ahead from one year of past would be mostly luck
    expect(whatIfs(answer({ days: series(630, wavy) }), { way: 'replay', years: 5 })).toEqual({ why: 'only 629 daily moves of price history; a 5-year fan needs at least 630 (about 2.5 years)' })
    drawn(whatIfs(answer({ days: series(631, wavy) }), { way: 'replay', years: 5 }))
  })
})

describe('a year is a year, however many days it trades', () => {
  /** every day of the week, like Bitcoin */
  const daily = (n: number) => { let p = 100; return Array.from({ length: n }, (_, i): [string, number] => [new Date(Date.UTC(2022, 0, 1 + i)).toISOString().slice(0, 10), i ? (p *= 1 + wavy(i)) : p]) }
  it('crypto: the fan, the growth and the swings all count 365 closes a year', () => {
    const h = answer({ symbol: 'BTC-USD', days: daily(1825) })
    const moves = logMoves(cleanDays(h.days).days)
    for (const years of [1, 5]) {
      const r = drawn(whatIfs(h, { way: 'smooth', years }))
      expect([r.perYear, r.at.at(-1)]).toEqual([365, 365 * years])
      expect(r.growth).toBeCloseTo(Math.exp(mean(moves) * 365) - 1, 12)
      expect(r.swings).toBeCloseTo(stdev(moves)! * Math.sqrt(365), 12)
      // the drawn spread is the printed swings over that many years
      expect(Math.log(r.bands[4].at(-1)! / r.bands[0].at(-1)!) / (Z[4] - Z[0]) / (r.swings * Math.sqrt(years))).toBeCloseTo(1, 2)
    }
    expect(drawn(whatIfs(h, { way: 'replay', years: 1 })).at.at(-1)).toBe(365)
    // still so in A$, with rates on weekdays only
    const fx = h.days.filter(([d]) => new Date(d).getUTCDay() % 6).map(([date]) => ({ date, rate: 1.5 }))
    expect(drawn(whatIfs(h, { way: 'smooth', years: 1, fx: [{ date: '2021-12-31', rate: 1.5 }, ...fx] })).perYear).toBe(365)
    expect(whatIfs(answer({ days: daily(300) }), { way: 'smooth', years: 1 })).toMatchObject({ why: expect.stringContaining('at least 365 (about a year)') })
  })
  it('shares stay at 252 whatever their holidays, new or long listed; currencies count weekdays', () => {
    const weekdays = (years: number, holidays: number) => cleanDays(Array.from({ length: Math.round(years * 365.25) }, (_, i): [string, number] => [new Date(Date.UTC(2021, 11, 27 + i)).toISOString().slice(0, 10), 100])
      .filter(([d]) => new Date(d).getUTCDay() % 6).filter((_, i) => !holidays || i % Math.floor(261 / holidays) !== 7)).days
    for (const holidays of [0, 8, 9, 12]) for (const years of [1.1, 5]) expect(closesAYear('BHP.AX', weekdays(years, holidays))).toBe(252)
    expect(closesAYear('AUDUSD=X', weekdays(5, 0))).toBe(260)
  })
})

describe('currency', () => {
  it('each close uses its own day’s rate, or Friday’s at the weekend; a day with no recent rate is left out', () => {
    const days = [{ date: '2026-02-20', price: 5 }, { date: '2026-03-06', price: 10 }, { date: '2026-03-08', price: 10 }, { date: '2026-03-09', price: 10 }]
    const rates = [{ date: '2026-03-09', rate: 2 }, { date: '2026-03-06', rate: 1.5 }]
    expect(convertDays(days, rates)).toEqual([{ date: '2026-03-06', price: 15 }, { date: '2026-03-08', price: 15 }, { date: '2026-03-09', price: 20 }])
  })
  it('in A$ the fan starts at the A$ price and carries the currency’s own moves', () => {
    const h = answer({ days: series(601, () => 0) })
    const fx = h.days.map(([date], i) => ({ date, rate: i % 2 ? 1.5 : 1.53 }))
    const r = drawn(whatIfs(h, { way: 'smooth', years: 1, fx }))
    expect([r.currency, r.start.price]).toEqual(['AUD', 153])
    expect(r.swings).toBeGreaterThan(0.2) // the share never moved: all of this is the exchange rate
    expect(drawn(whatIfs(h, { way: 'smooth', years: 1 })).currency).toBe('USD')
  })
  it('pence become pounds, in the fan and before the exchange rate', () => {
    const h = answer({ currency: 'GBp', days: series(601, () => 0, 250) })
    expect(drawn(whatIfs(h, { way: 'smooth', years: 1 }))).toMatchObject({ currency: 'GBP', start: { price: 2.5 } })
    expect(drawn(whatIfs(h, { way: 'smooth', years: 1, fx: h.days.map(([date]) => ({ date, rate: 2 })) })).start.price).toBe(5)
  })
  it('no currency, or no rate for the newest day: a reason, not a guess', () => {
    expect(whatIfs(answer({ currency: null }), { way: 'smooth', years: 1 })).toHaveProperty('why')
    expect(whatIfs(answer(), { way: 'smooth', years: 1, fx: [{ date: '2025-01-06', rate: 1.5 }] })).toEqual({ why: 'no recent exchange rate into A$' })
  })
})

it('the biggest fan is quick', () => {
  const t = performance.now()
  for (const way of ['smooth', 'replay'] as const) drawn(whatIfs(answer({ days: series(1250, wavy) }), { way, years: 5 }))
  expect(performance.now() - t).toBeLessThan(3000)
  console.log(`two 5-year fans: ${Math.round(performance.now() - t)} ms`)
})
