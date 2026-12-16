// chartSymbols: which holdings get their own line on the finance chart (the combined "Mine"
// line is separate and always counts every lot). Pure function, fixed inputs only.
import { describe, expect, it } from 'vitest'
import { chartSymbols } from './data'

const lots = (...tickers: string[]) => tickers.map((ticker) => ({ ticker }))

describe('chartSymbols', () => {
  it('no lots → no holding lines (the chart shows only the 3 benchmark indexes)', () => {
    expect(chartSymbols([])).toEqual([])
  })

  it('upper-cases and merges duplicates (same ticker in any case, many lots)', () => {
    expect(chartSymbols(lots('cba.ax', 'CBA.AX', 'nvda'))).toEqual(['CBA.AX', 'NVDA'])
    expect(chartSymbols(lots('NVDA', 'nvda', 'Nvda'))).toEqual(['NVDA'])
  })

  it('keeps the order each ticker first appears in', () => {
    expect(chartSymbols(lots('MSFT', 'BHP.AX', 'AAPL', 'bhp.ax'))).toEqual(['MSFT', 'BHP.AX', 'AAPL'])
  })

  it('draws at most 8 holdings: 10 distinct tickers → the first 8', () => {
    const ten = ['A1', 'B2', 'C3', 'D4', 'E5', 'F6', 'G7', 'H8', 'I9', 'J10']
    expect(chartSymbols(lots(...ten))).toEqual(ten.slice(0, 8))
  })

  it('the cap counts distinct tickers, not lots (9 lots of 2 tickers still gives 2)', () => {
    expect(chartSymbols(lots('AAPL', 'AAPL', 'AAPL', 'BHP.AX', 'aapl', 'bhp.ax', 'AAPL', 'AAPL', 'AAPL'))).toEqual(['AAPL', 'BHP.AX'])
  })

  it('exactly 8 distinct tickers are all kept; a 9th is dropped', () => {
    const eight = ['A1', 'B2', 'C3', 'D4', 'E5', 'F6', 'G7', 'H8']
    expect(chartSymbols(lots(...eight))).toEqual(eight)
    expect(chartSymbols(lots(...eight, 'I9'))).toEqual(eight)
  })
})
