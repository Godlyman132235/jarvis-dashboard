// The whole stock page from saved data: both cases with driving forces, two sourced investor facts, and the view last.
// The holders in the fixture are made up; the quotes are the real ones in jobs/investor-letters.json.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { featuresOf } from '../../editionCore'
import saved from '../../../../tests/fixtures/investors.json'
import type { InvestorFile } from '../investors'

const h = vi.hoisted(() => ({ view: true, limits: { company: 15 as number | null, us: 33 as number | null, updated: '2026-12-26T00:00:00Z' }, file: null as unknown, api: {} as Record<string, unknown>, ready: true, noQuote: undefined as string | null | undefined }))
const NOW = new Date().toISOString()
const quote = (symbol: string, type = 'EQUITY') => ({ symbol, name: symbol === 'MSFT' ? 'Microsoft Corporation' : symbol, exchange: 'NasdaqGS', currency: 'USD', price: 500, prevClose: 495, change: 5, changePct: 1, dayHigh: 505, dayLow: 490, volume: 1e6, high52: 510, low52: 350, tz: 'America/New_York', type, asOf: NOW, fetched: NOW, source: 'Yahoo Finance', delayed: false, suspect: false })
const lot = (ticker: string, units: number) => ({ id: ticker, ticker, exchange: 'US', date: '2026-01-05', units, price: 400, fees: 0, currency: 'USD', source: 'manual' })
vi.mock('../../edition', () => ({ APP_NAME: 'Jarvis', IS_JARVIS: true, EDITION: 'jarvis', get FEATURES() { return { ...featuresOf(h.view ? 'jarvis' : 'dashboard') } } }))
vi.mock('../../lib/store', () => ({ useStore: <T,>(f: (s: unknown) => T) => f({ lots: [lot('MSFT', 1), lot('SPY', 3)], watch: [{ id: 'w', ticker: 'MSFT', name: 'Microsoft', industry: 'ai-tech', listed: true, tier: 'major', note: null, source: 's' }], limits: h.limits, requests: [], widgets: { v: 1, widgets: [], history: [] } }), getState: () => ({}), setState: () => {}, addRequest: () => null, setLimits: () => {}, setCountry: () => {}, CACHES: [] }))
const answer = (url: string | null) => {
  if (!url) return { data: null, error: null, loading: false }
  const d = Object.entries(h.api).find(([k]) => url.startsWith(k))?.[1]
  return d ? { data: d, error: null, loading: false } : { data: null, error: h.ready ? 'not in this test' : null, loading: !h.ready }
}
vi.mock('../../lib/live', async (orig) => ({ ...(await orig<typeof import('../../lib/live')>()), useApi: answer, useApiTick: () => 0, apiData: (u: string) => answer(u).data, peekApi: (u: string) => answer(u), fetchApi: async () => {}, useQuote: (s: string) => (h.noQuote === undefined ? { quote: quote(s), error: null } : { quote: null, error: h.noQuote }), useQuotes: () => ({ MSFT: { quote: quote('MSFT') }, SPY: { quote: quote('SPY', 'ETF') } }) }))
vi.mock('../useResearch', () => ({ useResearch: () => ({ file: { built: NOW, avDate: null, avCalls: 0, note: null, names: { MSFT: { overview: { fetched: NOW, source: 'AV', name: 'Microsoft Corporation', sector: 'Technology', industry: 'Software', currency: 'USD', revenueGrowthYoY: 0.16, earningsGrowthYoY: 0.2, profitMargin: 0.36, beta: 1, targetPrice: 600, latestQuarter: '2026-09-30' } } } }, error: null, loading: false }) }))
vi.mock('./useInvestors', () => ({ useInvestors: () => ({ file: h.file, error: null, loading: false }) }))
vi.mock('../../news/data', () => ({ useNews: () => ({ stories: [], outlets: new Map(), meta: null, error: null }), useNewsMeta: () => null }))
vi.mock('../useInsiders', () => ({ useInsiders: () => ({ company: { rows: [] }, politicians: { rows: [] }, loading: false }), useMyTickers: () => [] }))
vi.mock('../InsiderTrades', () => ({ GroupTabs: () => null, InsiderGaps: () => null, InsiderTable: () => null }))
vi.mock('../Chart', () => ({ Chart: () => null }))
vi.mock('../WhatIfs', () => ({ WhatIfs: () => null }))
vi.mock('../widgets/Widgets', () => ({ Widgets: () => null }))
const { default: StockPage } = await import('../StockPage')

const now = Date.now() / 1000
h.api = {
  '/api/fx?': { base: 'USD', to: 'AUD', rate: 1.5, date: NOW.slice(0, 10) },
  '/api/chart?s=%5ETNX': { points: [{ t: now - 180 * 86400, c: 4.6 }, { t: now, c: 4.1 }] },
}
const page = (symbol = 'MSFT') => {
  h.file ??= saved as InvestorFile
  return renderToStaticMarkup(<StockPage symbol={symbol} onBack={() => {}} onOpen={() => {}} />)
}
afterEach(() => {
  h.view = true
  h.ready = true
  h.noQuote = undefined
  h.file = null
  h.limits = { ...h.limits, company: 15 }
})

describe('the end of a stock page', () => {
  it('shows both cases, driving forces, investors, his limits, then the view, in that order', () => {
    const html = page()
    const order = ['Bull case', 'Bear case', 'What big investors think', 'Your limits, checked first', 'Leans positive', 'What would change its mind', 'General information, not personal advice.'].map((t) => html.indexOf(t))
    expect(order.every((i) => i > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(html).toContain('Revenue +16.0%')
    expect(html).toMatch(/US 10-year interest rate:<\/strong> −0\.50 points in 6 months.*?Yahoo Finance daily closes · /)
    expect(html).toMatch(/Leans positive<\/span><span[^>]*>, (high|medium|low) confidence/)
  })
  it('investor facts carry their source: both 13F dates and the report; the quote, who, where and when', () => {
    const html = page()
    expect(html).toMatch(/Held on 30 Sept? 2026 · filed 13 Nov 2026 · SEC 13F/)
    expect(html).toContain('href="https://www.sec.gov/Archives/edgar/data/1/')
    expect(html).toContain('remains an open question.”')
    expect(html).toMatch(/Fundsmith Equity Fund annual letter for 2025<\/a> · Jan 2026/)
  })
  it('checks his limits: 25% in Microsoft is over 15%; the ETF’s country isn’t known, so it is named, not counted', () => {
    const html = page()
    expect(html).toMatch(/This company: <span class="num">25\.0%<\/span> of what you hold, <strong[^>]*>over your limit of <span class="num">15%/)
    expect(html).toMatch(/United States, ETFs and shares together: <span class="num">25\.0%<\/span> of what you hold, within your limit/)
    expect(html).toContain('country not known: SPY')
    expect(html).toContain('already past your own limit')
  })
  it('before the quote arrives, or when it fails, it claims nothing about a ticker he doesn’t hold', () => {
    for (const t of ['NVDA', 'VTS.AX']) {
      h.noQuote = null
      const loading = page(t)
      expect(loading).toContain('Waiting for its quote before checking')
      h.noQuote = 'service 502'
      const failed = page(t)
      expect(failed).toContain(`[NO DATA: no quote for ${t} (service 502)`)
      for (const html of [loading, failed]) for (const bad of ['Pick its country', 'This company:', 'shares together', 'country isn’t known']) expect(html).not.toContain(bad)
    }
  })
  it('says so when there is no quote, no holder or no file', () => {
    h.file = { ...saved, names: { MSFT: { holders: [], why: 'no manager reported holding it', quotes: [] } } }
    expect(page()).toContain('No quote found from an investor about MSFT. Nothing is made up')
    expect(page()).toContain('[NO DATA: no manager reported holding it]')
    h.file = { ...saved, names: {} }
    expect(page()).toContain('has not reached this share yet')
  })
  it('waits for the figures instead of showing a lean that may flip', () => {
    h.ready = false
    const html = page()
    expect(html).toContain('Working it out')
    expect(html).not.toContain('Leans')
  })
  it('the friend’s switch takes all of it off the page and keeps both cases', () => {
    h.view = false
    const html = page()
    expect(html).toContain('Bear case')
    expect(html).toContain('Driving forces')
    for (const t of ['Leans', 'confidence', 'What big investors think', 'Your limits', 'change its mind']) expect(html).not.toContain(t)
  })
})
