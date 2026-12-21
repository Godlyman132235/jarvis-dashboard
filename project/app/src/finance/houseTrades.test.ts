import { describe, expect, it } from 'vitest'
import { amountLabel, filingYear, ptrPath, readPtrAnswer } from './houseTrades'

describe('House trade helpers', () => {
  it('words an amount range, an open range and a missing one', () => {
    expect(amountLabel({ min: 1001, max: 15000 })).toBe('US$1,001 – US$15,000')
    expect(amountLabel({ min: 1000000, max: null })).toBe('Over US$1,000,000')
    expect(amountLabel(null)).toBeNull()
  })
  it('takes the year from the PDF link only when it has the Clerk shape', () => {
    expect(filingYear('https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2025/20030630.pdf')).toBe(2025)
    expect(filingYear('https://example.com/x.pdf')).toBeNull()
  })
  it('builds the route path from year and doc', () => {
    expect(ptrPath(2025, '20030630')).toBe('/api/house/ptr?year=2025&doc=20030630')
  })
  it('rejects an answer that is not the expected shape', () => {
    expect(() => readPtrAnswer({ error: 'x' })).toThrow('unexpected answer')
    expect(() => readPtrAnswer(null)).toThrow()
    const ok = { doc: '1', year: 2025, trades: [], scanned: true, source: 'u', fetched: 't' }
    expect(readPtrAnswer(ok)).toBe(ok)
  })
})
