// The Portfolio page's country box, with made-up limits: real shares beside them, calm words, nothing guessed.
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { NO_LIMITS, spreadOf, type Limits, type Lookup, type Position } from '../limits'

vi.mock('../../lib/store', () => ({ useStore: () => null, setCountry: () => {} }))
vi.mock('./useSpread', () => ({ useSpread: () => ({}) }))
const { CountryLimitsView, splitLines } = await import('./CountryLimits')

const limits: Limits = { company: null, us: 45, usAim: 35, other: 12, funds: 20, etfs: 80, updated: '2026-12-26T00:00:00Z' }
const etf = (ticker: string, valueAud: number): Position => ({ ticker, name: `${ticker} name`, type: 'ETF', currency: 'AUD', valueAud })
const split = (countries: [string, number][], rest = 0): Lookup => ({ split: { countries: countries.map(([code, pct]) => ({ code, pct })), rest, date: '2026-12-24', source: 'Fund company', url: 'https://example.com/f' } })
const box = (ps: Position[], looks: Record<string, Lookup> = {}, l = limits, waiting = false) => renderToStaticMarkup(<CountryLimitsView spread={spreadOf(ps, l, looks)} limits={l} waiting={waiting} onEdit={() => {}} />)

describe('the country box', () => {
  it('no holdings: calm words, his limits if he set any, no number made up', () => {
    const html = box([])
    expect(html).toContain('Nothing to measure yet')
    expect(html).toContain('at most 45% in the United States (aim 35%) and at most 12% in any other country')
    expect(html).not.toContain('NO DATA')
    expect(box([], {}, NO_LIMITS)).toContain('You haven’t set any limits yet')
  })
  it('a line per country with its limit, one over, the source with its date', () => {
    const html = box([etf('IVV.AX', 40), etf('JPN.AX', 20), { ...etf('M', 40), type: 'MUTUALFUND' }], { 'IVV.AX': split([['US', 100]]), 'JPN.AX': split([['JP', 100]]) })
    expect(html).toMatch(/United States<\/span><span class="num text-ink">40\.0%<\/span>.*?limit <span class="num">45%/)
    expect(html).toMatch(/Japan<\/span><span class="num text-ink">20\.0%<\/span>.*?over your limit of <span class="num">12%/)
    expect(html).toContain('Japan is over the most you set')
    expect(html).toMatch(/Mutual funds <span class="num text-ink">40\.0%<\/span><span[^>]*> · aim <span class="num">20%/)
    expect(html).toMatch(/JPN <a[^>]*href="https:\/\/example\.com\/f"[^>]*>Fund company<\/a> 24 Dec 2026/)
  })
  it('an unknown fund is named with a country to pick, and a limit it could still push over says so', () => {
    const html = box([etf('IVV.AX', 40), etf('X.AX', 60)], { 'IVV.AX': split([['US', 100]]), 'X.AX': { why: 'no figures' } })
    expect(html).toMatch(/X<\/strong> X\.AX name, .*its country isn’t known.*no figures/)
    expect(html).toContain('Country X.AX invests in')
    expect(html).toContain('before counting X<')
    expect(box([etf('X.AX', 60)])).toContain('Checking which countries X invests in')
  })
  it('a missing price stops the percentages; prices on their way just wait', () => {
    const gone = [{ ...etf('IVV.AX', 1), valueAud: null }]
    expect(box(gone)).toContain('[NO DATA: no price or exchange rate for IVV.AX')
    expect(box(gone, {}, limits, true)).toContain('Waiting for the prices')
  })
  it('tiny countries share one line, but one over its limit never hides', () => {
    const l = (code: string, pct: number, over = false) => ({ code, name: code, pct, etfs: pct, shares: 0, limit: null, aim: null, over })
    expect(splitLines([l('A', 50), l('B', 0.9), l('C', 0.5), l('D', 0.4), l('E', 0.3, true)])).toMatchObject({ shown: [{ code: 'A' }, { code: 'E' }], small: [{ code: 'B' }, { code: 'C' }, { code: 'D' }] })
  })
})
