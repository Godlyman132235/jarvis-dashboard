// Phase 4 Jarvis tools against a fake GitHub and a fake price service (no live calls).
import { beforeEach, describe, expect, it } from 'vitest'
import type { Lot } from '../../app/src/lib/market'
import type { WatchItem } from '../../app/src/lib/watchlist'
import { DataClient } from '../src/github'
import { Jarvis } from '../src/jarvis'
import type { Api } from '../src/finance'
import { FakeGithub } from './fakeGithub'
import { RESEARCH } from '../../app/src/finance/research'
import { validate } from '../src/validate'

const NOW = new Date('2026-11-26T04:00:00Z') // 12:00 Perth
const quote = (symbol: string, price: number, prevClose: number, currency: string) => ({
  symbol, name: `${symbol} Inc.`, exchange: 'NasdaqGS', currency, price, prevClose, change: price - prevClose,
  changePct: ((price - prevClose) / prevClose) * 100, asOf: '2026-11-25T21:00:00Z', source: 'Yahoo Finance', delayed: symbol.endsWith('.AX'), suspect: false,
})
const QUOTES: Record<string, unknown> = { AAPL: quote('AAPL', 150, 148, 'USD'), 'BHP.AX': quote('BHP.AX', 54, 52, 'AUD') }
const fakeApi: Api = async <T>(path: string) => {
  const u = new URL(`http://x${path}`)
  if (u.pathname === '/api/quotes') {
    const out: Record<string, unknown> = {}
    for (const s of u.searchParams.get('s')!.split(',')) out[s] = QUOTES[s] ?? { error: 'not found' }
    return out as T
  }
  if (u.pathname === '/api/fx') return { rate: u.searchParams.get('date') === 'latest' ? 1.52 : 1.5 } as T
  throw new Error('no route')
}

let gh: FakeGithub
let j: Jarvis
beforeEach(() => {
  gh = new FakeGithub()
  gh.set('todos/items.json', [])
  gh.set('habits/habits.json', [])
  gh.set('habits/log.json', {})
  j = new Jarvis(new DataClient({ token: 'test', fetch: gh.fetch }), () => NOW, fakeApi)
})

describe('finance tools', () => {
  it('get_quote: price, move, source and time, and the research-only line', async () => {
    const out = await j.finance.getQuote({ tickers: ['aapl', 'ZZZZ'] })
    expect(out).toMatch(/AAPL 150 USD \+1\.35% today \(previous close 148\) · Yahoo Finance, last trade 5:00am AWST/)
    expect(out).toMatch(/ZZZZ: \[NO DATA: not found\]/)
    expect(out).toMatch(/Research only\. Not financial advice\./)
  })

  it('add_lot: saves a valid lot and shows the cost maths', async () => {
    const out = await j.finance.addLot({ ticker: 'aapl', date: '2025-01-10', units: 10, price: 100, fees: 5 })
    expect(out).toMatch(/10 × AAPL at US\$100\.00 on 2025-01-10, fees US\$5\.00 → cost US\$1,005\.00/)
    const [l] = gh.json<Lot[]>('holdings/lots.json')
    expect(l).toMatchObject({ ticker: 'AAPL', exchange: 'US', currency: 'USD', units: 10, price: 100, fees: 5, source: 'manual' })
  })

  it('add_lot: refuses a future date, a wrong currency, an unknown ticker', async () => {
    await expect(j.finance.addLot({ ticker: 'AAPL', date: '2027-01-01', units: 1, price: 1 })).rejects.toThrow(/today or earlier/)
    await expect(j.finance.addLot({ ticker: 'AAPL', date: '2025-01-01', units: 1, price: 1, currency: 'AUD' })).rejects.toThrow(/trades in USD/)
    await expect(j.finance.addLot({ ticker: 'ZZZZ', date: '2025-01-01', units: 1, price: 1 })).rejects.toThrow(/Couldn't find ZZZZ/)
    expect(gh.writes).toBe(0)
  })

  it('watch_ticker: needs a source; private companies become news-only rows', async () => {
    await j.finance.watchTicker({ ticker: 'BHP.AX', industry: 'other', tier: 'major', source: 'ASX-listed since 1988 (Yahoo)' })
    await j.finance.watchTicker({ name: 'Anduril Industries', industry: 'Defence', tier: 'emerging', source: 'Not on SEC list, checked 2026-11-26' })
    const w = gh.json<WatchItem[]>('watchlist.json')
    expect(w.map((x) => [x.ticker, x.listed, x.industry])).toEqual([['BHP.AX', true, 'other'], [null, false, 'defence']])
    await expect(j.finance.watchTicker({ ticker: 'AAPL', industry: 'gaming', tier: 'major', source: 'x y z' })).rejects.toThrow(/Industry must be one of/)
  })

  it('snapshot gains a portfolio section with AUD totals', async () => {
    gh.set('holdings/lots.json', [{ id: 'l1', ticker: 'AAPL', exchange: 'US', date: '2025-01-10', units: 10, price: 100, fees: 0, currency: 'USD', source: 'manual' }])
    const s = await j.snapshot()
    // cost 1,000 × 1.50 = A$1,500; value 10 × 150 × 1.52 = A$2,280; day 10 × 2 × 1.52 = A$30.40
    expect(s).toMatch(/## Portfolio \(research only, not financial advice\)\nValue A\$2,280\.00 · today \+A\$30\.40/)
    expect(s).toMatch(/since bought \+A\$780\.00 \(\+52\.00%\)/)
  })
})

describe('research list', () => {
  it('fits the watchlist format: 5 major + 3 emerging listed per industry (plus private rows), each with a source', () => {
    const rows = RESEARCH.map((r) => ({ ...r, updated: '2026-11-26T00:00:00.000Z' }))
    expect(validate('watchlist.json', rows)).toBeNull()
    for (const ind of ['defence', 'energy', 'banking-fintech', 'ai-tech', 'healthcare', 'entertainment', 'other']) {
      const r = rows.filter((x) => x.industry === ind)
      expect(r.filter((x) => x.tier === 'major').length, ind).toBe(5)
      expect(r.filter((x) => x.tier === 'emerging').length, ind).toBeGreaterThanOrEqual(3)
    }
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length)
  })
})
