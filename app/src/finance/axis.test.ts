import { describe, expect, it } from 'vitest'
import { percentRange, percentScaleWidth, percentStep, percentTicks } from './axis'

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

/** A space the chart draws as wide as a digit. */
const GAP = '\u00a0'

describe('percentTicks', () => {
  it('gives whole numbers with a true minus sign', () => {
    const ticks = percentTicks([2, 0, -2])
    expect(ticks).toEqual(['+2%', `${GAP}0%`, '−2%'])
    expect(ticks[2].charCodeAt(0)).toBe(0x2212)
    expect(ticks.join('')).not.toContain('-')
  })
  it('gives one decimal when a value needs it', () => {
    expect(percentTicks([0.5, 0, -0.5])).toEqual(['+0.5%', `${GAP}0.0%`, '−0.5%'])
  })
  it('gives two decimals when a value needs them', () => {
    expect(percentTicks([0.25, 0])).toEqual(['+0.25%', `${GAP}0.00%`])
  })
  it('ignores floating-point noise when choosing decimals', () => {
    expect(percentTicks([2.0000000001, 0, -2])).toEqual(['+2%', `${GAP}0%`, '−2%'])
    expect(percentTicks([0.1 + 0.2, 0])).toEqual(['+0.3%', `${GAP}0.0%`])
  })
  it('reads a tiny value as 0% with no sign', () => {
    expect(percentTicks([-0.0000001])).toEqual(['0%'])
  })
  it('gives an empty list for no values', () => {
    expect(percentTicks([])).toEqual([])
  })
  it('pads every label to one width, so the digits and % signs line up', () => {
    const ticks = percentTicks([10, 5, 0, -5], 1)
    expect(ticks).toEqual(['+10%', `${GAP}+5%`, `${GAP}${GAP}0%`, `${GAP}−5%`])
    expect(new Set(ticks.map((t) => t.length)).size).toBe(1)
  })
})

describe('a whole-number scale (step 1)', () => {
  it('leaves a 2.5 line without a label and keeps the whole ones whole', () => {
    expect(percentTicks([0, -2.5, -5], 1)).toEqual([`${GAP}0%`, '', '−5%'])
    expect(percentTicks([2, 0, -2], 1)).toEqual(['+2%', `${GAP}0%`, '−2%'])
  })
})

describe('percentRange: the ends land on a label', () => {
  it('moves both ends out to the next step', () => {
    expect(percentRange(-1.7, 0.9, 1)).toEqual({ minValue: -2, maxValue: 1 })
    const half = percentRange(-0.3, 0.8, 0.5)
    expect(half.minValue).toBeCloseTo(-0.5, 9)
    expect(half.maxValue).toBeCloseTo(1, 9)
  })
  it('keeps ends that are already on a label, even with rounding noise', () => {
    const r = percentRange(-2.0000000001, 1.0000000001, 1)
    expect(r.minValue).toBeCloseTo(-2, 6)
    expect(r.maxValue).toBeCloseTo(1, 6)
  })
  it('never collapses to nothing for a flat line', () => {
    const r = percentRange(0, 0, 0.01)
    expect(r.maxValue).toBeGreaterThan(r.minValue)
  })
})

describe('percentScaleWidth', () => {
  it('is the same width for every line within plus or minus 9.99', () => {
    const w = percentScaleWidth([line(0, 2)])
    expect(percentScaleWidth([line(-9.99, 9.99)])).toBe(w)
    expect(percentScaleWidth([line(-1.27, 3)])).toBe(w)
    expect(percentScaleWidth([line(0)])).toBe(w)
  })

  it('is wider once a value reaches 10, and wider again at 100', () => {
    const small = percentScaleWidth([line(9.99)])
    const ten = percentScaleWidth([line(10)])
    const hundred = percentScaleWidth([line(100)])
    expect(ten).toBeGreaterThan(small)
    expect(hundred).toBeGreaterThan(ten)
  })

  it('works for no lines and for lines with no points', () => {
    const w = percentScaleWidth([line(0)])
    expect(percentScaleWidth([])).toBe(w)
    expect(percentScaleWidth([{ data: [] }])).toBe(w)
  })

  it('a negative and a positive value of the same size give the same width', () => {
    expect(percentScaleWidth([line(-12.5)])).toBe(percentScaleWidth([line(12.5)]))
    expect(percentScaleWidth([line(-150)])).toBe(percentScaleWidth([line(150)]))
  })
})
