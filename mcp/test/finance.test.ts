// Phase 4 Jarvis tools against a fake GitHub and a fake price service (no live calls).
import { beforeEach, describe, expect, it } from 'vitest'
import { lotResult, totals, type Lot, type Quote } from '../../app/src/lib/market'
import { whatIfs, type HistoryAnswer } from '../../app/src/finance/maths'
import type { WatchItem } from '../../app/src/lib/watchlist'
import type { Block } from '../../app/src/lib/schedule'
import type { Todo } from '../../app/src/lib/todo'
import { buildSnapshot } from '../../jobs/snapshot'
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
/** Made-up closes up to the day before NOW: 700 weekdays, but only 50 for XNEW; every day of the week for BTC-USD. */
const history = (symbol: string): HistoryAnswer => ({
  symbol, name: symbol, currency: 'USD', splits: [], source: 'Yahoo Finance daily closes, adjusted for dividends and splits', asOf: NOW.toISOString(),
  days: Array.from({ length: 1200 }, (_, i): [string, number] => [new Date(Date.UTC(2026, 10, 25 - i)).toISOString().slice(0, 10), 100 + 5 * Math.sin(i)])
    .filter(([d]) => symbol === 'BTC-USD' || new Date(d).getUTCDay() % 6).slice(0, symbol === 'XNEW' ? 50 : 700).reverse(),
})
const fakeApi: Api = async <T>(path: string) => {
  const u = new URL(`http://x${path}`)
  if (u.pathname === '/api/history') return history(u.searchParams.get('s')!) as T
  if (u.pathname === '/api/fxseries') return { rates: history('X').days.map(([date]) => ({ date, rate: 1.5 })), source: 'Frankfurter (ECB reference rates)' } as T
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

  it('get_what_ifs: the app’s own figures, what they assume, and never called a forecast', async () => {
    const out = await j.finance.getWhatIfs({ ticker: 'aapl', way: 'replay', years: 5 })
    const r = whatIfs(history('AAPL'), { way: 'replay', years: 5 })
    if ('why' in r) throw new Error(r.why)
    expect(out).toContain(`the middle one US$${r.bands[2].at(-1)!.toFixed(2)}`)
    expect(out).toMatch(/NOT a forecast\. Start US\$100\.00, close of 2026-11-25/)
    expect(out).toMatch(/Assumes random 21-day stretches of its real past, crashes included: .*\(699 daily moves, 252 counted as a year\)/)
    expect(await j.finance.getWhatIfs({ ticker: 'BTC-USD' })).toContain('(699 daily moves, 365 counted as a year)')
    expect(out).toMatch(/moves against the A\$ not included/)
    expect(out).toMatch(/Source: Yahoo Finance daily closes.*\nResearch only\. Not financial advice\.$/)
    const aud = await j.finance.getWhatIfs({ ticker: 'AAPL', aud: true })
    expect(aud).toContain('Start A$150.00')
    expect(aud).toMatch(/past currency moves included[^]*Frankfurter/)
    expect(await j.finance.getWhatIfs({ ticker: 'XNEW' })).toMatch(/^XNEW: \[NO DATA: only 49 daily moves/)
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

  it('snapshot gains a portfolio section in percent', async () => {
    gh.set('holdings/lots.json', [{ id: 'l1', ticker: 'AAPL', exchange: 'US', date: '2025-01-10', units: 10, price: 100, fees: 0, currency: 'USD', source: 'manual' }])
    const s = await j.snapshot()
    // cost 1,000 × 1.50 = A$1,500; value 10 × 150 × 1.52 = A$2,280; day 10 × 2 × 1.52 = A$30.40
    expect(s).toMatch(/## Portfolio \(research only, not financial advice\)\nToday \+1\.35% · since bought \+52\.00%, in AUD/)
    expect(s).toContain('- AAPL: 150 USD, +1.35% today')
  })

  it('no line of the snapshot, returned or saved, holds a holding value, cost, dollar gain or share count', async () => {
    const lot = (id: string, ticker: string, units: number, price: number, currency: string): Lot => ({ id, ticker, exchange: currency === 'AUD' ? 'ASX' : 'US', date: '2025-01-10', units, price, fees: 7.77, currency, source: 'manual' })
    const lots = [lot('l1', 'AAPL', 7331, 123.45, 'USD'), lot('l2', 'BHP.AX', 9113, 41.19, 'AUD')]
    gh.set('holdings/lots.json', lots)
    const at = '2026-11-26T01:00:00.000Z'
    gh.set('requests/r1abcdef.json', { id: 'r1abcdef', text: 'add a lot: 7331 AAPL at $123.45', created: at, device: 'iPhone', status: 'pending', doneAt: null, result: null })
    gh.set('requests/r2abcdef.json', { id: 'r2abcdef', text: 'remind me to pay $50 for the excursion', created: at, device: 'iPhone', status: 'pending', doneAt: null, result: null })
    const more = ['I bought $5000 of AAPL yesterday', 'bought AAPL, 7331 at 123.45', 'sell 7331 aapl']
    more.forEach((text, i) => gh.set('requests/r' + (i + 3) + 'abcdef.json', { id: 'r' + (i + 3) + 'abcdef', text, created: at, device: 'iPhone', status: 'pending', doneAt: null, result: null }))
    await j.refreshSnapshot()
    const saved = gh.files.get('snapshot.md')!
    for (const s of [await j.snapshot(), saved]) {
      expect(s).toContain('AAPL: 150 USD')
      expect(s).toContain('add a lot: [amount left out] AAPL')
      expect(s).toContain('pay $50 for the excursion') // not about shares: left alone
      const rows = lots.map((l) => lotResult(l, QUOTES[l.ticker] as Quote, l.currency === 'AUD' ? 1 : 1.5, l.currency === 'AUD' ? 1 : 1.52))
      const t = totals(rows)
      const amounts = [5000, 7331, 9113, 123.45, 41.19, ...[t.costAud, t.valueAud, t.gainAud, t.dayAud, ...rows.flatMap((r) => [r.cost, r.value!, r.costAud!, r.valueAud!, r.dayAud!])].map((c) => c / 100)]
      const bare = s.replace(/,/g, '')
      for (const x of amounts) expect(bare).not.toContain(String(Math.abs(x) > 999 ? Math.floor(Math.abs(x)) : x))
    }
  })
})

describe('his own words in the snapshot', () => {
  // AAPL is held (its name comes from the quote), Zip Co is only watched, Tesla is neither
  const companies = [{ ticker: 'AAPL', name: 'Apple Inc.' }, { ticker: 'ZIP.AX', name: 'Zip Co' }, { ticker: 'V', name: 'Visa Inc.' }, { ticker: 'CBA.AX', name: 'Commonwealth Bank of Australia' }, { ticker: 'COST', name: 'Costco' }, { ticker: 'LYV', name: 'Live Nation' }]
  const at = '2026-11-26T01:00:00.000Z'
  const todo = (title: string) => ({ id: 't1', title, done: false, priority: 1, categories: [], due: '2026-11-26', repeat: null, created: at, updated: at }) as unknown as Todo
  const blockOf = (title: string) => ({ id: 'b1', title, start: '2026-11-26T11:00:00+08:00', end: '2026-11-26T13:00:00+08:00', category: 'Other', source: 'manual', updated: at }) as unknown as Block
  const snap = (text: string, where: 'request' | 'todo' | 'block') =>
    buildSnapshot({
      todos: where === 'todo' ? [todo(text)] : [], habits: [], log: {}, blocks: where === 'block' ? [blockOf(text)] : [],
      requests: where === 'request' ? [{ id: 'r1abcdef', text, status: 'pending' }] : [], companies,
    }, NOW)

  it.each([
    'I bought $5000 of AAPL yesterday', 'bought AAPL, 7331 at 123.45', 'sell 7331 aapl', 'log my buy: 7331 Apple at $123.45', 'add a lot: 7331 AAPL at $123.45',
    'invest $5000 on Friday', 'sold 7331', '7331 aapl', 'aapl 7331', 'Apple is up $5000 for me', 'check zip: 7331', '7331 v', 'commonwealth bank, 7331', '7331 TSLA', 'TSLA: 7331',
    '7331 tsla @ 300', '7331 at 123.45', 'own twelve aapl', 'twelve Apple', 'COST is up $5000', '7331 cost', 'cost, 7331', 'twelve NVDA', 'forty-two CBA and 7331', 'live nation 7331',
  ])('%s: the amounts stay out of requests, to-dos and blocks', (text) => {
    for (const where of ['request', 'todo', 'block'] as const) {
      const s = snap(text, where)
      expect(s, where).toContain('[amount left out]')
      expect(s, where).not.toMatch(/7331|5000|123\.45|\b300\b|twelve|forty/)
    }
  })

  it.each(['pay $50 for the excursion', 'renew passport $412', 'read 20 pages', 'WACE 2027 plan', 'dinner for 6 at 7:30pm', '30 pushups', 'excursion cost $50', 'watch live at 7:30pm, 2 hours'])('%s: left as he wrote it', (text) => {
    for (const where of ['request', 'todo', 'block'] as const) expect(snap(text, where), where).toContain(text)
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
