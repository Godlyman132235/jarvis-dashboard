// The prices job end to end with a fake price service and a fake GitHub (no live calls).
import { describe, expect, it } from 'vitest'
import { candlesFrom, runPrices, type Api } from '../../jobs/prices'
import top20Seed from '../../jobs/top20-seed.json'
import { DataClient } from '../src/github'
import { FakeGithub } from './fakeGithub'

const OPEN_US = new Date('2026-11-25T15:30:00Z') // Wed 10:30 New York (EST): US open, ASX closed
const SAT = new Date('2026-11-28T02:00:00Z')

const yq = (symbol: string, price: number, prev: number, extra: Record<string, unknown> = {}) => ({
  symbol, name: symbol, exchange: 'NasdaqGS', currency: symbol.endsWith('.AX') ? 'AUD' : 'USD', price, prevClose: prev, change: price - prev, changePct: ((price - prev) / prev) * 100,
  asOf: '2026-11-25T15:25:00.000Z', fetched: '2026-11-25T15:30:00.000Z', source: 'Yahoo Finance', delayed: false, suspect: false, ...extra,
})
// daily candles: Mon 23 Nov, Tue 24 Nov, and today's unfinished Wed 25 Nov (14:30Z open)
const points = [
  { t: Date.parse('2026-11-23T14:30:00Z') / 1000, o: 100, h: 102, l: 99, c: 101, v: 1000 },
  { t: Date.parse('2026-11-24T14:30:00Z') / 1000, o: 101, h: 104, l: 100, c: 103, v: 1200 },
  { t: Date.parse('2026-11-25T14:30:00Z') / 1000, o: 103, h: 105, l: 102, c: 104, v: 300 },
]

function fakeApi(over: { quotes?: (s: string) => unknown; fxFail?: boolean } = {}) {
  const calls: string[] = []
  const api: Api = async <T>(path: string) => {
    calls.push(path)
    if (path.startsWith('/api/quotes')) {
      const syms = decodeURIComponent(path.split('s=')[1]).split(',')
      return Object.fromEntries(syms.map((s) => [s, over.quotes ? over.quotes(s) : yq(s, 110, 100)])) as T
    }
    if (path.startsWith('/api/fx')) {
      if (over.fxFail) throw new Error('upstream 503')
      return { base: 'AUD', to: 'USD', rate: 0.65, date: '2026-11-25', source: 'Frankfurter (ECB reference rate)' } as T
    }
    if (path.startsWith('/api/chart')) return { quote: {}, points } as T
    throw new Error(`unexpected ${path}`)
  }
  return { api, calls }
}

function setup() {
  const gh = new FakeGithub()
  gh.set('holdings/lots.json', [{ id: 'l1', ticker: 'NVDA', exchange: 'US', date: '2025-01-01', units: 1, price: 1, fees: 0, currency: 'USD', source: 'manual' }])
  gh.set('watchlist.json', [{ id: 'w-aapl', ticker: 'AAPL', name: 'Apple', industry: 'ai-tech', listed: true, tier: 'major', note: null, source: 'test' }])
  return { gh, data: new DataClient({ token: 't', fetch: gh.fetch }) }
}

describe('prices job', () => {
  it('stops quickly when both markets are closed (nothing fetched, nothing written)', async () => {
    const { gh, data } = setup()
    const { api, calls } = fakeApi()
    const logs: string[] = []
    const r = await runPrices(data, { now: SAT, api, log: (s) => logs.push(s) })
    expect(r.skipped).toBe(true)
    expect(calls).toHaveLength(0)
    expect(gh.writes).toBe(0)
    expect(logs[0]).toMatch(/Both markets are closed/)
  })

  it('seeds top-20, fetches only the open market, writes valid quotes, fx and history', async () => {
    const { gh, data } = setup()
    const { api, calls } = fakeApi()
    const r = await runPrices(data, { now: OPEN_US, api, log: () => {} })
    expect(r.skipped).toBe(false)
    const top = gh.json<{ ticker: string; source: string; asOf: string }[]>('market/top20.json')
    expect(top).toHaveLength(40)
    expect(top.every((t) => t.source && t.asOf)).toBe(true)
    expect(top20Seed).toHaveLength(40)
    const q = gh.json<Record<string, { price: number; prevClose: number; asOf: string; source: string; stale: boolean }>>('market/quotes.json')
    expect(q.NVDA).toMatchObject({ price: 110, prevClose: 100, source: 'Yahoo Finance', stale: false })
    expect(q.AAPL).toBeDefined()
    expect(Object.keys(q).some((s) => s.endsWith('.AX'))).toBe(false) // ASX is closed: not fetched
    expect(calls.filter((c) => c.startsWith('/api/quotes')).join(',')).not.toMatch(/\.AX/)
    expect(gh.json<Record<string, { rate: number; asOf: string; source: string }>>('market/fx.json').AUDUSD).toMatchObject({ rate: 0.65, stale: false })
    // history: file for a ticker without one; today's unfinished candle left out, oldest first
    const h = gh.json<{ time: string; close: number }[]>('market/history/NVDA.json')
    expect(h.map((c) => c.time)).toEqual(['2026-11-23', '2026-11-24'])
    expect(r.history).toBeGreaterThan(0)
  })

  it('a failed quote keeps the last good value marked stale; a suspect one is rejected, never patched', async () => {
    const { gh, data } = setup()
    gh.set('market/top20.json', [])
    gh.set('market/quotes.json', {
      NVDA: { price: 105, currency: 'USD', prevClose: 100, asOf: '2026-11-25T14:40:00Z', source: 'Yahoo Finance', stale: false },
      AAPL: { price: 50, currency: 'USD', prevClose: 49, asOf: '2026-11-25T14:40:00Z', source: 'Yahoo Finance', stale: false },
    })
    const { api } = fakeApi({ quotes: (s) => (s === 'NVDA' ? { error: 'upstream 502' } : s === 'AAPL' ? yq('AAPL', 300, 50, { suspect: true }) : yq(s, 1, 1)) })
    // a third ticker keeps the run from counting as "nothing fetched"
    gh.set('watchlist.json', [
      { id: 'w1', ticker: 'AAPL', name: 'Apple', industry: 'ai-tech', listed: true, tier: 'major', note: null, source: 'test' },
      { id: 'w2', ticker: 'MSFT', name: 'Microsoft', industry: 'ai-tech', listed: true, tier: 'major', note: null, source: 'test' },
    ])
    const r = await runPrices(data, { now: OPEN_US, api, log: () => {} })
    expect(r.failed).toEqual(['NVDA'])
    expect(r.rejected).toEqual(['AAPL'])
    const q = gh.json<Record<string, { price: number; stale: boolean }>>('market/quotes.json')
    expect(q.NVDA).toMatchObject({ price: 105, stale: true })
    expect(q.AAPL).toMatchObject({ price: 50, stale: true }) // not 300
    expect(q.MSFT).toMatchObject({ price: 1, stale: false })
  })

  it('FX failure keeps the old rate, marked stale', async () => {
    const { gh, data } = setup()
    gh.set('market/fx.json', { AUDUSD: { rate: 0.64, asOf: '2026-11-24T00:00:00Z', source: 'Frankfurter' } })
    const r = await runPrices(data, { now: OPEN_US, api: fakeApi({ fxFail: true }).api, log: () => {} })
    expect(r.fx).toBe('stale')
    expect(gh.json<Record<string, { rate: number; stale: boolean }>>('market/fx.json').AUDUSD).toMatchObject({ rate: 0.64, stale: true })
  })

  it('fails loudly when nothing could be fetched (last values kept)', async () => {
    const { data } = setup()
    const api: Api = async () => {
      throw new Error('upstream 503')
    }
    await expect(runPrices(data, { now: OPEN_US, api, log: () => {} })).rejects.toThrow(/No price could be fetched/)
  })

  it('an identical second run writes nothing new', async () => {
    const { gh, data } = setup()
    const { api } = fakeApi()
    await runPrices(data, { now: OPEN_US, api, log: () => {} })
    const w = gh.writes
    await runPrices(data, { now: OPEN_US, api, log: () => {} })
    expect(gh.writes - w).toBe(0)
  })

  it('candlesFrom: oldest first, gaps stay gaps, unfinished day dropped only while open', () => {
    const gap = [...points.slice(0, 2), { t: Date.parse('2026-11-20T14:30:00Z') / 1000, o: 0, h: 0, l: 0, c: 0, v: null }]
    const rows = candlesFrom(gap, 'NVDA', OPEN_US.getTime(), {})
    expect(rows.map((r) => r.time)).toEqual(['2026-11-23', '2026-11-24'])
    expect(candlesFrom(points, 'NVDA', SAT.getTime(), {}).map((r) => r.time)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25'])
  })
})
