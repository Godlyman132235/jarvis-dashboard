import { describe, expect, it } from 'vitest'
import type { Day } from './maths'
import { movingAverage, resultsMoves, rsi } from './trend'

/**
 * StockCharts ChartSchool, "Relative Strength Index (RSI)", the worked spreadsheet "RSI Calculation Example"
 * (QQQQ, 14 Dec 2009 to 1 Feb 2010), read 27 Dec 2026:
 * https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/relative-strength-index-rsi
 * Their sheet works from unrounded closes and prints them to the cent, so ours, from the printed closes, lands within 0.1.
 */
const CLOSES = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.0, 46.03, 46.41, 46.22, 45.64, 46.21, 46.25, 45.71, 46.45, 45.78, 45.35, 44.03, 44.18, 44.22, 44.57, 43.42, 42.66, 43.13]
const PUBLISHED = [70.53, 66.32, 66.55, 69.41, 66.36, 57.97, 62.93, 63.26, 56.06, 62.38, 54.71, 50.42, 39.99, 41.46, 41.87, 45.46, 37.3, 33.08, 37.77]

describe('RSI', () => {
  it('matches the published worked example, every row', () => {
    const got = rsi(CLOSES)
    expect(got.slice(0, 14)).toEqual(Array(14).fill(null))
    const ours = got.slice(14) as number[]
    expect(ours).toHaveLength(PUBLISHED.length)
    ours.forEach((v, i) => expect(Math.abs(v - PUBLISHED[i]), `row ${i + 15}: ${v}`).toBeLessThan(0.1))
  })
  it('all rises = 100, all falls = 0, no movement or too few days = nothing', () => {
    const up = Array.from({ length: 20 }, (_, i) => 10 + i)
    expect(rsi(up).at(-1)).toBe(100)
    expect(rsi([...up].reverse()).at(-1)).toBe(0)
    expect(rsi(Array(20).fill(5)).at(-1)).toBeNull()
    expect(rsi(up.slice(0, 14)).every((v) => v === null)).toBe(true)
  })
})

it('a moving average starts once it has enough days', () => {
  expect(movingAverage([1, 2, 3, 4, 10], 3)).toEqual([null, null, 2, 3, 17 / 3])
})

describe('moves on results days', () => {
  // Mon 2 to Mon 9 November 2026, closes made up
  const days: Day[] = [['2026-11-02', 100], ['2026-11-03', 101], ['2026-11-04', 111.1], ['2026-11-05', 99.99], ['2026-11-06', 100.9899], ['2026-11-09', 100.9899]].map(([date, price]) => ({ date: date as string, price: price as number }))
  const one = (date: string, time: string) => {
    const r = resultsMoves(days, [{ date, time }])
    if ('why' in r) throw new Error(r.why)
    return r.days[0]
  }
  it('after the close: that day’s close to the next one', () => {
    expect(one('2026-11-03', '16:30')).toMatchObject({ when: 'after the close', from: { date: '2026-11-03' }, to: { date: '2026-11-04' } })
    expect(one('2026-11-03', '16:30').move).toBeCloseTo(0.1)
  })
  it('before the open or during trading: the close before to that day’s', () => {
    expect(one('2026-11-05', '07:00')).toMatchObject({ when: 'before the open', from: { date: '2026-11-04' }, to: { date: '2026-11-05' } })
    expect(one('2026-11-05', '07:00').move).toBeCloseTo(-0.1)
    expect(one('2026-11-05', '12:00').when).toBe('during trading')
  })
  it('a weekend report is measured Friday to Monday', () => {
    expect(one('2026-11-07', '09:00')).toMatchObject({ from: { date: '2026-11-06' }, to: { date: '2026-11-09' } })
  })
  it('no close after it yet, or older than the prices: said, or left out, never worked over a gap', () => {
    const r = resultsMoves(days, [{ date: '2026-11-09', time: '16:05' }, { date: '2026-11-03', time: '16:30' }, { date: '2026-05-01', time: '16:30' }])
    expect(r).toMatchObject({ waiting: [{ date: '2026-11-09' }], days: [{ date: '2026-11-03' }] })
    expect(resultsMoves(days, [{ date: '2026-05-01', time: '16:30' }])).toHaveProperty('why')
    expect(resultsMoves(days, [{ date: '2026-12-01', time: '16:30' }])).toHaveProperty('why')
  })
  it('the usual day is the middle size of every move over the same stretch', () => {
    const r = resultsMoves(days, [{ date: '2026-11-03', time: '16:30' }])
    if ('why' in r) throw new Error(r.why)
    expect(r.typical).toBeCloseTo(0.1)
    expect(r.usual).toBeCloseTo(0.055) // of 10%, 10%, 1% and 0%
  })
})
