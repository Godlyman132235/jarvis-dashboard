import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LotResult, Quote, Totals } from '../../lib/market'
import type { Company } from '../fundamentals'
import { figure, gaps, provenance, write, type Fig, type Inputs } from './figures'
import { buildLines } from './useFigures'
import { orLast, remember } from './lastGood'

const quote = (p: Partial<Quote> = {}): Quote => ({ symbol: 'NVDA', name: 'Test', exchange: null, currency: 'USD', price: 90, prevClose: 100, change: -10, changePct: -10, dayHigh: null, dayLow: null, volume: 5_000_000, high52: 120, low52: 60, tz: null, asOf: '2026-12-24T21:00:00Z', fetched: '2026-12-24T21:01:00Z', source: 'Yahoo Finance', delayed: false, suspect: false, ...p })
const q = (p?: Partial<Quote>): Inputs => ({ quote: { quote: quote(p), error: null } })
const DAY = 86400
const chart = (days: number, from: number, to: number) => ({ data: { quote: quote(), points: [{ t: 0, c: from }, { t: days * DAY, c: to }] }, error: null, stale: false })

describe('one figure', () => {
  it('reads the quote, with its source, time and stale mark', () => {
    expect(figure('day', 'NVDA', q())).toMatchObject({ value: -10, source: 'Yahoo Finance', asOf: '2026-12-24T21:00:00Z', stale: false })
    expect(figure('fromHigh', 'NVDA', q()).value).toBeCloseTo(-25) // 90 is 25% under 120
    expect(figure('price', 'NVDA', q({ stale: true })).stale).toBe(true)
  })
  it('works out a move, but never calls a shorter history "1 year"', () => {
    expect(figure('move1y', 'NVDA', { ...q(), chart: chart(364, 50, 90) }).value).toBeCloseTo(80)
    expect(figure('move1y', 'NVDA', { ...q(), chart: chart(200, 50, 90) })).toMatchObject({ value: null, why: 'less than 1 year of prices', failed: false })
  })
  it('says why a figure doesn’t exist, and tells that apart from one that didn’t arrive', () => {
    expect(figure('pe', 'BHP.AX', q())).toMatchObject({ value: null, why: 'not available free for ASX', failed: false })
    expect(figure('pe', 'NVDA', { ...q(), company: { data: null, error: 'service 502', stale: false } })).toMatchObject({ value: null, why: 'service 502', failed: true })
    expect(figure('price', 'NVDA', { quote: { quote: null, error: 'not found' } })).toMatchObject({ value: null, why: 'not found', failed: true })
  })
  it('debt to equity from the balance sheet, dated', () => {
    const row = (val: number) => ({ unit: 'USD', rows: [{ start: null, end: '2026-09-30', val, fy: 2026, fp: 'Q3', form: '10-Q', filed: '2026-11-01', accn: 'x' }] })
    const company = { data: { asOf: '2026-12-25T00:00:00Z', facts: { StockholdersEquity: row(200), LongTermDebtNoncurrent: row(50) } } as unknown as Company, error: null, stale: false }
    expect(figure('debtToEquity', 'NVDA', { ...q(), company })).toMatchObject({ value: 0.25, source: 'SEC EDGAR', detail: 'to 2026-09-30' })
  })
})

describe('his holdings', () => {
  const row = (ticker: string, valueAud: number | null, costAud: number, dayAud = 0) => ({ lot: { ticker }, valueAud, costAud, gainAud: valueAud === null ? null : valueAud - costAud, dayAud, missing: valueAud === null ? 'no price yet' : null }) as unknown as LotResult
  const held = (rows: LotResult[], t: Partial<Totals>) => ({ quote: { quote: null, error: null }, held: { rows, totals: { valueAud: 0, costAud: 0, gainAud: 0, pctAud: null, dayAud: 0, dayPct: null, dayMissing: [], excluded: [], ...t }, fresh: { oldest: '2026-12-24T21:00:00Z', stale: false, source: 'Yahoo Finance' } } }) as Inputs
  it('gain and part of the portfolio, over all lots of a share', () => {
    const i = held([row('NVDA', 200, 100), row('NVDA', 100, 100), row('CBA.AX', 700, 700)], { valueAud: 1000 })
    expect(figure('gain', 'NVDA', i).value).toBeCloseTo(50)
    expect(figure('weight', 'NVDA', i).value).toBeCloseTo(30)
    expect(figure('gain', 'AAPL', i)).toMatchObject({ value: null, why: 'you hold none' })
  })
  it('gives no share of a total that is missing a holding, and says what the total leaves out', () => {
    const i = held([row('NVDA', 200, 100), row('ZZZ', null, 100)], { valueAud: 200, pctAud: 100, excluded: [{ ticker: 'ZZZ', reason: 'no price yet' }] })
    expect(figure('weight', 'NVDA', i)).toMatchObject({ value: null, why: 'no price for ZZZ' })
    expect(figure('gain', 'PORTFOLIO', i)).toMatchObject({ value: 100, detail: 'leaves out ZZZ' })
  })
  it('an empty portfolio is NO DATA, never 0', () => expect(figure('value', 'PORTFOLIO', held([], {}))).toMatchObject({ value: null, why: 'no holdings yet' }))
})

describe('a failed figure', () => {
  afterEach(() => vi.useRealTimers())
  it('shows its last value marked stale; one that doesn’t exist does not', () => {
    vi.useFakeTimers()
    const good = figure('price', 'NVDA', q())
    remember({ k: good })
    const failed = figure('price', 'NVDA', { quote: { quote: null, error: 'price service 502' } })
    expect(orLast('k', failed)).toMatchObject({ value: 90, asOf: good.asOf, stale: true })
    expect(orLast('k', figure('pe', 'BHP.AX', q()))).toMatchObject({ value: null, stale: false })
    // a total that suddenly leaves out a holding: the last whole one, for a few days only
    const part: Fig = { ...good, value: 5, partial: true, detail: 'leaves out ZZZ' }
    expect(orLast('k', part, Date.parse('2026-12-26T00:00:00Z'))).toMatchObject({ value: 90, stale: true })
    expect(orLast('k', part, Date.parse('2027-01-26T00:00:00Z'))).toMatchObject({ value: 5, stale: false })
    expect(orLast('never-seen', failed)).toMatchObject({ value: null, why: 'price service 502' })
  })
})

describe('writing', () => {
  const f = (value: number, p: Partial<Fig> = {}): Fig => ({ value, asOf: '2026-12-24T21:00:00Z', source: 'Yahoo Finance', stale: false, why: null, failed: false, ...p })
  it('each kind of number its own way', () => {
    expect([write('day', f(-1.234)), write('price', f(12.5, { ccy: 'AUD' })), write('marketCap', f(3.1e12)), write('pe', f(31.44)), write('weight', f(12.34)), write('value', f(123456))])
      .toEqual(['−1.23%', 'A$12.50', 'US$3.10T', '31.4×', '12.3%', 'A$1,234.56'])
  })
  it('names each source once with the oldest time, and puts the same gap on one line', () => {
    const p = provenance([f(1), f(2, { asOf: '2026-12-23T21:00:00Z', source: 'Yahoo Finance ÷ SEC EDGAR', stale: true })])
    expect(p).toMatchObject({ oldest: '2026-12-23T21:00:00Z', stale: true })
    expect(p.text).toMatch(/^Yahoo Finance \+ SEC EDGAR · oldest /)
    const no = figure('pe', 'BHP.AX', q())
    expect(gaps([{ symbol: 'BHP.AX', metric: 'pe', fig: no }, { symbol: 'CBA.AX', metric: 'pe', fig: no }, { symbol: 'NVDA', metric: 'pe', fig: f(3) }])).toEqual(['P/E for BHP.AX, CBA.AX: not available free for ASX'])
  })
})

describe('lines', () => {
  const saved = (points: [number, number][], asOf = '2026-12-24T21:00:00Z') => ({ saved: { asOf, source: 'Yahoo Finance', ccy: 'USD', prevClose: null, points }, stale: false, why: '' })
  it('start at 0%, say which one starts late, which is stale and which is missing', () => {
    const d = buildLines(['AAA', 'NEW', 'OLD', 'ZZZ'], '1Y', 'percent', (s) =>
      s === 'AAA' ? saved([[0, 100], [100, 110]]) : s === 'NEW' ? saved([[50, 10], [100, 20]]) : s === 'OLD' ? { ...saved([[0, 1], [90, 1]], '2026-12-01T00:00:00Z'), stale: true } : { saved: null, stale: false, why: 'not found' })
    expect(d.lines.map((l) => [l.id, l.data[0].value, Math.round(l.data.at(-1)!.value)])).toEqual([['AAA', 0, 10], ['NEW', 0, 100], ['OLD', 0, 0]])
    expect(d.late).toEqual([{ symbol: 'NEW', from: 50 }])
    expect(d.stale).toEqual([{ symbol: 'OLD', asOf: '2026-12-01T00:00:00Z' }])
    expect(d.missing).toEqual([{ symbol: 'ZZZ', why: 'not found' }])
    expect(d.oldest).toBe('2026-12-01T00:00:00Z')
  })
  it('price mode draws the price itself', () => expect(buildLines(['AAA'], '1M', 'price', () => saved([[0, 100], [1, 110]])).lines[0].data.map((p) => p.value)).toEqual([100, 110]))
})
