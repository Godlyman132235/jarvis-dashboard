// His limits, with made-up numbers (15% for one company, 33% for the US, 12% for any other country).
import { describe, expect, it } from 'vitest'
import { checkLimits, kindOf, limitsOk, MANY, mergeLimits, NO_LIMITS, spreadOf, type Limits, type Lookup, type Position, type Spread } from './limits'

const T = '2026-12-26T01:00:00Z'
const limits: Limits = { company: 15, us: 33, updated: T }
const p = (ticker: string, valueAud: number | null, o: Partial<Position> = {}): Position => ({ ticker, name: `${ticker} Inc`, type: 'EQUITY', currency: /\.AX$/.test(ticker) ? 'AUD' : 'USD', valueAud, ...o })
const check = (symbol: string, positions: Position[], l = limits) => checkLimits({ symbol, name: positions.find((x) => x.ticker === symbol)?.name ?? null, type: 'EQUITY', currency: /\.AX$/.test(symbol) ? 'AUD' : 'USD', positions, limits: l, looks: {} })
const FUND = p('VAS.AX', 0, { type: 'ETF', name: 'Vanguard' })

describe('checkLimits', () => {
  it('a 20% holding is over, Australian or US', () => {
    for (const t of ['BHP.AX', 'AAPL']) expect(check(t, [p(t, 20), { ...FUND, valueAud: 80 }]).checks![0]).toMatchObject({ pct: 20, limit: 15, over: true })
  })
  it('three US companies at 12% each: only the US total is over', () => {
    const r = check('AAPL', [p('AAPL', 12), p('MSFT', 12), p('KO', 12), { ...FUND, valueAud: 64 }])
    expect(r.checks!.map((c) => [c.pct, c.over])).toEqual([[12, false], [36, true]])
  })
  it('a mutual fund, crypto and a fund whose country isn’t known are not in the US line, but count in the whole', () => {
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
    expect(check('AAPL', [p('AAPL', 10)], { ...limits, us: null })).toMatchObject({ notes: ['No limit set for the United States.'] })
  })
})

const split = (countries: [string, number][], rest = 0): Lookup => ({ split: { countries: countries.map(([code, pct]) => ({ code, pct })), rest, date: '2026-12-24', source: 'Fund company', url: 'https://example.com' } })
const etf = (ticker: string, valueAud: number, name = `${ticker} fund`) => p(ticker, valueAud, { type: 'ETF', name })
const both: Limits = { ...limits, usAim: 25, other: 12 }
const spread = (ps: Position[], looks: Record<string, Lookup> = {}, l = both) => spreadOf(ps, l, looks) as Spread
const line = (s: Spread, code: string) => s.lines.find((x) => x.code === code)
const whole = (s: Spread) => [...s.lines, ...s.unknown, ...s.many].reduce((t, x) => t + x.pct, 0) + s.unnamed + s.funds + s.other

describe('countries', () => {
  const US500 = { 'IVV.AX': split([['US', 100]]) }
  it('an S&P 500 ETF bought on the ASX counts as the US, together with a single US share', () => {
    const s = spread([etf('IVV.AX', 25), p('AAPL', 10), p('BHP.AX', 10), p('VFIAX', 55, { type: 'MUTUALFUND' })], US500)
    expect(line(s, 'US')).toMatchObject({ name: 'United States', pct: 35, etfs: 25, shares: 10, limit: 33, aim: 25, over: true })
    expect(line(s, 'AU')).toMatchObject({ pct: 10, etfs: 0, limit: 12, aim: null, over: false })
  })
  it('a world ETF is split by its own figures and adds up to its whole value', () => {
    const s = spread([etf('WRLD.AX', 80), etf('IVV.AX', 20)], { ...US500, 'WRLD.AX': split([['US', 70], ['JP', 20], ['GB', 7.5]], 2.5) })
    expect(s.lines.map((l) => [l.code, l.pct])).toEqual([['US', 76], ['JP', 16], ['GB', 6]])
    expect(s.unnamed).toBe(2)
    expect(line(s, 'JP')!.over).toBe(true)
    expect(whole(s)).toBeCloseTo(100)
    expect(s.sources.map((x) => x.ticker)).toEqual(['WRLD.AX', 'IVV.AX'])
  })
  it('an unknown country is named, not guessed, whatever the fund is called', () => {
    const s = spread([etf('JPN.AX', 40, 'Japan Shares ETF'), etf('IVV.AX', 60)], { ...US500, 'JPN.AX': { why: 'no figures' } })
    expect(s.lines.map((l) => l.code)).toEqual(['US'])
    expect(s.unknown).toEqual([{ ticker: 'JPN.AX', name: 'Japan Shares ETF', pct: 40, why: 'no figures', loading: false }])
    expect(whole(s)).toBe(100)
  })
  it('his pick fills the gap, his “no single country” leaves it out, published figures win over a pick', () => {
    const T2 = { updated: T }
    const l: Limits = { ...both, countries: { 'JPN.AX': { country: 'JP', ...T2 }, 'GOLD.AX': { country: MANY, ...T2 }, 'IVV.AX': { country: 'AU', ...T2 } } }
    const s = spread([etf('JPN.AX', 40), etf('GOLD.AX', 30), etf('IVV.AX', 30)], US500, l)
    expect(s.lines.map((x) => [x.code, x.pct])).toEqual([['JP', 40], ['US', 30]])
    expect(s.many).toEqual([{ ticker: 'GOLD.AX', pct: 30 }])
    const back = spread([etf('JPN.AX', 40)], {}, { ...l, countries: { 'JPN.AX': { country: null, ...T2 } } })
    expect(back.unknown).toHaveLength(1)
  })
  it('exactly on a limit is not over; just past it is', () => {
    expect(line(spread([etf('IVV.AX', 33), p('BTC-USD', 67, { type: 'CRYPTOCURRENCY' })], US500), 'US')).toMatchObject({ pct: 33, over: false })
    expect(line(spread([etf('IVV.AX', 33.1), p('BTC-USD', 66.9, { type: 'CRYPTOCURRENCY' })], US500), 'US')).toMatchObject({ pct: 33.1, over: true })
  })
  it('two buys of the same fund are one holding', () => {
    expect(spread([etf('X.AX', 10), etf('X.AX', 15), p('AAPL', 75)], { 'X.AX': { why: 'no figures' } }).unknown.map((u) => u.pct)).toEqual([25])
  })
  it('mutual funds have their own share and are in no country, even with figures or a pick', () => {
    const s = spread([p('VFIAX', 45, { type: 'MUTUALFUND' }), etf('IVV.AX', 55)], { ...US500, VFIAX: split([['US', 100]]) }, { ...both, countries: { VFIAX: { country: 'US', updated: T } } })
    expect(s).toMatchObject({ funds: 45, etfs: 55, shares: 0, other: 0, unknown: [] })
    expect(line(s, 'US')).toMatchObject({ pct: 55, etfs: 55 })
  })
  it('no holdings, and a holding with no price, say so instead of a number', () => {
    expect(spreadOf([], both, {})).toEqual({ why: 'no holdings yet' })
    expect(spreadOf([etf('IVV.AX', 10), p('MSFT', null)], both, US500).why).toContain('MSFT')
  })
  it('with no limits set the shares still show', () => {
    expect(line(spread([etf('IVV.AX', 10)], US500, NO_LIMITS), 'US')).toMatchObject({ pct: 100, limit: null, over: false })
  })
  it('a fund Yahoo calls a share is still a fund', () => {
    expect(kindOf('EQUITY', 'Vanguard Morningstar US Total Market Shares Index ETF')).toBe('ETF')
    expect(kindOf('EQUITY', 'BHP Group Limited')).toBe('EQUITY')
    expect(kindOf(null, 'X ETF')).toBeNull()
  })
})

describe('a fund’s own page', () => {
  const page = (symbol: string, looks: Record<string, Lookup>, ps: Position[], type = 'ETF') => checkLimits({ symbol, name: 'A fund', type, currency: 'AUD', positions: ps, limits: both, looks })
  it('shows its country’s line, not the one-company one', () => {
    const r = page('IVV.AX', { 'IVV.AX': split([['US', 99.8]], 0.2) }, [etf('IVV.AX', 100)])
    expect(r.checks).toEqual([{ label: 'United States, ETFs and shares together', pct: 99.8, limit: 33, aim: 25, over: true }])
    expect(r.notes!.join(' ')).toContain('Countries: Fund company, 24 Dec 2026.')
  })
  it('a fund over many countries: the biggest three, and any that is over', () => {
    const looks = { 'WRLD.AX': split([['US', 40], ['JP', 20], ['GB', 15], ['FR', 13], ['DE', 12]]), 'FRA.AX': split([['FR', 100]]) }
    const r = page('WRLD.AX', looks, [etf('WRLD.AX', 50), etf('FRA.AX', 10), p('BTC-USD', 40, { type: 'CRYPTOCURRENCY' })])
    expect(r.checks!.map((c) => [c.label.split(',')[0], c.pct, c.over])).toEqual([['United States', 20, false], ['Japan', 10, false], ['United Kingdom', 7.5, false], ['France', 16.5, true]])
    expect(r.notes!.join(' ')).toContain('It covers 5 countries')
  })
  it('asks him when nobody knows, and never for a mutual fund', () => {
    expect(page('X.AX', { 'X.AX': { why: 'no figures' } }, [etf('X.AX', 10)])).toMatchObject({ checks: [], pick: true, notes: [expect.stringContaining('isn’t known: no figures')] })
    expect(page('M', {}, [etf('X.AX', 10)], 'MUTUALFUND')).toEqual({ checks: [], notes: ['Mutual funds are not counted in any country’s limit.'] })
  })
})

describe('a page with no quote yet', () => {
  const US500 = { 'IVV.AX': split([['US', 100]]) }
  const bare = (symbol: string, positions: Position[], noQuote: string | null = null) => checkLimits({ symbol, name: null, type: null, currency: '', noQuote, positions, limits: both, looks: US500 })
  const others = [p('KO', 40), etf('IVV.AX', 60)]
  it('a US share or an ASX ETF he doesn’t hold: nothing is placed, no country asked for, while it loads', () => {
    for (const t of ['AAPL', 'NVDA', 'VTS.AX']) expect(bare(t, others)).toEqual({ checks: [], notes: ['Waiting for its quote before checking it against your limits…'] })
  })
  it('and when the quote fails, it says why', () => {
    for (const t of ['AAPL', 'VTS.AX']) expect(bare(t, others, 'service 502')).toEqual({ why: `no quote for ${t} (service 502), so what it is and its country can’t be checked` })
  })
  it('one he holds is checked with what his holdings already say', () => {
    expect(bare('KO', others, 'service 502').checks!.map((c) => [c.label.split(',')[0], c.pct, c.over])).toEqual([['This company', 40, true], ['United States', 100, true]])
    expect(bare('IVV.AX', others, 'service 502').checks!.map((c) => [c.label.split(',')[0], c.pct])).toEqual([['United States', 100]])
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
  it('an older file, without aims or countries, still reads and is left as it is', () => {
    expect(limitsOk(limits)).toBe(true)
    expect(mergeLimits(NO_LIMITS, limits)).toBe(limits)
    expect(checkLimits({ symbol: 'AAPL', name: null, type: 'EQUITY', currency: 'USD', positions: [p('AAPL', 10)], limits, looks: {} }).checks).toHaveLength(2)
  })
  it('a country picked on one device and a number changed on another both survive', () => {
    const later = '2026-12-26T03:00:00Z'
    const phone: Limits = { ...NO_LIMITS, countries: { 'X.AX': { country: 'JP', updated: later } } }
    expect(mergeLimits(phone, null)).toBe(phone)
    const mac: Limits = { ...limits, countries: { 'X.AX': { country: 'CN', updated: T }, 'Y.AX': { country: 'IN', updated: T } } }
    const joined = { ...mac, countries: { 'X.AX': { country: 'JP', updated: later }, 'Y.AX': { country: 'IN', updated: T } } }
    expect(mergeLimits(phone, mac)).toEqual(joined)
    expect(mergeLimits(mac, phone)).toEqual(joined)
  })
  it('refuses a file that isn’t limits', () => {
    for (const bad of [{ ...limits, other: 0 }, { ...limits, usAim: '37' }, { ...limits, countries: [] }, { ...limits, countries: { X: { country: 'Japan', updated: T } } }]) expect(limitsOk(bad)).toBe(false)
    expect(limitsOk(limits)).toBe(true)
    for (const bad of [null, [], { company: '15', us: 33, updated: T }, { company: 0, us: null, updated: T }, { company: 15, us: 130, updated: T }, { company: 15, us: 33, updated: 'x' }]) expect(limitsOk(bad)).toBe(false)
  })
})
