// The stock ticker on the home "Portfolio today" card, as first render (no browser, no clicks, no network):
// the hand-off that opens a tapped stock on the Portfolio page, the order of the card (ticker, then the
// value line, then the chart), and the short key that the chart now has because the ticker carries the prices.
// Fixed fixtures, a fixed clock. The quote hook, the stores, the chart canvas and the data hooks are stood in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { PortfolioPanel } from './PortfolioPanel'
import { Performance } from './Performance'
import { clearStockNext, peekStockNext, stockNext } from './data'
import { lineMarket } from './session'
import type { Line } from './Chart'
import type { Quote } from '../lib/market'
import type { Market } from '../lib/alerts'

interface Bench {
  lines: Line[]
  missing: string[]
  mineNote: string | null
  intraday: boolean
  errors: string[]
  loading: boolean
  board: { market: Market; asOf: string | null }[]
}
interface TapeProps {
  onOpen: (s: string) => void
  covered?: boolean
  slim?: boolean
  className?: string
}

const h = vi.hoisted(() => ({
  quotes: new Map<string, { quote: Quote | null; error: string | null }>(),
  lots: [] as { ticker: string }[],
  holdings: null as unknown,
  bench: null as unknown as Bench,
  benchArgs: null as null | { range: string; symbols: string[]; withMine: boolean },
  tape: null as null | TapeProps,
}))

vi.mock('../lib/live', () => ({ useQuote: (symbol: string) => h.quotes.get(symbol) ?? { quote: null, error: null } }))
vi.mock('../lib/store', () => ({ useStore: <T,>(select: (s: { lots: { ticker: string }[] }) => T) => select({ lots: h.lots }) }))
vi.mock('../ui/motion', async (orig) => ({
  ...(await orig<typeof import('../ui/motion')>()),
  usePageVisible: () => true,
  useReduceMotionLive: () => false,
}))
vi.mock('../news/data', () => ({ useNews: () => ({ stories: [] }), usePickedTicker: () => null, pickTicker: () => {} }))
// the home card's "Coming up" line has its own tests (lib/calendar.test.ts)
vi.mock('./Calendar', () => ({ NextDate: () => null }))
// the chart needs a canvas: a marker stands where it would be drawn
vi.mock('./Chart', async () => {
  const { createElement } = await import('react')
  return { Chart: () => createElement('div', { 'data-chart': '' }) }
})
// the real ticker, but with a way to see what the card gave it
vi.mock('./TickerTape', async (orig) => {
  const real = await orig<typeof import('./TickerTape')>()
  const { createElement } = await import('react')
  return {
    ...real,
    TickerTape: (props: TapeProps) => {
      h.tape = props
      return createElement(real.TickerTape, props)
    },
  }
})
// holdings and chart history come from the fixtures; the hand-off (stockNext and friends) stays real
vi.mock('./data', async (orig) => ({
  ...(await orig<typeof import('./data')>()),
  useHoldings: () => h.holdings,
  useBenchmark: (range: string, symbols: string[], withMine: boolean) => {
    h.benchArgs = { range, symbols, withMine }
    return h.bench
  },
  useChartSymbols: () => {
    const symbols = [...new Set(h.lots.map((l) => l.ticker.toUpperCase()))].slice(0, 8)
    return { symbols, noHoldings: symbols.length === 0 }
  },
}))

// 16 Dec 2026 is a Wednesday; 15:00 UTC is 10:00 in New York (US open) and 23:00 in Perth.
const NOW = '2026-12-16T15:00:00Z'
const T0 = Date.parse('2026-12-16T05:00:00Z') / 1000
const T1 = Date.parse('2026-12-16T06:15:00Z') / 1000 // 14:15 in Perth, so "2:15pm"

const UP = '▲'
const DOWN = '▼'
const MINUS = '−'

/** A line whose newest point has the given % change and real price. */
const line = (id: string, label: string, value: number, price: number, ccy?: string, width: 1 | 2 | 3 = 1): Line => ({
  id, label, color: '#5B8CFF', width, ccy,
  data: [{ time: T0, value: 0.1, price: price * 0.99 }, { time: T1, value, price }],
})
const NDX = () => line('^NDX', 'NDX', 0.8, 21000.5)
const SPX = () => line('^GSPC', 'SPX', -0.3, 5800)
const XJO_NO_PRICES: Line = { id: '^AXJO', label: 'XJO', color: '#2BB673', width: 1, data: [] }
const MINE = () => line('mine', 'Mine', 1.25, 12345.67, 'AUD', 3)
const NVDA = () => line('NVDA', 'NVDA', -1.2, 99.5, 'USD')
const CBA = () => line('CBA.AX', 'CBA', 0.4, 150.25, 'AUD')

/** The board rows the real hook would give: each market's newest price time, from the lines that trade there. */
const boardOf = (lines: Line[]): Bench['board'] => {
  const newest = new Map<Market, number>()
  for (const l of lines) {
    const m = lineMarket(l.id)
    if (!m || !l.data.length) continue
    newest.set(m, Math.max(newest.get(m) ?? 0, l.data[l.data.length - 1].time))
  }
  return [...newest].map(([market, t]) => ({ market, asOf: new Date(t * 1000).toISOString() }))
}
const bench = (lines: Line[], more: Partial<Bench> = {}): Bench => ({ lines, missing: [], mineNote: null, intraday: true, errors: [], loading: false, board: boardOf(lines), ...more })
/** The "Now … · US updated …" line (data-board) as the reader sees it. */
const boardLine = (html: string) => text(html.match(/<p\b[^>]*data-board[\s\S]*?<\/p>/)?.[0] ?? '')
/** The key button whose label starts with the given text. */
const buttonFor = (html: string, label: string) => (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find((b) => text(b).startsWith(`${label} `)) ?? ''

const emptyHoldings = () => ({
  lots: [] as { ticker: string }[],
  rows: [] as { valueAud: number | null }[],
  totals: { valueAud: 0, dayAud: 0, dayPct: null as number | null, dayMissing: [] as string[] },
  fresh: { oldest: null as string | null, newest: null as string | null, stale: false, source: null as string | null },
})

/** Two lots with prices: A$12,345.67 in all (money is in cents), up A$123.45 today, +1.01%. */
const priced = (...tickers: string[]) => {
  h.lots = tickers.map((ticker) => ({ ticker }))
  h.holdings = {
    ...emptyHoldings(),
    lots: h.lots,
    rows: [{ valueAud: 800_000 }, { valueAud: 434_567 }],
    totals: { valueAud: 1_234_567, dayAud: 12_345, dayPct: 1.01, dayMissing: [] },
    fresh: { oldest: '2026-12-16T14:55:00Z', newest: '2026-12-16T14:58:00Z', stale: false, source: 'Yahoo Finance' },
  }
}
/** Lots, but no price has arrived yet. */
const unpriced = (...tickers: string[]) => {
  h.lots = tickers.map((ticker) => ({ ticker }))
  h.holdings = { ...emptyHoldings(), lots: h.lots, rows: tickers.map(() => ({ valueAud: null })) }
}

beforeEach(() => {
  h.quotes.clear()
  h.lots = []
  h.holdings = emptyHoldings()
  h.bench = bench([NDX(), SPX()])
  h.benchArgs = null
  h.tape = null
  clearStockNext()
  vi.useFakeTimers()
  vi.setSystemTime(new Date(NOW))
})
afterEach(() => {
  vi.useRealTimers()
})

/** renderToStaticMarkup escapes quotes and ampersands; undo that so the tests read like the screen. */
const decode = (s: string) => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const text = (html: string) => decode(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).trim()
/** The first, visible copy of the ticker: the text of each item, in order. */
const tapeItems = (html: string) => {
  const first = html.match(/<ul\b[\s\S]*?<\/ul>/)?.[0] ?? ''
  return (first.match(/<li\b[\s\S]*?<\/li>/g) ?? []).map(text)
}
/** The key under the chart: each button's visible text and its hover title. */
const keys = (html: string) =>
  (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).map((b) => ({
    // whether a space follows the arrow is a matter of spacing; what matters is that arrow and signed per cent sit together
    text: text(b).replace(/([▲▼■])\s+/g, '$1'),
    title: decode(b.match(/^<button\b[^>]*?\btitle="([^"]*)"/)?.[1] ?? ''),
  }))
const key = (html: string, label: string) => {
  const found = keys(html).find((k) => k.text === label || k.text.startsWith(`${label} `))
  if (!found) throw new Error(`no "${label}" in the key: ${keys(html).map((k) => k.text).join(' | ')}`)
  return found
}

const home = (covered = false, onOpen: () => void = () => {}) => renderToStaticMarkup(<PortfolioPanel onOpen={onOpen} covered={covered} />)
const perf = (compact: boolean) => renderToStaticMarkup(<Performance range="1D" compact={compact} height={compact ? '100%' : 380} />)

describe('the stock hand-off from the home card to the Portfolio page', () => {
  it('holds nothing until a stock is tapped', async () => {
    // a copy of the module that nothing has touched yet, so the answer does not depend on test order
    vi.resetModules()
    const fresh = await import('./data')
    expect(fresh.peekStockNext()).toBeNull()
  })

  it('peeking gives the symbol and does not clear it: two peeks agree', () => {
    stockNext('NVDA')
    expect(peekStockNext()).toBe('NVDA')
    expect(peekStockNext()).toBe('NVDA')
  })

  it('clearing empties it, and clearing again is harmless', () => {
    stockNext('AAPL')
    clearStockNext()
    expect(peekStockNext()).toBeNull()
    clearStockNext()
    expect(peekStockNext()).toBeNull()
  })

  it('the newest tap wins, and after clearing the older one does not come back', () => {
    stockNext('AAPL')
    stockNext('CBA.AX')
    expect(peekStockNext()).toBe('CBA.AX')
    clearStockNext()
    expect(peekStockNext()).toBeNull()
  })
})

describe('PortfolioPanel: the card', () => {
  it('shows the stock ticker, with the benchmarks and every holding, then AUD/USD', () => {
    priced('NVDA', 'CBA.AX')
    const html = home()
    const items = tapeItems(html)
    const labels = ['Nasdaq 100', 'S&P 500', 'ASX 200', 'CBA', 'NVDA', 'AUD/USD']
    expect(items).toHaveLength(labels.length)
    labels.forEach((label, i) => expect(items[i].startsWith(label)).toBe(true))
    expect(html.match(/aria-label="Stock ticker/g)).toHaveLength(1)
  })

  it('uses the slim ticker (data-slim) and passes the covered flag on', () => {
    priced('NVDA', 'CBA.AX')
    const html = home()
    const tag = html.match(/<section\b[^>]*aria-label="Stock ticker[^>]*>/)?.[0] ?? ''
    expect(tag).toContain('data-slim="true"')
    expect(h.tape?.slim).toBe(true)
    expect(h.tape?.covered).toBe(false)
    home(true)
    expect(h.tape?.covered).toBe(true)
  })

  it('puts the ticker above the value line, and the value line above the chart', () => {
    priced('NVDA', 'CBA.AX')
    const html = home()
    const ticker = html.indexOf('aria-label="Stock ticker')
    const value = html.indexOf('A$12,345.67')
    const chart = html.indexOf('data-chart')
    expect(ticker).toBeGreaterThanOrEqual(0)
    expect(value).toBeGreaterThan(ticker)
    expect(chart).toBeGreaterThan(value)
    // the disclaimer closes the card
    expect(html.indexOf('Research only. Not financial advice.')).toBeGreaterThan(chart)
  })

  it('the value line shows the total, today\'s change in dollars and per cent, and where the price came from', () => {
    priced('NVDA', 'CBA.AX')
    const t = text(home())
    expect(t).toContain('A$12,345.67')
    expect(t).toContain('+A$123.45')
    expect(t).toContain(`${UP} +1.01%`)
    expect(t).toContain('today')
    // 14:55 UTC is 10:55pm in Perth, the same day as "now"
    expect(t).toContain('Yahoo Finance · 10:55pm AWST')
  })

  it('with no holdings the ticker is still there, above "Add holdings", with the benchmarks and AUD/USD only', () => {
    const html = home()
    const items = tapeItems(html)
    expect(items).toHaveLength(4)
    ;['Nasdaq 100', 'S&P 500', 'ASX 200', 'AUD/USD'].forEach((label, i) => expect(items[i].startsWith(label)).toBe(true))
    const ticker = html.indexOf('aria-label="Stock ticker')
    const add = html.indexOf('Add holdings in Settings to see your value.')
    const chart = html.indexOf('data-chart')
    expect(ticker).toBeGreaterThanOrEqual(0)
    expect(add).toBeGreaterThan(ticker)
    expect(chart).toBeGreaterThan(add)
  })

  it('holdings with no prices yet: the ticker lists them, and the value line says it is waiting', () => {
    unpriced('NVDA')
    const html = home()
    expect(tapeItems(html).map((t) => t.split(' ')[0])).toContain('NVDA')
    const t = text(html)
    expect(t).toContain('Waiting for prices…')
    expect(t).not.toContain('Add holdings')
    expect(html.indexOf('aria-label="Stock ticker')).toBeLessThan(html.indexOf('Waiting for prices'))
  })

  it('the chart below is the short home version: one day, and a key without the long headings', () => {
    priced('NVDA', 'CBA.AX')
    h.bench = bench([NDX(), SPX(), MINE(), NVDA(), CBA()])
    const t = text(home())
    expect(h.benchArgs?.range).toBe('1D')
    expect(h.benchArgs?.symbols).toEqual(['NVDA', 'CBA.AX'])
    expect(h.benchArgs?.withMine).toBe(true)
    expect(t).toContain('Benchmarks')
    expect(t).not.toContain('Benchmarks (market indexes)')
    expect(t).toContain('Now 11:00pm US updated')
  })

  it('a tap on a ticker item remembers that stock, then opens the Portfolio page', () => {
    priced('NVDA', 'CBA.AX')
    let remembered: string | null = null
    const onOpen = vi.fn(() => { remembered = peekStockNext() })
    home(false, onOpen)
    expect(h.tape).not.toBeNull()
    expect(onOpen).not.toHaveBeenCalled()
    h.tape!.onOpen('NVDA')
    expect(onOpen).toHaveBeenCalledTimes(1)
    // the symbol was already waiting when the page opened, so the page can pick it up on mount
    expect(remembered).toBe('NVDA')
    expect(peekStockNext()).toBe('NVDA')
  })
})

describe('Performance with compact (the home card)', () => {
  it('with benchmarks only, the key says "Benchmarks" and there is no "Yours"', () => {
    const t = text(perf(true))
    expect(t).toContain('Benchmarks')
    expect(t).not.toContain('Yours')
    expect(t).not.toContain('Benchmarks (market indexes)')
    expect(t).not.toContain('Your holdings')
  })

  it('with holdings, the key has "Benchmarks" and then "Yours" (not the long headings)', () => {
    h.bench = bench([NDX(), SPX(), MINE(), NVDA(), CBA()])
    const t = text(perf(true))
    expect(t).toContain('Benchmarks')
    expect(t).toContain('Yours')
    expect(t.indexOf('Yours')).toBeGreaterThan(t.indexOf('Benchmarks'))
    expect(t).not.toContain('Benchmarks (market indexes)')
    expect(t).not.toContain('Your holdings · Mine = all of them combined')
  })

  it('each line is its label, an arrow and a signed per cent: ▲ + for up, ▼ and a true minus for down', () => {
    h.bench = bench([NDX(), SPX(), MINE(), NVDA(), CBA()])
    const html = perf(true)
    expect(key(html, 'NDX').text).toBe(`NDX ${UP}+0.80%`)
    expect(key(html, 'SPX').text).toBe(`SPX ${DOWN}${MINUS}0.30%`)
    expect(key(html, 'Mine').text).toBe(`Mine ${UP}+1.25%`)
    expect(key(html, 'NVDA').text).toBe(`NVDA ${DOWN}${MINUS}1.20%`)
    expect(key(html, 'CBA').text).toBe(`CBA ${UP}+0.40%`)
    expect(html).not.toContain('>-1.20')
  })

  it('"Mine" comes first among the holdings, ahead of the others', () => {
    h.bench = bench([NDX(), SPX(), NVDA(), CBA(), MINE()])
    const labels = keys(perf(true)).map((k) => k.text.split(' ')[0])
    expect(labels).toEqual(['NDX', 'SPX', 'Mine', 'NVDA', 'CBA'])
  })

  it('the price is in the button title (with the time), not in the words on screen', () => {
    h.bench = bench([NDX(), SPX(), MINE(), NVDA(), CBA()])
    const html = perf(true)
    const k = keys(html)
    expect(key(html, 'NDX').title).toBe('Hide line · 21,000.50, 2:15pm')
    expect(key(html, 'SPX').title).toBe('Hide line · 5,800.00, 2:15pm')
    expect(key(html, 'NVDA').title).toBe('Hide line · US$99.50, 2:15pm')
    expect(key(html, 'CBA').title).toBe('Hide line · A$150.25, 2:15pm')
    expect(key(html, 'Mine').title).toBe('Hide line · A$12,345.67, 2:15pm · all your holdings combined')
    // none of those prices, and no time, shows on screen
    const screen = text(html)
    for (const p of ['21,000.50', '5,800.00', '99.50', '150.25', '12,345.67']) expect(screen).not.toContain(p)
    // the time is on the board line above, not on the key
    for (const one of k) expect(one.text).not.toMatch(/\d{2,}[.,]\d|\d:\d\d[ap]m/)
  })

  it('a line with no reading says [NO DATA: reason] and shows no arrow, no per cent and no 0', () => {
    const noPrice: Line = { id: 'ZZZ', label: 'ZZZ', color: '#9AE66E', width: 1, data: [{ time: T1, value: 0.5 }] }
    h.bench = bench([NDX(), XJO_NO_PRICES, MINE(), noPrice])
    const html = perf(true)
    const empty = key(html, 'XJO')
    expect(empty.text).toBe('XJO [NO DATA: no prices]')
    expect(empty.text).not.toMatch(/[▲▼■%]/)
    expect(empty.text).not.toMatch(/\d/)
    expect(empty.title).toBe('Hide line')
    // a point that has a % but no recorded price is not filled in either
    expect(key(html, 'ZZZ').text).toBe('ZZZ [NO DATA: no price recorded]')
    // the lines that do have prices are unaffected
    expect(key(html, 'NDX').text).toBe(`NDX ${UP}+0.80%`)
  })

  it('the line above the key is short: "Now" in Perth time, then each market\'s own updated time and delay', () => {
    const html = perf(true)
    // the newest US price is 2:15pm Perth, 8 h 45 min before the 11:00pm clock: late for a 1-day chart (normal is 10 min)
    expect(boardLine(html)).toBe('Now 11:00pm US updated 2:15pm (8 h 45 min ago)')
    expect(text(html)).not.toContain('Latest price of each line')
  })

  it('a late market is in the warning colour; an on-time one is not', () => {
    const late = perf(true)
    expect(late).toMatch(/<span class="text-warn">US updated 2:15pm \(8 h 45 min ago\)<\/span>/)
    h.bench = bench([NDX(), SPX()], { board: [{ market: 'US', asOf: '2026-12-16T14:55:00Z' }] })
    const onTime = perf(true)
    expect(boardLine(onTime)).toBe('Now 11:00pm US updated 10:55pm (5 min ago)')
    expect(onTime).not.toMatch(/text-warn">US updated/)
  })

  it('compact key values sit in a fixed 8-character slot, so hovering cannot change the key width', () => {
    h.bench = bench([NDX(), SPX(), MINE(), NVDA(), CBA()])
    const html = perf(true)
    for (const label of ['NDX', 'SPX', 'Mine', 'NVDA', 'CBA']) {
      expect(buttonFor(html, label)).toMatch(/class="num w-\[8ch\] whitespace-nowrap /)
    }
  })

  it('the Portfolio page board line is in Perth time with "AWST"; the home one is not', () => {
    expect(boardLine(perf(true))).not.toContain('AWST')
    expect(boardLine(perf(false))).toMatch(/^Now 11:00pm AWST US updated 2:15pm \(8 h 45 min ago\)$/)
  })
})

describe('Performance without compact (the Portfolio page)', () => {
  it('still shows each price in words, with the arrow, the per cent and the time of the price', () => {
    h.bench = bench([NDX(), SPX(), MINE(), NVDA(), CBA()])
    const html = perf(false)
    expect(key(html, 'NDX').text).toBe(`NDX 21,000.50 ${UP}+0.80% 2:15pm`)
    expect(key(html, 'SPX').text).toBe(`SPX 5,800.00 ${DOWN}${MINUS}0.30% 2:15pm`)
    expect(key(html, 'Mine').text).toBe(`Mine A$12,345.67 ${UP}+1.25% 2:15pm`)
    expect(key(html, 'NVDA').text).toBe(`NVDA US$99.50 ${DOWN}${MINUS}1.20% 2:15pm`)
    // each market is judged by its own hours: it is Wednesday 10:00 in New York, but after the close in Sydney
    expect(key(html, 'CBA').text).toBe(`CBA A$150.25 ${UP}+0.40% 2:15pm · closed`)
    // the hover title is only about hiding the line here
    expect(key(html, 'NDX').title).toBe('Hide line')
  })

  it('still has the long headings and the long explanation', () => {
    h.bench = bench([NDX(), SPX(), MINE(), NVDA(), CBA()])
    const t = text(perf(false))
    expect(t).toContain('Benchmarks (market indexes)')
    expect(t).toContain('Your holdings · Mine = all of them combined')
    expect(t).toContain('Latest price of each line, at its own time (Perth).')
    expect(t).not.toMatch(/\bYours\b/)
  })

  it('each row has a fixed 18px height and does not wrap, so the rows line up', () => {
    h.bench = bench([NDX(), SPX(), MINE(), NVDA(), CBA()])
    const html = perf(false)
    for (const label of ['NDX', 'SPX', 'Mine', 'NVDA', 'CBA']) {
      const b = buttonFor(html, label)
      expect(b).toContain('h-[18px]')
      expect(b).toContain('whitespace-nowrap')
    }
  })

  it('a late market is in the warning colour on the Portfolio page too', () => {
    expect(perf(false)).toMatch(/<span class="text-warn">US updated 2:15pm \(8 h 45 min ago\)<\/span>/)
  })

  it('a line with no reading says [NO DATA: reason] here too, with no price and no 0', () => {
    h.bench = bench([NDX(), XJO_NO_PRICES])
    const empty = key(perf(false), 'XJO')
    expect(empty.text).toBe('XJO [NO DATA: no prices]')
    expect(empty.text).not.toMatch(/[▲▼■%]/)
    expect(empty.text).not.toMatch(/\d/)
  })
})
