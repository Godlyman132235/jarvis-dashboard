import { describe, expect, it } from 'vitest'
import { sliceShowAll } from './ShowAll'

const rows = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

describe('sliceShowAll (short list + "Show all N")', () => {
  it('shows an empty list and one that fits as they are, with nothing hidden', () => {
    expect(sliceShowAll(rows(0), 8, false)).toEqual({ shown: [], hidden: 0, collapsible: false })
    expect(sliceShowAll(rows(5), 8, false)).toMatchObject({ shown: rows(5), hidden: 0, collapsible: false })
    expect(sliceShowAll(rows(8), 8, false)).toMatchObject({ shown: rows(8), hidden: 0, collapsible: false })
  })

  it('does not collapse when only 1 or 2 rows would be hidden', () => {
    expect(sliceShowAll(rows(9), 8, false)).toMatchObject({ shown: rows(9), hidden: 0, collapsible: false })
    expect(sliceShowAll(rows(10), 8, false)).toMatchObject({ shown: rows(10), hidden: 0, collapsible: false })
  })

  it('collapses to the first rows from 3 hidden up, and says how many are hidden', () => {
    expect(sliceShowAll(rows(11), 8, false)).toEqual({ shown: rows(8), hidden: 3, collapsible: true })
    expect(sliceShowAll(rows(37), 8, false)).toEqual({ shown: rows(8), hidden: 29, collapsible: true })
  })

  it('shows every row once open, still collapsible, with nothing hidden', () => {
    expect(sliceShowAll(rows(37), 8, true)).toEqual({ shown: rows(37), hidden: 0, collapsible: true })
  })

  it('an open list that has shrunk to fit is no longer collapsible', () => {
    expect(sliceShowAll(rows(9), 8, true)).toMatchObject({ shown: rows(9), hidden: 0, collapsible: false })
  })

  it('uses its own first-page size (10 for the watchlist)', () => {
    expect(sliceShowAll(rows(12), 10, false)).toMatchObject({ shown: rows(12), hidden: 0, collapsible: false })
    expect(sliceShowAll(rows(13), 10, false)).toEqual({ shown: rows(10), hidden: 3, collapsible: true })
  })
})
