// Phase-4 check "Worker off → shows stale": the last good price stays, marked stale, never 0.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { peekQuote, refreshQuotes, saveFitting } from './live'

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

  it('asks for more than 40 symbols in parts, so none is left without an answer', async () => {
    const asked: string[][] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const list = new URL(url, 'http://x').searchParams.get('s')!.split(',')
      asked.push(list)
      return new Response(JSON.stringify(Object.fromEntries(list.map((s) => [s, good]))), { status: 200 })
    }))
    const many = Array.from({ length: 90 }, (_, i) => `T${i}`)
    await refreshQuotes(many)
    expect(asked.map((a) => a.length)).toEqual([40, 40, 10])
    expect(many.every((s) => peekQuote(s)?.quote)).toBe(true)
  })

  it('a quote that moved over 60% is held back, not shown', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ZZZ: { ...good, symbol: 'ZZZ', suspect: true } }), { status: 200 })))
    await refreshQuotes(['ZZZ'])
    expect(peekQuote('ZZZ')?.quote).toBeNull()
    expect(peekQuote('ZZZ')?.error).toMatch(/60%/)
  })
})

describe('saveFitting (iPhone storage is about 5 MB)', () => {
  it('drops the oldest saved answers until the rest fit, instead of saving nothing', () => {
    const limit = 2500
    const kept: Record<string, string> = {}
    const store = {
      setItem(k: string, v: string) {
        if (v.length > limit) throw new Error('QuotaExceededError')
        kept[k] = v
      },
    }
    const big = 'x'.repeat(1000)
    const v: Record<string, unknown> = { '/api/sec/company?ticker=A': big, '/api/sec/company?ticker=B': big, '/api/sec/company?ticker=C': big }
    expect(saveFitting('k', v, store)).toBe(2)
    expect(Object.keys(JSON.parse(kept.k))).toEqual(['/api/sec/company?ticker=B', '/api/sec/company?ticker=C'])
    expect(saveFitting('k', { huge: 'x'.repeat(5000) }, store)).toBe(0)
    expect(saveFitting('k', {}, undefined)).toBe(0)
  })
})
