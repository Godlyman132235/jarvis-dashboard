// His limits, with made-up numbers (15% for one company, 30% for all US shares).
import { describe, expect, it } from 'vitest'
import { checkLimits, limitsOk, mergeLimits, NO_LIMITS, type Limits, type Position } from './limits'

const T = '2026-12-26T01:00:00Z'
const limits: Limits = { company: 15, us: 30, updated: T }
const p = (ticker: string, valueAud: number | null, o: Partial<Position> = {}): Position => ({ ticker, name: `${ticker} Inc`, type: 'EQUITY', currency: /\.AX$/.test(ticker) ? 'AUD' : 'USD', valueAud, ...o })
const check = (symbol: string, positions: Position[], l = limits) => checkLimits({ symbol, name: positions.find((x) => x.ticker === symbol)?.name ?? null, type: 'EQUITY', positions, limits: l })
const FUND = p('VAS.AX', 0, { type: 'ETF', name: 'Vanguard' })

describe('checkLimits', () => {
  it('a 20% holding is over, Australian or US', () => {
    for (const t of ['BHP.AX', 'AAPL']) expect(check(t, [p(t, 20), { ...FUND, valueAud: 80 }]).checks![0]).toMatchObject({ pct: 20, limit: 15, over: true })
  })
  it('three US companies at 12% each: only the US total is over', () => {
    const r = check('AAPL', [p('AAPL', 12), p('MSFT', 12), p('KO', 12), { ...FUND, valueAud: 64 }])
    expect(r.checks!.map((c) => [c.pct, c.over])).toEqual([[12, false], [36, true]])
  })
  it('funds and crypto are not US shares, but count in the whole', () => {
    const r = check('AAPL', [p('AAPL', 10), p('SPY', 40, { type: 'ETF' }), p('VFIAX', 30, { type: 'MUTUALFUND' }), p('BTC-USD', 20, { type: 'CRYPTOCURRENCY' })])
    expect(r.checks!.map((c) => c.pct)).toEqual([10, 10])
  })
  it('two listings or share classes are one company', () => {
    const r = check('GOOG', [p('GOOG', 10, { name: 'Alphabet Inc.' }), p('GOOGL', 10, { name: 'Alphabet Inc.' }), { ...FUND, valueAud: 80 }])
    expect(r.checks![0]).toMatchObject({ pct: 20, over: true })
  })
  it('exactly on the limit is not over', () => {
    expect(check('AAPL', [p('AAPL', 15), { ...FUND, valueAud: 85 }]).checks![0].over).toBe(false)
  })
  it('a share he doesn’t hold is 0%', () => {
    expect(check('NVDA', [p('AAPL', 40), { ...FUND, valueAud: 60 }]).checks!.map((c) => [c.pct, c.over])).toEqual([[0, false], [40, true]])
  })
  it('refuses when a price or the kind of holding is missing, and when nothing is set', () => {
    expect(check('AAPL', [p('AAPL', 10), p('MSFT', null)]).why).toContain('MSFT')
    expect(check('AAPL', [p('AAPL', 10, { type: null })]).why).toContain('AAPL')
    expect(check('AAPL', [p('AAPL', 10)], NO_LIMITS).why).toContain('not filled in')
    expect(check('AAPL', [p('AAPL', 10)], { ...limits, us: null })).toMatchObject({ notes: ['No limit set for US shares.'] })
  })
})

describe('the saved file', () => {
  it('newest wins, and a device that never set limits makes no file', () => {
    expect(mergeLimits(NO_LIMITS, null)).toBeNull()
    expect(mergeLimits(NO_LIMITS, limits)).toBe(limits)
    const newer = { ...limits, us: 35, updated: '2026-12-26T02:00:00Z' }
    expect(mergeLimits(newer, limits)).toBe(newer)
    expect(mergeLimits(limits, null)).toBe(limits)
  })
  it('refuses a file that isn’t limits', () => {
    expect(limitsOk(limits)).toBe(true)
    for (const bad of [null, [], { company: '15', us: 30, updated: T }, { company: 0, us: null, updated: T }, { company: 15, us: 130, updated: T }, { company: 15, us: 30, updated: 'x' }]) expect(limitsOk(bad)).toBe(false)
  })
})
