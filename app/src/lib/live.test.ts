// Phase-4 check "Worker off → shows stale": the last good price stays, marked stale, never 0.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { peekQuote, refreshQuotes } from './live'

const good = { symbol: 'AAPL', price: 355.58, prevClose: 354.55, changePct: 0.29, currency: 'USD', asOf: '2026-11-25T21:00:02Z', source: 'Yahoo Finance', suspect: false }

afterEach(() => vi.unstubAllGlobals())

describe('quotes when the price service fails', () => {
  it('keeps the last good price and marks it stale', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ AAPL: good }), { status: 200 })))
    await refreshQuotes(['AAPL'])
    expect(peekQuote('AAPL')?.quote?.price).toBe(355.58)
    expect(peekQuote('AAPL')?.quote?.stale).toBe(false)

    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await refreshQuotes(['AAPL'])
    const q = peekQuote('AAPL')!
    expect(q.quote?.price).toBe(355.58) // not 0, not blank
    expect(q.quote?.stale).toBe(true)
    expect(q.error).toMatch(/fetch/)
  })

  it('a quote that moved over 60% is held back, not shown', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ZZZ: { ...good, symbol: 'ZZZ', suspect: true } }), { status: 200 })))
    await refreshQuotes(['ZZZ'])
    expect(peekQuote('ZZZ')?.quote).toBeNull()
    expect(peekQuote('ZZZ')?.error).toMatch(/60%/)
  })
})
