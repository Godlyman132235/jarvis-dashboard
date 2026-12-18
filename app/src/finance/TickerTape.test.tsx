// The stock ticker as first render (no browser, no clicks): what each item says, which status word it
// carries, and how the repeated copies are hidden from the keyboard and screen readers. Fixed fixtures,
// a fixed clock, no network, no browser storage.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { TickerTape } from './TickerTape'
import type { Quote } from '../lib/market'

// The quote hook, the holdings store and the two motion hooks read browser-only state, so a server render
// of them is stood in with fixtures. Everything else (formatting, market hours, the pills) is real.
const h = vi.hoisted(() => ({
  states: new Map<string, { quote: Quote | null; error: string | null }>(),
  lots: [] as { ticker: string }[],
  reduce: false,
  ambient: true,
}))
vi.mock('../lib/live', () => ({ useQuote: (symbol: string) => h.states.get(symbol) ?? { quote: null, error: null } }))
vi.mock('../lib/store', () => ({ useStore: <T,>(select: (s: { lots: { ticker: string }[] }) => T) => select({ lots: h.lots }) }))
vi.mock('../ui/motion', async (orig) => ({
  ...(await orig<typeof import('../ui/motion')>()),
  usePageVisible: () => h.ambient,
  useReduceMotionLive: () => h.reduce,
}))

// Dec 2026: Sydney is on UTC+11, New York on UTC-5, Perth on UTC+8. 16 Dec is a Wednesday, 20 Dec a Sunday.
const US_OPEN = '2026-12-16T15:00:00Z' // Wed 10:00 New York (open); Thu 02:00 Sydney (shut)
const ASX_OPEN = '2026-12-16T00:00:00Z' // Wed 11:00 Sydney (open); Tue 19:00 New York (shut)
const BOTH_SHUT = '2026-12-16T08:00:00Z' // Wed 19:00 Sydney (after the close); Wed 03:00 New York (before the open)
const SUNDAY = '2026-12-20T00:00:00Z' // Sun 11:00 Sydney; Sat 19:00 New York

const UP = '▲'
const DOWN = '▼'
const MINUS = '−'

const quote = (symbol: string, p: Partial<Quote> = {}): Quote => ({
  symbol, name: `${symbol} Test Co`, exchange: null, currency: 'USD', price: 100, prevClose: 98, change: 2, changePct: 2.04,
  dayHigh: null, dayLow: null, volume: null, high52: null, low52: null, tz: null,
  asOf: '2026-12-16T14:55:00Z', fetched: '2026-12-16T14:56:00Z', source: 'Yahoo Finance', delayed: false, suspect: false, ...p,
})
const give = (symbol: string, p: Partial<Quote> = {}) => void h.states.set(symbol, { quote: quote(symbol, p), error: null })

const at = (iso: string) => vi.setSystemTime(new Date(iso))
const render = (...tickers: string[]) => {
  h.lots = tickers.map((ticker) => ({ ticker }))
  return renderToStaticMarkup(<TickerTape onOpen={() => {}} />)
}

/** renderToStaticMarkup escapes quotes and ampersands; undo that so the tests read like the screen. */
const decode = (s: string) => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const text = (html: string) => decode(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).trim()
/** Each repeated list (<ul>) of the track, whole. */
const lists = (html: string) => html.match(/<ul\b[\s\S]*?<\/ul>/g) ?? []
/** The first, visible copy of the list: the text of each item, in order. */
const firstCopy = (html: string) => (lists(html)[0]?.match(/<li\b[\s\S]*?<\/li>/g) ?? []).map(text)
/** The text of one item in the first copy, found by its label. */
const item = (html: string, label: string) => {
  const found = firstCopy(html).find((t) => t === label || t.startsWith(`${label} `))
  if (!found) throw new Error(`no "${label}" item in: ${firstCopy(html).join(' | ')}`)
  return found
}

beforeEach(() => {
  h.states.clear()
  h.lots = []
  h.reduce = false
  h.ambient = true
  vi.useFakeTimers()
  at(US_OPEN)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('TickerTape: what is on the tape', () => {
  it('shows the benchmarks first, then holdings A to Z, then AUD/USD, in one labelled section', () => {
    const html = render('NVDA', 'CBA.AX', 'AAPL')
    const labels = ['Nasdaq 100', 'S&P 500', 'ASX 200', 'AAPL', 'CBA', 'NVDA', 'AUD/USD']
    const items = firstCopy(html)
    expect(items).toHaveLength(labels.length)
    labels.forEach((label, i) => expect(items[i].startsWith(label)).toBe(true))
    expect(decode(html)).toContain('aria-label="Stock ticker: today\'s change"')
  })

  it('with nothing held it is the 3 benchmarks and AUD/USD only', () => {
    const items = firstCopy(render())
    expect(items).toHaveLength(4)
    ;['Nasdaq 100', 'S&P 500', 'ASX 200', 'AUD/USD'].forEach((label, i) => expect(items[i].startsWith(label)).toBe(true))
  })

  it('several lots of one ticker show one item', () => {
    give('NVDA')
    expect(firstCopy(render('NVDA', 'nvda', ' NVDA '))).toHaveLength(3 + 1 + 1)
  })
})

describe('TickerTape: price, move and arrow', () => {
  it('a share going up shows its price with the currency, the arrow ▲ and a + percentage', () => {
    give('NVDA', { price: 123.45, changePct: 2.5 })
    const t = item(render('NVDA'), 'NVDA')
    expect(t).toContain('US$123.45')
    expect(t).toContain(UP)
    expect(t).toContain('+2.50%')
    expect(t).not.toContain(DOWN)
  })

  it('a share going down shows ▼ and a true minus sign, not a hyphen', () => {
    give('AAPL', { price: 99.5, changePct: -1.2 })
    const t = item(render('AAPL'), 'AAPL')
    expect(t).toContain('US$99.50')
    expect(t).toContain(DOWN)
    expect(t).toContain(`${MINUS}1.20%`)
    expect(t).not.toContain('-1.20')
    expect(t).not.toContain(UP)
  })

  it('a share carries its own currency: A$ for an ASX stock, US$ for a US one', () => {
    give('CBA.AX', { currency: 'AUD', price: 150.25, changePct: 0.4 })
    give('NVDA', { currency: 'USD', price: 123.45, changePct: 0.4 })
    const html = render('CBA.AX', 'NVDA')
    expect(item(html, 'CBA')).toContain('A$150.25')
    expect(item(html, 'CBA')).not.toContain('US$')
    expect(item(html, 'NVDA')).toContain('US$123.45')
    expect(item(html, 'NVDA')).not.toContain('A$')
  })

  it('an index is a plain number: no currency sign, even though its quote has a currency', () => {
    give('^NDX', { currency: 'USD', price: 21000.5, changePct: 0.8 })
    give('^AXJO', { currency: 'AUD', price: 8512.3, changePct: -0.3 })
    const html = render()
    const ndx = item(html, 'Nasdaq 100')
    expect(ndx).toContain('21,000.50')
    expect(ndx).toContain('+0.80%')
    expect(ndx).not.toContain('$')
    const xjo = item(html, 'ASX 200')
    expect(xjo).toContain('8,512.30')
    expect(xjo).toContain(`${MINUS}0.30%`)
    expect(xjo).not.toContain('$')
  })

  it('AUD/USD is a plain rate with 4 decimals and no currency sign', () => {
    give('AUDUSD=X', { currency: 'USD', price: 0.6612, changePct: 0.1 })
    const t = item(render(), 'AUD/USD')
    expect(t).toContain('0.6612')
    expect(t).toContain('+0.10%')
    expect(t).not.toContain('$')
  })
})

describe('TickerTape: never a made-up number', () => {
  it('no quote and an error says [NO DATA: reason]; there is no price, no move and no 0', () => {
    h.states.set('^GSPC', { quote: null, error: 'price service did not answer' })
    const t = item(render(), 'S&P 500')
    expect(t).toBe('S&P 500 [NO DATA: price service did not answer]')
    expect(t).not.toMatch(/[▲▼■—]/)
    expect(t).not.toMatch(/(^|[^\d.,])0(\.0+)?%?($|[^\d])/)
  })

  it('a holding with no quote and an error says the same, and nothing else about it', () => {
    h.states.set('NVDA', { quote: null, error: 'symbol not found' })
    expect(item(render('NVDA'), 'NVDA')).toBe('NVDA [NO DATA: symbol not found]')
  })

  it('no quote and no error yet is a loading placeholder: no number at all', () => {
    const t = item(render('NVDA'), 'NVDA')
    expect(t).toBe('NVDA')
    expect(t).not.toContain('NO DATA')
  })

  it('a quote with no previous close keeps its price but says [NO DATA: no previous close] for the move', () => {
    give('NVDA', { price: 123.45, prevClose: null, change: null, changePct: null })
    const t = item(render('NVDA'), 'NVDA')
    expect(t).toContain('US$123.45')
    expect(t).toContain('[NO DATA: no previous close]')
    expect(t).not.toMatch(/[▲▼■]/)
    expect(t).not.toContain('0.00%')
  })
})

describe('TickerTape: stale, closed, delayed', () => {
  it('an old price carries the stale pill with the time of the last good value (Perth time)', () => {
    // 05:30 UTC on 15 Dec is 1:30pm in Perth; "now" is 16 Dec, so the day is named
    give('NVDA', { stale: true, asOf: '2026-12-15T05:30:00Z' })
    expect(item(render('NVDA'), 'NVDA')).toContain('stale 15 Dec, 1:30pm AWST')
  })

  it('a fresh price has no stale pill, no closed and no delayed while its market is open', () => {
    give('NVDA')
    const t = item(render('NVDA'), 'NVDA')
    expect(t).not.toContain('stale')
    expect(t).not.toContain('closed')
    expect(t).not.toContain('delayed')
  })

  it('stale wins over closed: a stale price on a Sunday says stale only', () => {
    at(SUNDAY)
    give('NVDA', { stale: true, asOf: '2026-12-19T20:00:00Z' })
    const t = item(render('NVDA'), 'NVDA')
    expect(t).toContain('stale')
    expect(t).not.toContain('closed')
  })

  it('says "closed" on a US share, a US index and an ASX share and index when it is Sunday', () => {
    at(SUNDAY)
    give('NVDA')
    give('^GSPC')
    give('^AXJO')
    give('CBA.AX', { currency: 'AUD' })
    const html = render('NVDA', 'CBA.AX')
    for (const label of ['NVDA', 'S&P 500', 'ASX 200', 'CBA']) expect(item(html, label)).toContain('closed')
  })

  it('judges each market by its own hours: with the ASX open the US main session is over, and the other way round', () => {
    give('NVDA')
    give('CBA.AX', { currency: 'AUD', delayed: false })
    at(ASX_OPEN)
    let html = render('NVDA', 'CBA.AX')
    expect(item(html, 'NVDA')).toContain('no after hours price') // 7pm in New York: shares still trade, none seen yet
    expect(item(html, 'CBA')).not.toContain('closed')
    at(US_OPEN)
    html = render('NVDA', 'CBA.AX')
    expect(item(html, 'NVDA')).not.toContain('closed')
    expect(item(html, 'CBA')).toContain('closed')
  })

  it('a US share trading overnight shows that price and its move from the official one; an index stays closed', () => {
    at(BOTH_SHUT) // 3am in New York
    const ext = { price: 103.2, change: 3.2, changePct: 3.2 }
    give('NVDA', { ext, fetched: '2026-12-16T07:59:00Z' })
    give('^GSPC')
    const html = render('NVDA')
    expect(item(html, 'NVDA')).toBe(`NVDA US$100.00 ${UP} +2.04% overnight 103.20 ${UP} +3.20%`)
    expect(item(html, 'S&P 500')).toContain('closed')
    expect(decode(html)).toContain('checked 3:59pm AWST')
  })

  it('the outside-hours price is not shown in the main session, on a Sunday, or on a stale quote', () => {
    const ext = { price: 103.2, change: 3.2, changePct: 3.2 }
    for (const [when, p] of [[US_OPEN, {}], [SUNDAY, {}], [BOTH_SHUT, { stale: true }]] as const) {
      at(when)
      give('NVDA', { ext, fetched: when, ...p })
      expect(item(render('NVDA'), 'NVDA')).not.toContain('103.20')
    }
  })

  it('an ASX quote reads "delayed" while the ASX is open', () => {
    at(ASX_OPEN)
    give('CBA.AX', { currency: 'AUD', delayed: true })
    const t = item(render('CBA.AX'), 'CBA')
    expect(t).toContain('delayed')
    expect(t).not.toContain('closed')
  })

  it('a delayed ASX quote reads "closed", not "delayed", once the ASX is shut', () => {
    at(BOTH_SHUT)
    give('CBA.AX', { currency: 'AUD', delayed: true })
    const t = item(render('CBA.AX'), 'CBA')
    expect(t).toContain('closed')
    expect(t).not.toContain('delayed')
  })

  it('AUD/USD never says closed: not on a Sunday, not overnight', () => {
    give('AUDUSD=X', { price: 0.6612, changePct: 0.1 })
    for (const when of [SUNDAY, BOTH_SHUT, ASX_OPEN, US_OPEN]) {
      at(when)
      expect(item(render(), 'AUD/USD')).not.toContain('closed')
    }
  })
})

describe('TickerTape: the repeated copies', () => {
  it('with motion on there are two copies; the second is hidden from screen readers and the Tab key', () => {
    give('NVDA')
    const html = render('NVDA')
    const [first = '', second = '', ...rest] = lists(html)
    expect(rest).toHaveLength(0)
    expect(first).not.toBe('')
    expect(second).not.toBe('')
    // 3 benchmarks + NVDA + AUD/USD
    const buttons = (ul: string) => ul.match(/<button\b[^>]*>/g) ?? []
    expect(buttons(first)).toHaveLength(5)
    expect(buttons(second)).toHaveLength(5)
    // the real copy is on the Tab order and visible to screen readers
    expect(html.match(/<ul\b[^>]*>/g)![0]).not.toContain('aria-hidden')
    for (const b of buttons(first)) expect(b).not.toContain('tabindex')
    // the duplicate is aria-hidden, and every button in it is out of the Tab order
    expect(html.match(/<ul\b[^>]*>/g)![1]).toContain('aria-hidden="true"')
    for (const b of buttons(second)) expect(b).toContain('tabindex="-1"')
  })

  it('has a Pause button with a name, besides the copies', () => {
    expect(render()).toContain('aria-label="Pause the stock ticker"')
  })

  it('with reduce motion there is one copy, nothing hidden, and no Pause button', () => {
    h.reduce = true
    h.ambient = false
    give('NVDA')
    const html = render('NVDA')
    expect(lists(html)).toHaveLength(1)
    expect(html).not.toContain('tabindex="-1"')
    expect(html).not.toMatch(/aria-label="(Pause|Play) the stock ticker"/)
    // 3 benchmarks + NVDA + AUD/USD, and no button besides those
    expect(html.match(/<button\b/g)).toHaveLength(5)
    // a row to swipe instead of a moving track
    expect(html).toContain('overflow-x-auto')
    expect(html).not.toContain('overflow-x-hidden')
  })

  it('with motion on the row is not scrollable (the animation moves it)', () => {
    const html = render()
    expect(html).toContain('overflow-x-hidden')
    expect(html).not.toContain('overflow-x-auto')
  })
})
