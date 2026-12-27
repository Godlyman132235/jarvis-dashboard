// The daily research job (Alpha Vantage free tier -> research/stocks.json) end to end, with a fake
// Alpha Vantage and a fake GitHub (no live calls, no real key).
import { describe, expect, it } from 'vitest'
import { MAX_OVERVIEWS, runResearch } from '../../jobs/research'
import type { ResearchFile } from '../../app/src/finance/stockResearch'
import type { Lot } from '../../app/src/lib/market'
import type { WatchItem } from '../../app/src/lib/watchlist'
import { DataClient } from '../src/github'
import { validate } from '../src/validate'
import { FakeGithub } from './fakeGithub'

const PATH = 'research/stocks.json'
const NOW = new Date('2026-12-10T04:00:00Z') // Perth 12:00 on 10 Dec 2026
const HEAD = 'symbol,name,reportDate,fiscalDateEnding,estimate,currency,timeOfTheDay'
const LIMIT = 'Thank you for using Alpha Vantage! Our standard API rate limit is 25 requests per day.'

const lot = (ticker: string, exchange = 'US', currency = 'USD'): Lot => ({ id: `l-${ticker}`, ticker, exchange, date: '2025-01-01', units: 1, price: 1, fees: 0, currency, source: 'manual' })
const watch = (ticker: string | null, o: Partial<WatchItem> = {}): WatchItem => ({
  id: `w-${(ticker ?? 'private').toLowerCase()}`,
  ticker,
  name: ticker ?? 'Private Co',
  industry: 'ai-tech',
  listed: ticker !== null,
  tier: 'major',
  note: null,
  source: 'SEC industry code',
  ...o,
})
/** AA, AB, ... AZ, BA, ... : n distinct valid US tickers in alphabetical order */
const tickers = (n: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(65 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)))

const overviewJson = (symbol: string) => ({
  Symbol: symbol,
  Name: `${symbol} Corporation`,
  Currency: 'USD',
  Sector: 'TECHNOLOGY',
  Industry: 'SEMICONDUCTORS & RELATED DEVICES',
  MarketCapitalization: '1000000000',
  PERatio: '20.5',
  PEGRatio: 'None',
  EPS: '3.1',
  DividendPerShare: 'None',
  DividendYield: 'None',
  ExDividendDate: 'None',
  AnalystTargetPrice: '150',
  AnalystRatingStrongBuy: '10',
  AnalystRatingBuy: '12',
  AnalystRatingHold: '4',
  AnalystRatingSell: '1',
  AnalystRatingStrongSell: '0',
  TrailingPE: 'None',
  ForwardPE: '18.2',
  Beta: '1.2',
  ProfitMargin: '0.2',
  QuarterlyRevenueGrowthYOY: '0.1',
  QuarterlyEarningsGrowthYOY: '0.15',
  LatestQuarter: '2026-09-30',
})

const CSV = [
  HEAD,
  'NVDA,"NVIDIA, Corp",2027-02-25,2027-01-31,0.85,USD,post-market',
  'NVDA,NVIDIA,2027-05-20,2027-04-30,1.1,USD,post-market', // later row for the same name: ignored
  'AAPL,Apple Inc,2026-12-22,2026-12-31,,USD,pre-market',
  'MSFT,Microsoft,2026-12-01,2026-09-30,2.9,USD,post-market', // already past: no date
  'CBA.AX,Commonwealth Bank,2027-02-10,2026-12-31,2.2,AUD,', // not a name Alpha Vantage covers
  'ZZZZ,Not ours,2027-01-02,2026-12-31,0.1,USD,',
].join('\n')

const HISTORY = { quarterlyEarnings: [{ fiscalDateEnding: '2026-09-30', reportedDate: '2026-10-29', reportedEPS: '1.85', estimatedEPS: '1.77' }] }

type Body = string | Response | Error | Record<string, unknown>
interface AvCall {
  fn: string
  symbol: string | null
  url: string
}

/** Fake Alpha Vantage: EARNINGS_CALENDAR answers `calendar`, OVERVIEW answers `overview(symbol, nth overview)`. */
function fakeAv(o: { calendar?: Body; overview?: (symbol: string, n: number) => Body; history?: Body } = {}) {
  const calls: AvCall[] = []
  let nth = 0
  const reply = (b: Body) => {
    if (b instanceof Error) throw b
    if (b instanceof Response) return b
    return new Response(typeof b === 'string' ? b : JSON.stringify(b))
  }
  const f = (async (url: string | URL) => {
    const u = new URL(String(url))
    const fn = u.searchParams.get('function') ?? ''
    const symbol = u.searchParams.get('symbol')
    calls.push({ fn, symbol, url: String(url) })
    if (fn === 'EARNINGS_CALENDAR') return reply(o.calendar ?? CSV)
    if (fn === 'EARNINGS') return reply(o.history ?? HISTORY)
    if (fn === 'OVERVIEW') return reply(o.overview ? o.overview(symbol!, ++nth) : overviewJson(symbol!))
    return new Response('unknown function', { status: 400 })
  }) as unknown as typeof fetch
  return {
    f,
    calls,
    /** symbols asked for, in order */
    overviews: () => calls.filter((c) => c.fn === 'OVERVIEW').map((c) => c.symbol!),
    calendars: () => calls.filter((c) => c.fn === 'EARNINGS_CALENDAR').length,
  }
}

function setup(lots: Lot[], list: WatchItem[]) {
  const gh = new FakeGithub()
  gh.set('holdings/lots.json', lots)
  gh.set('watchlist.json', list)
  return { gh, data: new DataClient({ token: 't', fetch: gh.fetch }) }
}

const go = (data: DataClient, av: ReturnType<typeof fakeAv>, over: { now?: Date; avKey?: string | null } = {}) =>
  runResearch(data, { avKey: 'test-key', now: NOW, fetch: av.f, log: () => {}, pauseMs: 0, ...over })

describe('research job', () => {
  it('without an Alpha Vantage key it fetches and writes nothing', async () => {
    const { gh, data } = setup([lot('NVDA')], [watch('AAPL')])
    const av = fakeAv()
    const r = await go(data, av, { avKey: null })
    expect(r).toBe('no key')
    expect(av.calls).toHaveLength(0)
    expect(gh.writes).toBe(0)
    expect(gh.files.has(PATH)).toBe(false)
    // an empty-string key counts as no key too
    expect(await go(data, av, { avKey: '' })).toBe('no key')
    expect(av.calls).toHaveLength(0)
  })

  it('a normal run writes a valid file: Perth date, call count, earnings dates, overviews', async () => {
    const { gh, data } = setup(
      [lot('NVDA'), lot('CBA.AX', 'ASX', 'AUD')],
      [watch('AAPL'), watch('MSFT'), watch(null, { name: 'OpenAI', listed: false }), watch('XYZ', { listed: false })],
    )
    const av = fakeAv()
    const r = (await go(data, av)) as ResearchFile

    const file = gh.json<ResearchFile>(PATH)
    expect(file).toEqual(r)
    expect(file.built).toBe(NOW.toISOString())
    expect(file.avDate).toBe('2026-12-10')
    expect(file.note).toBeNull()
    // the file passes the same schema check the job ran before writing
    expect(validate(PATH, file)).toBeNull()

    // 1 calendar call + AAPL's history (it reports in 12 days) + 3 US overviews (held NVDA first, then the watchlist alphabetically)
    expect(av.calendars()).toBe(1)
    expect(av.calls[0].fn).toBe('EARNINGS_CALENDAR')
    expect(av.overviews()).toEqual(['NVDA', 'AAPL', 'MSFT'])
    expect(file.avCalls).toBe(5)
    expect(file.avCalls).toBe(av.calls.length)
    expect(av.calls.filter((c) => c.fn === 'EARNINGS').map((c) => c.symbol)).toEqual(['AAPL'])
    expect(file.names.AAPL.past).toEqual({ fetched: NOW.toISOString(), source: 'Alpha Vantage earnings history', for: '2026-12-22', quarters: [{ end: '2026-09-30', reported: '2026-10-29', eps: 1.85, estimate: 1.77 }] })

    // ASX / unlisted / private names never reach Alpha Vantage, and never become names in the file
    expect(av.calls.some((c) => /CBA|\.AX|XYZ|OpenAI|OPENAI/.test(c.url))).toBe(false)
    expect(Object.keys(file.names).sort()).toEqual(['AAPL', 'MSFT', 'NVDA'])
    expect(file.names['CBA.AX']).toBeUndefined()
    expect(file.names.ZZZZ).toBeUndefined()

    // earnings: the soonest date wins for NVDA (quoted name with a comma didn't shift columns),
    // blank estimate -> null, a past date or no row at all -> null
    expect(file.names.NVDA.earnings).toEqual({
      fetched: NOW.toISOString(),
      source: 'Alpha Vantage earnings calendar',
      reportDate: '2027-02-25',
      fiscalDateEnding: '2027-01-31',
      estimate: 0.85,
      currency: 'USD',
      time: 'after-close',
    })
    expect(file.names.AAPL.earnings).toMatchObject({ reportDate: '2026-12-22', estimate: null })
    expect(file.names.MSFT.earnings).toBeNull()

    // overviews are parsed, stamped, and sourced
    expect(file.names.NVDA.overview).toMatchObject({
      fetched: NOW.toISOString(),
      source: 'Alpha Vantage company overview',
      name: 'NVDA Corporation',
      sector: 'Technology',
      peTrailing: 20.5, // TrailingPE "None" -> PERatio
      peg: null,
      ratings: { strongBuy: 10, buy: 12, hold: 4, sell: 1, strongSell: 0 },
    })
    // the key is sent to Alpha Vantage but never saved
    expect(av.calls.every((c) => c.url.includes('apikey=test-key'))).toBe(true)
    expect(gh.files.get(PATH)).not.toContain('test-key')
  })

  it('url-encodes the key and the ticker', async () => {
    const { data } = setup([lot('BRK-B')], [])
    const av = fakeAv()
    await go(data, av, { avKey: 'a b/c&d' })
    expect(av.calls.length).toBeGreaterThan(0)
    for (const c of av.calls) expect(c.url).toContain('apikey=a%20b%2Fc%26d')
    expect(av.calls[1].url).toContain('symbol=BRK-B')
  })

  it('a second run on the same Perth day makes no calls and writes nothing', async () => {
    const { gh, data } = setup([lot('NVDA')], [watch('AAPL')])
    const av = fakeAv()
    await go(data, av)
    const callsAfterFirst = av.calls.length
    const writesAfterFirst = gh.writes
    const before = gh.files.get(PATH)

    const later = new Date(NOW.getTime() + 3 * 3600_000) // Perth 15:00, same day
    expect(await go(data, av, { now: later })).toBe('already ran')
    expect(av.calls.length).toBe(callsAfterFirst)
    expect(gh.writes).toBe(writesAfterFirst)
    expect(gh.files.get(PATH)).toBe(before)

    // next Perth day it runs again; every overview is >20 h old by then
    const nextDay = new Date(NOW.getTime() + 24 * 3600_000)
    await go(data, av, { now: nextDay })
    expect(av.calls.length).toBe(callsAfterFirst * 2 - 1) // AAPL's history is fetched once for this report, not again
    expect(gh.json<ResearchFile>(PATH).avDate).toBe('2026-12-11')
  })

  it('"same day" means the Perth calendar day, not the UTC day', async () => {
    const { gh, data } = setup([lot('NVDA')], [watch('AAPL')])
    const av = fakeAv()
    const late = new Date('2026-12-09T15:00:00Z') // Perth 23:00 on 9 Dec (UTC is also 9 Dec)
    await go(data, av, { now: late })
    expect(gh.json<ResearchFile>(PATH).avDate).toBe('2026-12-09')
    const first = av.calls.length // 1 calendar + 2 overviews

    // two hours later it is already 10 Dec in Perth: a new day, so the calendar is fetched again,
    // but the overviews are only 2 hours old, so they are not
    const after = new Date('2026-12-09T17:00:00Z')
    await go(data, av, { now: after })
    expect(av.calls.length - first).toBe(1)
    expect(av.calls.at(-1)!.fn).toBe('EARNINGS_CALENDAR')
    const file = gh.json<ResearchFile>(PATH)
    expect(file.avDate).toBe('2026-12-10')
    expect(file.avCalls).toBe(1)
    expect(file.names.NVDA.overview!.fetched).toBe(late.toISOString()) // kept, not refetched
    expect(validate(PATH, file)).toBeNull()
  })

  describe('Alpha Vantage refuses an overview', () => {
    it.each([
      ['Information', { Information: LIMIT }],
      ['Note', { Note: LIMIT }],
      ['Error Message', { 'Error Message': 'Invalid API call.' }],
    ])('"%s" stops further overview calls and is recorded in note', async (_key, refusal) => {
      const { gh, data } = setup([lot('NVDA')], [watch('AAPL'), watch('MSFT'), watch('TSLA')])
      const av = fakeAv({ overview: (_s, n) => (n === 2 ? refusal : overviewJson(_s)) })
      await go(data, av)

      // NVDA (held) ok, AAPL refused -> MSFT and TSLA never asked
      expect(av.overviews()).toEqual(['NVDA', 'AAPL'])
      expect(av.calls).toHaveLength(4) // the calendar, AAPL's history (reports in 12 days), 2 overviews
      const file = gh.json<ResearchFile>(PATH)
      expect(file.avCalls).toBe(4)
      expect(file.note).toMatch(/^overview AAPL: /)
      expect(file.note).toContain(String(Object.values(refusal)[0]).slice(0, 40))
      // the good answer is kept; the refused one has no overview but still has its earnings entry
      expect(file.names.NVDA.overview).toBeTruthy()
      expect(file.names.AAPL.overview).toBeUndefined()
      expect(file.names.AAPL.earnings).toBeTruthy()
      expect(validate(PATH, file)).toBeNull()

      // and it is not retried later the same day
      await go(data, av, { now: new Date(NOW.getTime() + 3600_000) })
      expect(av.calls).toHaveLength(4)
    })

    it('a limit on the very first overview still saves the earnings dates', async () => {
      const { gh, data } = setup([lot('NVDA')], [])
      const av = fakeAv({ overview: () => ({ Information: LIMIT }) })
      await go(data, av)
      expect(av.overviews()).toEqual(['NVDA'])
      const file = gh.json<ResearchFile>(PATH)
      expect(file.note).toContain('rate limit')
      expect(file.names.NVDA.earnings).toMatchObject({ reportDate: '2027-02-25' })
      expect(file.names.NVDA.overview).toBeUndefined()
    })
  })

  describe('one bad overview does not stop the others', () => {
    it('an empty {} answer (unknown ticker) gives no overview but earnings null, and the job carries on', async () => {
      const { gh, data } = setup([], [watch('AAPL'), watch('QQQQ'), watch('TSLA')])
      const av = fakeAv({ overview: (s) => (s === 'QQQQ' ? {} : overviewJson(s)) })
      await go(data, av)
      expect(av.overviews()).toEqual(['AAPL', 'QQQQ', 'TSLA'])
      const file = gh.json<ResearchFile>(PATH)
      expect(file.note).toBeNull()
      expect(file.names.QQQQ.overview).toBeUndefined()
      expect(file.names.QQQQ.earnings).toBeNull()
      expect(file.names.TSLA.overview).toBeTruthy()
      expect(validate(PATH, file)).toBeNull()
    })

    it('an HTTP error or a non-JSON answer on one symbol is skipped, not recorded as a limit', async () => {
      const { gh, data } = setup([], [watch('AAPL'), watch('MSFT'), watch('TSLA')])
      const av = fakeAv({
        overview: (s) => (s === 'AAPL' ? new Response('down', { status: 503 }) : s === 'MSFT' ? '<html>oops</html>' : overviewJson(s)),
      })
      await go(data, av)
      expect(av.overviews()).toEqual(['AAPL', 'MSFT', 'TSLA'])
      const file = gh.json<ResearchFile>(PATH)
      expect(file.note).toBeNull()
      expect(file.avCalls).toBe(5)
      expect(Object.keys(file.names).sort()).toEqual(['AAPL', 'MSFT', 'TSLA'])
      expect(file.names.AAPL.overview).toBeUndefined()
      expect(file.names.MSFT.overview).toBeUndefined()
      expect(file.names.TSLA.overview).toBeTruthy()
    })

    it('a failed refresh keeps the older overview rather than blanking it', async () => {
      const { gh, data } = setup([lot('NVDA')], [])
      const first = fakeAv()
      await go(data, first)
      const old = gh.json<ResearchFile>(PATH).names.NVDA.overview
      const second = fakeAv({ overview: () => new Response('down', { status: 500 }) })
      await go(data, second, { now: new Date(NOW.getTime() + 24 * 3600_000) })
      expect(gh.json<ResearchFile>(PATH).names.NVDA.overview).toEqual(old)
    })
  })

  describe('earnings calendar problems', () => {
    it('a JSON refusal sets note, makes no overview calls, and still stamps the day', async () => {
      const { gh, data } = setup([lot('NVDA')], [watch('AAPL')])
      const av = fakeAv({ calendar: { Information: LIMIT } })
      await go(data, av)
      expect(av.calls).toHaveLength(1)
      expect(av.overviews()).toEqual([])
      const file = gh.json<ResearchFile>(PATH)
      expect(file.note).toBe(LIMIT)
      expect(file.avCalls).toBe(1)
      expect(file.avDate).toBe('2026-12-10')
      expect(file.names).toEqual({})
      expect(validate(PATH, file)).toBeNull()
      // no retry the same day
      await go(data, av, { now: new Date(NOW.getTime() + 3600_000) })
      expect(av.calls).toHaveLength(1)
    })

    it('a refusal keeps yesterday\'s numbers for names still watched, and drops the unwatched', async () => {
      const { gh, data } = setup([lot('NVDA')], [])
      await go(data, fakeAv())
      const day1 = gh.json<ResearchFile>(PATH)
      // OLD is no longer held or watched; the next day the calendar call is refused
      day1.names.OLD = { ...day1.names.NVDA }
      gh.set(PATH, day1)
      const av = fakeAv({ calendar: { Note: LIMIT } })
      await go(data, av, { now: new Date(NOW.getTime() + 24 * 3600_000) })
      const file = gh.json<ResearchFile>(PATH)
      expect(file.note).toBe(LIMIT)
      expect(file.names.NVDA).toEqual(day1.names.NVDA)
      expect(file.names.OLD).toBeUndefined()
    })

    it.each([
      ['an unexpected JSON object', '{}', 'earnings calendar: unexpected answer'],
      ['an HTTP error', new Response('boom', { status: 500 }), 'earnings calendar: Alpha Vantage answered 500'],
      ['a network error', new Error('socket hang up'), 'earnings calendar: socket hang up'],
    ] as [string, Body, string][])('%s sets note and makes no overview calls', async (_name, calendar, note) => {
      const { gh, data } = setup([lot('NVDA')], [watch('AAPL')])
      const av = fakeAv({ calendar })
      await go(data, av)
      expect(av.overviews()).toEqual([])
      expect(av.calls).toHaveLength(1)
      expect(gh.json<ResearchFile>(PATH).note).toBe(note)
    })

    // An answer that is neither JSON nor the calendar CSV (an HTML error page, an empty 200) must not
    // be read as "no reports coming": yesterday's dates stay and note says why.
    it('a non-CSV answer keeps the earnings dates saved earlier and says why', async () => {
      const { gh, data } = setup([lot('NVDA')], [])
      await go(data, fakeAv())
      expect(gh.json<ResearchFile>(PATH).names.NVDA.earnings?.reportDate).toBe('2027-02-25')
      const av = fakeAv({ calendar: '<html><body>Service Unavailable</body></html>' })
      await go(data, av, { now: new Date(NOW.getTime() + 24 * 3600_000) })
      expect(gh.json<ResearchFile>(PATH).names.NVDA.earnings?.reportDate).toBe('2027-02-25')
      expect(gh.json<ResearchFile>(PATH).note).toMatch(/not the expected CSV/)
    })
  })

  describe('the call budget', () => {
    it('makes at most 1 + 15 calls even with 40 US watchlist names', async () => {
      expect(MAX_OVERVIEWS).toBe(15) // the news job may use up to 9 of the key's 25 calls a day (3 tries x 3 topics): 9 + 1 + 15 = 25
      const list = tickers(40)
      const { gh, data } = setup([], list.map((t) => watch(t)))
      const av = fakeAv()
      await go(data, av)
      expect(av.calendars()).toBe(1)
      expect(av.overviews()).toHaveLength(15)
      expect(av.calls.length).toBeLessThanOrEqual(1 + 15)
      const file = gh.json<ResearchFile>(PATH)
      expect(file.avCalls).toBe(16)
      expect(Object.keys(file.names)).toHaveLength(40) // every name gets its earnings entry (null here)
      expect(Object.values(file.names).filter((n) => n.overview)).toHaveLength(15)
      expect(Object.values(file.names).every((n) => n.earnings === null)).toBe(true)
      expect(validate(PATH, file)).toBeNull()
      // never-fetched names go in alphabetical order
      expect(av.overviews()).toEqual(list.slice(0, 15))
    })

    it('rotates through everyone over the following days (never-fetched first, then oldest)', async () => {
      const list = tickers(40)
      const { gh, data } = setup([], list.map((t) => watch(t)))
      const seen: string[][] = []
      for (let day = 0; day < 3; day++) {
        const av = fakeAv()
        await go(data, av, { now: new Date(NOW.getTime() + day * 24 * 3600_000) })
        expect(av.calls.length).toBeLessThanOrEqual(1 + 15)
        seen.push(av.overviews())
      }
      expect(seen[0]).toHaveLength(15)
      expect(seen[1]).toHaveLength(15)
      expect(seen[1].some((t) => seen[0].includes(t))).toBe(false) // day 2 goes to 15 of the 25 never fetched
      expect(seen[2].filter((t) => !seen[0].includes(t) && !seen[1].includes(t))).toHaveLength(10) // day 3: the last 10 never fetched, then the oldest 5 again
      expect(seen[2].filter((t) => seen[0].includes(t))).toHaveLength(5) // ...topped up with the oldest copies (day 1's), not day 2's
      expect(seen[2].some((t) => seen[1].includes(t))).toBe(false)
      expect(new Set(seen.flat()).size).toBe(40)
      expect(Object.values(gh.json<ResearchFile>(PATH).names).filter((n) => n.overview)).toHaveLength(40)
    })

    it('with only a few names it makes only as many overview calls as there are US names', async () => {
      const { data } = setup([lot('NVDA')], [watch('AAPL')])
      const av = fakeAv()
      await go(data, av)
      expect(av.calls).toHaveLength(4) // the calendar, AAPL's history, 2 overviews
    })

    it('a portfolio with no US names makes no overview calls and still writes a valid file', async () => {
      const { gh, data } = setup([lot('CBA.AX', 'ASX', 'AUD')], [watch('BHP.AX'), watch('^GSPC')])
      const av = fakeAv()
      await go(data, av)
      expect(av.overviews()).toEqual([])
      const file = gh.json<ResearchFile>(PATH)
      expect(file.names).toEqual({})
      expect(validate(PATH, file)).toBeNull()
    })
  })

  describe('order', () => {
    it('held names are fetched before watchlist names', async () => {
      // ZY and ZZ sort last alphabetically, so only "held first" can put them at the front
      const list = tickers(25)
      const { gh, data } = setup([lot('ZZ'), lot('ZY')], [...list.map((t) => watch(t)), watch('ZZ')])
      const av = fakeAv()
      await go(data, av)
      const asked = av.overviews()
      expect(asked).toHaveLength(15)
      expect([...asked.slice(0, 2)].sort()).toEqual(['ZY', 'ZZ'])
      expect(asked.slice(2)).toEqual(list.slice(0, 13)) // then the watchlist, alphabetically
      expect(asked.filter((t) => t === 'ZZ')).toHaveLength(1) // held + watched = one call
      const file = gh.json<ResearchFile>(PATH)
      expect(file.names.ZZ.overview).toBeTruthy()
      expect(file.names.ZY.overview).toBeTruthy()
      expect(file.names[list[24]]?.overview).toBeUndefined()
    })

    it('a stale held name is refreshed before a staler watchlist name, a fresh held name is skipped', async () => {
      const { gh, data } = setup([lot('NVDA'), lot('MSFT')], [watch('AAPL'), watch('TSLA')])
      await go(data, fakeAv()) // day 1: everyone fetched
      const day1 = gh.json<ResearchFile>(PATH)
      // age the copies: AAPL very old, NVDA a day old, MSFT fresh (2 h), TSLA two days old
      const at = (h: number) => new Date(NOW.getTime() + 24 * 3600_000 - h * 3600_000).toISOString()
      day1.names.AAPL.overview!.fetched = at(100)
      day1.names.NVDA.overview!.fetched = at(25)
      day1.names.MSFT.overview!.fetched = at(2)
      day1.names.TSLA.overview!.fetched = at(48)
      gh.set(PATH, day1)
      const av = fakeAv()
      await go(data, av, { now: new Date(NOW.getTime() + 24 * 3600_000) })
      expect(av.overviews()).toEqual(['NVDA', 'AAPL', 'TSLA']) // held NVDA first; MSFT is fresh
    })
  })

  it('keeps a still-fresh overview and drops names that are no longer held or watched', async () => {
    const { gh, data } = setup([lot('NVDA')], [watch('AAPL')])
    const ov = (fetched: string) => ({
      fetched,
      source: 'Alpha Vantage company overview',
      name: 'NVIDIA Corporation',
      sector: 'Technology',
      industry: 'Semiconductors',
      currency: 'USD',
      marketCap: 1,
      eps: 1,
      peTrailing: 1,
      peForward: 1,
      peg: 1,
      beta: 1,
      dividendPerShare: null,
      dividendYield: null,
      exDividendDate: null,
      targetPrice: 1,
      ratings: null,
      profitMargin: 1,
      revenueGrowthYoY: 1,
      earningsGrowthYoY: 1,
      latestQuarter: '2026-09-30',
    })
    const fresh = ov('2026-12-10T02:00:00.000Z') // 2 h before NOW
    gh.set(PATH, { built: '2026-12-09T04:00:00.000Z', avDate: '2026-12-09', avCalls: 3, note: null, names: { NVDA: { overview: fresh, earnings: null }, OLD: { overview: ov('2026-12-01T00:00:00.000Z'), earnings: null } } })
    const av = fakeAv()
    await go(data, av)
    expect(av.overviews()).toEqual(['AAPL']) // NVDA is fresh: not asked
    const file = gh.json<ResearchFile>(PATH)
    expect(file.names.OLD).toBeUndefined()
    expect(file.names.NVDA.overview).toEqual(fresh)
    expect(file.names.NVDA.earnings).toMatchObject({ reportDate: '2027-02-25' }) // calendar still refreshed
    expect(file.names.AAPL.overview).toBeTruthy()
    expect(validate(PATH, file)).toBeNull()
  })

  it('reads lots and watchlist case-insensitively and ignores unlisted or ticker-less watch items', async () => {
    const { gh, data } = setup([lot('nvda')], [watch('aapl'), watch('XYZ', { listed: false }), watch(null, { name: 'Anthropic', listed: false }), watch(null, { name: 'Odd', listed: true })])
    const av = fakeAv()
    await go(data, av)
    expect(av.overviews()).toEqual(['NVDA', 'AAPL'])
    expect(Object.keys(gh.json<ResearchFile>(PATH).names).sort()).toEqual(['AAPL', 'NVDA'])
  })
})
