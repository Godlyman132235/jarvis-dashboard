import { describe, expect, it } from 'vitest'
import { splitRuns } from './chartRuns'

const pt = (time: number) => ({ time, value: time * 10 })
const times = (runs: { time: number }[][]) => runs.map((r) => r.map((p) => p.time))

describe('splitRuns (no line across a gap)', () => {
  const data = [1, 2, 3, 4, 5, 6].map(pt)

  it('no gaps = one run, the very same array', () => {
    expect(splitRuns(data).runs[0]).toBe(data)
    expect(splitRuns(data, []).runs[0]).toBe(data)
    expect(splitRuns(data, []).blanks).toEqual([])
  })

  it('breaks the line wherever a gap date sits between two points', () => {
    const { runs, blanks } = splitRuns(data, [{ time: 3.5 }, { time: 5.5 }])
    expect(times(runs)).toEqual([[1, 2, 3], [4, 5], [6]])
    expect(blanks).toEqual([3.5, 5.5])
  })

  it('a lone point between two gaps is its own run; back-to-back gaps are one break', () => {
    expect(times(splitRuns(data, [{ time: 1.5 }, { time: 2.5 }]).runs)).toEqual([[1], [2], [3, 4, 5, 6]])
    expect(times(splitRuns(data, [{ time: 2.2 }, { time: 2.5 }]).runs)).toEqual([[1, 2], [3, 4, 5, 6]])
  })

  it('gaps before the first or after the last point only add blanks, no break and no empty run', () => {
    const { runs, blanks } = splitRuns(data, [{ time: 0 }, { time: 7 }])
    expect(times(runs)).toEqual([[1, 2, 3, 4, 5, 6]])
    expect(blanks).toEqual([0, 7])
  })

  it('a gap date that has a real value is ignored (the value wins); duplicates and order do not matter', () => {
    const { runs, blanks } = splitRuns(data, [{ time: 4 }, { time: 2.5 }, { time: 2.5 }])
    expect(times(runs)).toEqual([[1, 2], [3, 4, 5, 6]])
    expect(blanks).toEqual([2.5])
  })

  it('a line with only gaps has one empty run and the blanks', () => {
    expect(splitRuns([], [{ time: 1 }, { time: 2 }])).toEqual({ runs: [[]], blanks: [1, 2] })
  })

  it('never copies a value across a gap: every point lands in exactly one run, unchanged', () => {
    const { runs } = splitRuns(data, [{ time: 2.5 }, { time: 4.5 }])
    expect(runs.flat()).toEqual(data)
  })
})
