import { describe, expect, it } from 'vitest'
import { percentStep, percentTicks } from './axis'

/** One chart line holding these values, as percentStep reads it. */
const line = (...values: number[]) => ({ data: values.map((value) => ({ value })) })

describe('percentStep', () => {
  it('uses whole numbers from a 2-point spread up', () => {
    expect(percentStep([line(0, 2)])).toBe(1)
    expect(percentStep([line(-5, 5)])).toBe(1)
  })
  it('uses half points from a 1-point spread up to 2', () => {
    expect(percentStep([line(0, 1)])).toBe(0.5)
    expect(percentStep([line(0, 1.5)])).toBe(0.5)
  })
  it('uses tenths from a 0.2-point spread up to 1', () => {
    expect(percentStep([line(0, 0.2)])).toBe(0.1)
    expect(percentStep([line(0, 0.5)])).toBe(0.1)
  })
  it('uses hundredths for anything smaller', () => {
    expect(percentStep([line(0, 0.1)])).toBe(0.01)
  })
  it('gives 1 when there are no lines or no points', () => {
    expect(percentStep([])).toBe(1)
    expect(percentStep([line()])).toBe(1)
  })
  it('gives 0.01 for a flat line', () => {
    expect(percentStep([line(5, 5, 5)])).toBe(0.01)
  })
  it('measures across all lines, so far-apart lines get whole numbers', () => {
    // each line alone spans only 0.1, but together they span 10.1
    expect(percentStep([line(0, 0.1), line(10, 10.1)])).toBe(1)
  })
})

describe('percentTicks', () => {
  it('gives whole numbers with a true minus sign', () => {
    const ticks = percentTicks([2, 0, -2])
    expect(ticks).toEqual(['+2%', '0%', '−2%'])
    expect(ticks[2].charCodeAt(0)).toBe(0x2212)
    expect(ticks.join('')).not.toContain('-')
  })
  it('gives one decimal when a value needs it', () => {
    expect(percentTicks([0.5, 0, -0.5])).toEqual(['+0.5%', '0.0%', '−0.5%'])
  })
  it('gives two decimals when a value needs them', () => {
    expect(percentTicks([0.25, 0])).toEqual(['+0.25%', '0.00%'])
  })
  it('ignores floating-point noise when choosing decimals', () => {
    expect(percentTicks([2.0000000001, 0, -2])).toEqual(['+2%', '0%', '−2%'])
    expect(percentTicks([0.1 + 0.2, 0])).toEqual(['+0.3%', '0.0%'])
  })
  it('reads a tiny value as 0% with no sign', () => {
    expect(percentTicks([-0.0000001])).toEqual(['0%'])
  })
  it('gives an empty list for no values', () => {
    expect(percentTicks([])).toEqual([])
  })
})
