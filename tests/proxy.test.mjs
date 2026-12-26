// Price/filings proxy: fixed fixtures, no live calls.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { closesOn, normaliseAccounts, normaliseChart, normaliseDividends, normaliseFormD, normaliseHistory, parseForm4, slimFilings, handle, clearCache } from '../api/_lib/proxy.js'

const chart = (meta, close = [10, null, 11], ts = [1, 2, 3]) => ({
  chart: { result: [{ meta, timestamp: ts, indicators: { quote: [{ close, open: close, high: close, low: close, volume: [5, 6, 7] }] } }] },
})
const base = { symbol: 'BHP.AX', currency: 'AUD', exchangeName: 'ASX', regularMarketPrice: 54.185, fulldayChange: 1.965, regularMarketTime: 1795665205 }

test('quote: previous close = price − today’s change; ASX marked delayed; source + time present', () => {
  const { quote } = normaliseChart(chart(base), 'BHP.AX', 0)
  assert.equal(quote.prevClose, 52.22)
  assert.equal(quote.changePct, 3.7629) // 1.965 ÷ 52.22
  assert.equal(quote.delayed, true)
  assert.equal(quote.source, 'Yahoo Finance')
  assert.equal(quote.asOf, new Date(1795665205000).toISOString())
})

// real RTX meta from 27 Nov 2026 (US half-day): Yahoo said fulldayChange 0 on a +1.17% day
const rtx = { symbol: 'RTX', currency: 'USD', exchangeName: 'NYQ', exchangeTimezoneName: 'America/New_York', regularMarketPrice: 198.48, fulldayChange: 0, regularMarketTime: 1795802402 }

test('1-day range: Yahoo previousClose wins over a zero fulldayChange', () => {
  const { quote } = normaliseChart(chart({ ...rtx, range: '1d', dataGranularity: '5m', previousClose: 196.19, chartPreviousClose: 196.19 }), 'RTX')
  assert.equal(quote.prevClose, 196.19)
  assert.equal(quote.changePct, 1.1672) // (198.48 − 196.19) ÷ 196.19
})

test('daily range with a zero fulldayChange: yesterday’s bar close, not 0.00%', () => {
  const ts = [1795530600, 1795617000, 1795789800] // Tue 24, Wed 25, Fri 27 Nov 2026, 9:30am New York
  const { quote } = normaliseChart(chart({ ...rtx, range: '5d', dataGranularity: '1d', chartPreviousClose: 193.44 }, [195.1, 196.19, 198.48], ts), 'RTX')
  assert.equal(quote.prevClose, 196.19)
  assert.equal(quote.changePct, 1.1672)
})

test('zero fulldayChange and nothing else to check: no day change ([NO DATA]), never a made-up 0%', () => {
  const { quote } = normaliseChart(chart({ ...rtx, range: '5d', dataGranularity: '1d' }, [198.48], [1795789800]), 'RTX')
  assert.equal(quote.prevClose, null)
  assert.equal(quote.changePct, null)
})

test('a gap in prices stays a gap (no interpolation)', () => {
  const { points } = normaliseChart(chart(base), 'BHP.AX')
  assert.deepEqual(points.map((p) => p.c), [10, 11])
})

test('zero or missing price is rejected, not shown', () => {
  assert.throws(() => normaliseChart(chart({ ...base, regularMarketPrice: 0 }), 'BHP.AX'))
  assert.throws(() => normaliseChart({ chart: { result: null, error: { description: 'No data found' } } }, 'ZZZ'))
})

test('a move over 60% in a day is flagged suspect', () => {
  const { quote } = normaliseChart(chart({ ...base, regularMarketPrice: 100, fulldayChange: 70 }), 'X')
  assert.equal(quote.suspect, true)
})

test('Form 4: owner, role, sale with price', () => {
  const xml = `<ownershipDocument><reportingOwner><reportingOwnerId><rptOwnerName>Doe Jane</rptOwnerName></reportingOwnerId>
  <reportingOwnerRelationship><isDirector>0</isDirector><isOfficer>1</isOfficer><officerTitle>CFO</officerTitle></reportingOwnerRelationship></reportingOwner>
  <nonDerivativeTable><nonDerivativeTransaction><transactionDate><value>2026-11-24</value></transactionDate>
  <transactionCoding><transactionCode>S</transactionCode></transactionCoding>
  <transactionAmounts><transactionShares><value>2398</value></transactionShares><transactionPricePerShare><value>347.56</value></transactionPricePerShare>
  <transactionAcquiredDisposedCode><value>D</value></transactionAcquiredDisposedCode></transactionAmounts>
  <postTransactionAmounts><sharesOwnedFollowingTransaction><value>22802</value></sharesOwnedFollowingTransaction></postTransactionAmounts>
  </nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>`
  assert.deepEqual(parseForm4(xml), [
    { owner: 'Doe Jane', role: 'CFO', date: '2026-11-24', code: 'S', acquired: false, shares: 2398, price: 347.56, after: 22802 },
  ])
})

test('filings: only the forms the stock page shows, with links', () => {
  const sub = { filings: { recent: { form: ['10-K', 'SD', '4'], accessionNumber: ['0000320193-26-000001', 'x', '0001-26-2'], filingDate: ['2026-10-31', '', '2026-11-25'], reportDate: ['2026-09-27', '', ''], primaryDocument: ['aapl.htm', '', 'xslF345X06/form4.xml'], primaryDocDescription: ['10-K', '', 'FORM 4'] } } }
  const f = slimFilings(sub, '0000320193')
  assert.deepEqual(f.map((x) => x.form), ['10-K', '4'])
  assert.equal(f[0].url, 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000001/aapl.htm')
  assert.equal(f[1].xml, 'https://www.sec.gov/Archives/edgar/data/320193/0001262/form4.xml')
})

test('router refuses odd symbols and unknown routes (no open proxy)', async () => {
  clearCache()
  assert.equal((await handle(new Request('http://x/api/chart?s=../../etc&range=1d'))).status, 400)
  assert.equal((await handle(new Request('http://x/api/chart?s=AAPL&range=99y'))).status, 400)
  assert.equal((await handle(new Request('http://x/api/fetch?url=https://evil.example'))).status, 404)
})

test('upstream failure → error status, never a made-up price', async () => {
  clearCache()
  const real = globalThis.fetch
  globalThis.fetch = async () => new Response('nope', { status: 500 })
  try {
    const r = await handle(new Request('http://x/api/quotes?s=AAPL'))
    const j = await r.json()
    assert.equal(j.AAPL.price, undefined)
    assert.match(j.AAPL.error, /upstream 500/)
  } finally {
    globalThis.fetch = real
  }
})

test('map live route: allow-list only, aircraft trimmed to known fields', async () => {
  clearCache()
  assert.equal((await handle(new Request('http://x/api/map/live?layer=ships'))).status, 400)
  const real = globalThis.fetch
  globalThis.fetch = async (u) => {
    assert.match(String(u), /^https:\/\/api\.adsb\.lol\/v2\/mil$/)
    return new Response(JSON.stringify({ now: 1, ac: [{ hex: 'ae1', flight: 'RCH1', lat: 1, lon: 2, secret: 'x', squawk: '7700' }] }))
  }
  try {
    const j = await (await handle(new Request('http://x/api/map/live?layer=mil'))).json()
    assert.deepEqual(Object.keys(j.ac[0]).sort(), ['flight', 'hex', 'lat', 'lon'])
    assert.equal(j.source, 'adsb.lol (ODbL)')
  } finally {
    globalThis.fetch = real
  }
})

test('search route: only real instruments, tidy names, fixed host, cached for an hour', async () => {
  clearCache()
  const real = globalThis.fetch
  const calls = []
  globalThis.fetch = async (u) => {
    calls.push(String(u))
    return Response.json({
      quotes: [
        { symbol: 'CBA.AX', quoteType: 'EQUITY', shortname: 'COMMONWEALTH BANK OF AUSTRALIA', longname: 'Commonwealth Bank of Australia', exchDisp: 'ASX', exchange: 'ASX' },
        { symbol: 'SXB=F', quoteType: 'FUTURE', shortname: 'E-mini Banks', exchDisp: 'CME' },
        { symbol: 'CBA240119C00100000', quoteType: 'OPTION', shortname: 'CBA call' },
        { symbol: 'BAD SYMBOL!', quoteType: 'EQUITY', shortname: 'Odd' },
        { symbol: 'NVDA', quoteType: 'EQUITY', shortname: 'NVIDIA Corporation', exchange: 'NMS' },
        { symbol: 'BTC-USD', quoteType: 'CRYPTOCURRENCY' },
      ],
    })
  }
  try {
    const j = await (await handle(new Request('http://x/api/search?q=%20Comonwealth%20bank%20'))).json()
    assert.deepEqual(j.results, [
      { symbol: 'CBA.AX', name: 'Commonwealth Bank of Australia', exchange: 'ASX', type: 'EQUITY' },
      { symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NMS', type: 'EQUITY' },
      { symbol: 'BTC-USD', name: null, exchange: null, type: 'CRYPTOCURRENCY' },
    ])
    assert.equal(j.source, 'Yahoo Finance search')
    assert.ok(!Number.isNaN(Date.parse(j.asOf)))
    assert.equal(calls.length, 1)
    assert.ok(calls[0].startsWith('https://query2.finance.yahoo.com/v1/finance/search?q=Comonwealth%20bank&quotesCount=8&newsCount=0&listsCount=0&enableFuzzyQuery=true'))
    const again = await handle(new Request('http://x/api/search?q=comonwealth%20BANK'))
    assert.equal(again.headers.get('Cache-Control'), 'private, max-age=3600')
    assert.equal(calls.length, 1) // same words in any letter case: answered from the cache
  } finally {
    globalThis.fetch = real
  }
})

test('search route: refuses empty, long or odd text before any upstream call; upstream failure is an error', async () => {
  clearCache()
  const real = globalThis.fetch
  globalThis.fetch = async () => new Response('nope', { status: 500 })
  try {
    for (const q of ['', '%20%20', 'a%3Cb', 'x%26quotesCount%3D99%3B', 'a'.repeat(41)])
      assert.equal((await handle(new Request(`http://x/api/search?q=${q}`))).status, 400, q)
    assert.equal((await handle(new Request('http://x/api/search'))).status, 400)
    assert.equal((await handle(new Request('http://x/api/search?q=BRK-B'))).status, 502)
    assert.equal((await handle(new Request(`http://x/api/search?q=${'a'.repeat(40)}`))).status, 502) // 40 is allowed
  } finally {
    globalThis.fetch = real
  }
})

// ---------- Vercel: api/price.js (every /api/* path is rewritten to it) ----------
import price, { originalRequest } from '../api/price.js'

test('the rewrite keeps the app\'s own /api paths and query', () => {
  const u = new URL(originalRequest(new Request('https://jarvis-dashboard-1389.vercel.app/api/price?route=fx&base=USD&to=AUD&date=latest')).url)
  assert.equal(u.pathname, '/api/fx')
  assert.equal(u.search, '?base=USD&to=AUD&date=latest')
  assert.equal(new URL(originalRequest(new Request('https://x.invalid/api/price?route=map/live&layer=quakes')).url).pathname, '/api/map/live')
  // already the original path (no route parameter): left alone
  assert.equal(new URL(originalRequest(new Request('https://x.invalid/api/quotes?s=AAPL')).url).pathname, '/api/quotes')
})

test('a good answer is shared on Vercel\'s CDN for its own max-age; errors are not', async () => {
  const ok = await price.fetch(new Request('https://jarvis-dashboard-1389.vercel.app/api/price?route=fx&base=AUD&to=AUD&date=latest'))
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).source, 'same currency')
  assert.match(ok.headers.get('Vercel-CDN-Cache-Control') ?? '', /^max-age=\d+$/)
  const bad = await price.fetch(new Request('https://jarvis-dashboard-1389.vercel.app/api/price?route=fx&base=U5D&to=AUD'))
  assert.equal(bad.status, 400)
  assert.equal(bad.headers.get('Vercel-CDN-Cache-Control'), null)
})

// ---------- SEC: www.sec.gov refuses Jarvis (403), data.sec.gov answers ----------
import { slimTickers } from '../jobs/sec-tickers.mjs'

test('stock filings use the saved ticker list: no call to the refusing www.sec.gov', async () => {
  clearCache()
  const real = globalThis.fetch
  const hosts = []
  globalThis.fetch = async (u) => {
    const url = new URL(String(u))
    hosts.push(url.hostname)
    if (url.hostname === 'www.sec.gov') return new Response('Request Rate Threshold Exceeded', { status: 403 })
    if (url.pathname.includes('companyfacts')) return new Response(JSON.stringify({ facts: {} }))
    return new Response(JSON.stringify({ name: 'Apple Inc.', filings: { recent: { form: [] } } }))
  }
  try {
    const r = await handle(new Request('http://x/api/sec/company?ticker=AAPL'))
    const j = await r.json()
    assert.equal(r.status, 200)
    assert.equal(j.cik, '0000320193')
    assert.equal(j.name, 'Apple Inc.')
    assert.ok(!hosts.includes('www.sec.gov'))
  } finally {
    globalThis.fetch = real
  }
})

test('a ticker missing from the saved list + SEC refusing = a plain reason, not "upstream 403"', async () => {
  clearCache()
  const real = globalThis.fetch
  globalThis.fetch = async () => new Response('nope', { status: 403 })
  try {
    const j = await (await handle(new Request('http://x/api/sec/company?ticker=ZZZQX'))).json()
    assert.match(j.error, /not in Jarvis's saved SEC list .* SEC refused the live lookup/)
  } finally {
    globalThis.fetch = real
  }
})

test('slimTickers keeps clean tickers and whole-number CIKs only, first class wins', () => {
  const m = slimTickers({ 0: { cik_str: 320193, ticker: 'AAPL' }, 1: { cik_str: 1, ticker: 'BRK-B' }, 2: { cik_str: 2, ticker: 'AAPL' }, 3: { cik_str: 'x', ticker: 'BAD' }, 4: { cik_str: 5, ticker: '<script>' } })
  assert.deepEqual(m, { AAPL: 320193, 'BRK-B': 1 })
})

test('dividends: last 12 months summed, older and bad entries left out, source named', () => {
  const now = Date.parse('2026-12-10T00:00:00Z')
  const t = (d) => Date.parse(d) / 1000
  const raw = { chart: { result: [{ meta: { currency: 'AUD' }, events: { dividends: {
    a: { amount: 2.25, date: t('2025-02-19') }, // older than a year
    b: { amount: 2.6, date: t('2026-02-20') },
    c: { amount: 2.35, date: t('2026-08-19') },
    d: { amount: -1, date: t('2026-09-01') }, // bad: ignored
  } } }] } }
  const d = normaliseDividends(raw, 'CBA.AX', now)
  assert.equal(d.trailing12, 4.95)
  assert.equal(d.count12, 2)
  assert.deepEqual(d.last, { date: '2026-08-19', amount: 2.35 })
  assert.equal(d.currency, 'AUD')
  assert.match(d.source, /Yahoo Finance dividend history/)
  // no dividends: null, never 0
  const none = normaliseDividends({ chart: { result: [{ meta: { currency: 'USD' } }] } }, 'TSLA', now)
  assert.equal(none.trailing12, null)
  assert.equal(none.last, null)
  assert.throws(() => normaliseDividends({ chart: { result: [] } }, 'X', now))
})

test('daily history: adjusted closes on exchange days, gaps kept, splits listed, today left out until the close is in', () => {
  const t = (d) => Date.parse(d) / 1000
  const times = ['2026-03-06T14:30Z', '2026-03-09T13:30Z', '2026-03-10T13:30Z', '2026-03-11T13:30Z'].map(t) // US clocks change on 8 March
  const raw = { chart: { result: [{
    meta: { symbol: 'X', currency: 'USD', exchangeTimezoneName: 'America/New_York', currentTradingPeriod: { regular: { start: times[3], end: t('2026-03-11T20:00Z') } } },
    timestamp: times,
    events: { splits: { a: { date: times[1], numerator: 10, denominator: 1 }, b: { date: times[1], numerator: 1, denominator: 0 } } },
    indicators: { quote: [{ close: [1000, 101, null, 103] }], adjclose: [{ adjclose: [100, 101, null, 103] }] },
  }] } }
  const open = normaliseHistory(raw, 'X', Date.parse('2026-03-11T20:10Z'))
  assert.deepEqual(open.days, [['2026-03-06', 100], ['2026-03-09', 101]])
  assert.deepEqual(open.splits, [{ date: '2026-03-09', ratio: 10 }])
  assert.match(open.source, /adjusted for dividends and splits/)
  assert.deepEqual(normaliseHistory(raw, 'X', Date.parse('2026-03-11T20:31Z')).days.at(-1), ['2026-03-11', 103])
  // a currency pair is stamped at London midnight: summer time must not move it to the day before
  const fx = { chart: { result: [{ meta: { currency: 'USD', exchangeTimezoneName: 'Europe/London' }, timestamp: [t('2026-06-30T23:00Z')], indicators: { adjclose: [{ adjclose: [0.7] }] } }] } }
  assert.deepEqual(normaliseHistory(fx, 'AUDUSD=X').days, [['2026-07-01', 0.7]])
  // just after London midnight on 26 Dec 2026: the session is still the 25th's, the newest bar is a live price
  const night = { chart: { result: [{ meta: { currency: 'USD', exchangeTimezoneName: 'Europe/London', currentTradingPeriod: { regular: { start: t('2026-12-25T00:00Z'), end: t('2026-12-25T23:59Z') } } }, timestamp: ['2026-12-24T00:00Z', '2026-12-25T00:00Z', '2026-12-26T00:28Z'].map(t), indicators: { adjclose: [{ adjclose: [0.6503, null, 0.6526] }] } }] } }
  assert.deepEqual(normaliseHistory(night, 'AUDUSD=X', Date.parse('2026-12-26T00:41Z')).days, [['2026-12-24', 0.6503]])
  // unadjusted closes are never used instead
  assert.throws(() => normaliseHistory({ chart: { result: [{ meta: {}, timestamp: times, indicators: { quote: [{ close: [1] }] } }] } }, 'X'), /no daily price history/)
})

test('history route: a bad symbol is refused before anything is fetched', async () => {
  assert.equal((await handle(new Request('http://x/api/history?s=a%20b'))).status, 400)
})

// ---------- yearly accounts (value widgets) ----------
const accountRows = (fields, { currency = 'USD', years = ['2024-06-30', '2025-06-30', '2026-06-30'] } = {}) => ({
  timeseries: { result: Object.entries(fields).map(([k, vs]) => ({ meta: { type: [`annual${k}`] }, [`annual${k}`]: vs.map((v, i) => (v === null ? null : { asOfDate: years[i], currencyCode: k === 'EBIT' ? 'EUR' : currency, reportedValue: { raw: v } })) })) },
})
const FIGURES = { TotalAssets: [9, 9, 9], OperatingRevenue: [1, 2, 3], NetIncome: [5, 5, 5], NetIncomeCommonStockholders: [4, null, 4], FreeCashFlow: [7, 8, null], EBIT: [1, 1, 1] }

test('accounts: oldest first, best name wins, a missing figure stays missing, a stray currency is dropped', () => {
  const a = normaliseAccounts(accountRows(FIGURES), 'X')
  assert.equal(a.currency, 'USD')
  assert.deepEqual(a.years.map((y) => [y.year, y.sales, y.netIncome, y.freeCashFlow]), [['2024-06-30', 1, 4, 7], ['2025-06-30', 2, 5, 8], ['2026-06-30', 3, 4, undefined]])
  assert.ok(a.years.every((y) => !('ebit' in y)))
  assert.throws(() => normaliseAccounts({ timeseries: { result: [{ meta: { type: ['annualEBIT'] } }] } }, 'X'), /no yearly accounts for X/)
  assert.throws(() => normaliseAccounts(accountRows({ OperatingRevenue: [1, 2, 3], EBIT: [1, 1, 1] }), 'X'), /mix currencies/)
})

test('accounts: the close at a year end is the last one before it, not adjusted, and never more than a week old', () => {
  const t = (d) => Date.parse(`${d}T01:00:00Z`) / 1000
  const raw = { chart: { result: [{ meta: { exchangeTimezoneName: 'Australia/Sydney' }, timestamp: ['2025-06-27', '2025-07-01', '2026-06-30'].map(t), indicators: { quote: [{ close: [36.75, 37, null] }], adjclose: [{ adjclose: [30, 31, 32] }] } }] } }
  assert.deepEqual(closesOn(raw, ['2024-06-30', '2025-06-30', '2026-06-30']), [null, 36.75, null])
  assert.deepEqual(closesOn(null, ['2025-06-30']), [null])
})

test('accounts route: prices and rates at each year end; without them there is no answer to keep', async () => {
  const real = globalThis.fetch
  const t = Date.parse('2026-06-30T01:00:00Z') / 1000
  const chartOf = (currency, close, splits = {}) => ({ chart: { result: [{ meta: { currency, exchangeTimezoneName: 'UTC' }, timestamp: [t], events: { splits }, indicators: { quote: [{ close: [close] }] } }] } })
  let down = false
  globalThis.fetch = async (u) => {
    const url = String(u)
    if (url.includes('/timeseries/')) return new Response(JSON.stringify(accountRows(FIGURES)))
    if (down) return new Response('no', { status: 500 })
    return new Response(JSON.stringify(url.includes('USDAUD') ? chartOf('AUD', 1.5) : chartOf('AUD', 20, { a: { date: t + 86400 * 30, numerator: 2, denominator: 1 }, b: { date: t - 86400 * 30, numerator: 3, denominator: 1 } })))
  }
  const ask = async () => { const r = await handle(new Request('http://x/api/accounts?s=TST.AX')); return { body: await r.json(), age: r.headers.get('cache-control') } }
  try {
    clearCache()
    const { body, age } = await ask()
    assert.deepEqual(body.years.map((y) => [y.close, y.fx]), [[null, null], [null, null], [20, 1.5]])
    assert.deepEqual(body.splits, [{ date: '2026-07-30', ratio: 2 }], 'only the split after the last accounts')
    assert.match(age, /max-age=3600/)
    clearCache()
    down = true
    const bare = await ask()
    assert.match(bare.body.error, /upstream 500/)
    assert.equal(bare.age, 'no-store')
    assert.equal((await handle(new Request('http://x/api/accounts?s=a%20b'))).status, 400)
  } finally {
    globalThis.fetch = real
    clearCache()
  }
})

test('Form D: newest first, link built from the accession number, funds named after the company marked', () => {
  const raw = { hits: { total: { value: 2 }, hits: [
    { _id: '0001878888-21-000001:primary_doc.xml', _source: { display_names: ['MWSI VC Anduril Industries-I, LLC  (CIK 0001878888)'], ciks: ['0001878888'], file_date: '2021-08-18', form: 'D', biz_locations: ['Los Angeles, CA'] } },
    { _id: '0001234567-24-000009:primary_doc.xml', _source: { display_names: ['Anduril Industries, Inc.  (CIK 0001234567)'], ciks: ['0001234567'], file_date: '2024-08-07', form: 'D', biz_locations: ['Costa Mesa, CA'] } },
    { _id: 'junk', _source: {} },
  ] } }
  const d = normaliseFormD(raw, 'Anduril Industries', 0)
  assert.equal(d.rows.length, 2)
  assert.equal(d.rows[0].date, '2024-08-07')
  assert.equal(d.rows[0].vehicle, false)
  assert.equal(d.rows[0].name, 'Anduril Industries, Inc.')
  assert.equal(d.rows[0].url, 'https://www.sec.gov/Archives/edgar/data/1234567/000123456724000009/0001234567-24-000009-index.htm')
  assert.equal(d.rows[1].vehicle, true)
  assert.match(d.source, /Form D/)
})

// ---------- US shares outside 9:30am-4pm: quote.ext (the newest price of any session, from Yahoo's fulldayPrice) ----------
// NVDA meta as Yahoo sent it for the 1-day chart. regularMarketTime 1797454800 = 2026-12-16T21:00:00Z = 4:00pm in New York (EST):
// the official close is 123.28, and fulldayPrice 127.22 is the newest price after it. Hand check: 127.22 − 123.28 = 3.94,
// 3.94 ÷ 123.28 = 3.196%. (The three gate fields are what Yahoo sends for a US share; the tests below change one at a time.)
const nvda = { symbol: 'NVDA', currency: 'USD', exchangeName: 'NMS', exchangeTimezoneName: 'America/New_York', instrumentType: 'EQUITY', hasPrePostMarketData: true, range: '1d', regularMarketPrice: 123.28, previousClose: 119.22, fulldayPrice: 127.22, regularMarketTime: 1797454800 }
const extNow = Date.parse('2026-12-17T01:00:00Z') // a fixed "now" so two quotes can be compared whole
const nvdaQuote = (over = {}) => normaliseChart(chart({ ...nvda, ...over }), 'NVDA', extNow).quote
const hasExt = (q) => 'ext' in q || Object.hasOwn(q, 'ext') || JSON.stringify(q).includes('"ext"')

test('US share after hours: quote.ext is {price, change, changePct} measured from the regular price', () => {
  const { quote } = normaliseChart(chart(nvda), 'NVDA', extNow)
  assert.deepEqual(quote.ext, { price: 127.22, change: 3.94, changePct: 3.196 })
})

test('quote.ext is kept apart: price, prevClose, change, changePct and asOf are the same with and without fulldayPrice', () => {
  const withExt = nvdaQuote()
  const { fulldayPrice, ...noFullday } = nvda
  const without = normaliseChart(chart(noFullday), 'NVDA', extNow).quote
  assert.ok(withExt.ext)
  assert.equal(hasExt(without), false)
  for (const k of ['price', 'prevClose', 'change', 'changePct', 'asOf']) assert.equal(withExt[k], without[k], k)
  // and the real numbers, worked by hand: price is the 4pm close; 123.28 − 119.22 = 4.06; 4.06 ÷ 119.22 = 3.4055%
  assert.equal(withExt.price, 123.28)
  assert.equal(withExt.prevClose, 119.22)
  assert.equal(withExt.change, 4.06)
  assert.equal(withExt.changePct, 3.4055)
  assert.equal(withExt.asOf, '2026-12-16T21:00:00.000Z')
  // nothing else on the quote changes either
  const { ext, ...rest } = withExt
  assert.deepEqual(rest, without)
})

test('quote.ext: ETFs count, and a price below the regular price is a negative move', () => {
  const { ext } = nvdaQuote({ symbol: 'SPY', instrumentType: 'ETF', regularMarketPrice: 500, previousClose: 498, fulldayPrice: 495 }) // round made-up numbers: 495 − 500 = −5; −5 ÷ 500 = −1%
  assert.deepEqual(ext, { price: 495, change: -5, changePct: -1 })
})

test('quote.ext is left out (the key is absent, not null) for anything that is not a US share or ETF with a newer price', () => {
  const absent = {
    'ASX share (Sydney time, no extended hours)': { symbol: 'BHP.AX', exchangeName: 'ASX', exchangeTimezoneName: 'Australia/Sydney', hasPrePostMarketData: false, fulldayPrice: 55 },
    'ASX share even if Yahoo said it has pre/post data': { symbol: 'BHP.AX', exchangeName: 'ASX', exchangeTimezoneName: 'Australia/Sydney', fulldayPrice: 55 },
    'index': { symbol: '^NDX', instrumentType: 'INDEX' },
    'cryptocurrency': { symbol: 'BTC-USD', instrumentType: 'CRYPTOCURRENCY' },
    'currency pair': { symbol: 'AUDUSD=X', instrumentType: 'CURRENCY' },
    'managed fund': { symbol: 'VFINX', instrumentType: 'MUTUALFUND' },
    'future': { symbol: 'GC=F', instrumentType: 'FUTURE' },
    'no instrument type': { instrumentType: undefined },
    'no pre/post data flag': { hasPrePostMarketData: undefined },
    'pre/post data false': { hasPrePostMarketData: false },
    'no exchange time zone': { exchangeTimezoneName: undefined },
    'another time zone': { exchangeTimezoneName: 'America/Chicago' },
    'fulldayPrice missing': { fulldayPrice: undefined },
    'fulldayPrice null': { fulldayPrice: null },
    'fulldayPrice zero': { fulldayPrice: 0 },
    'fulldayPrice negative': { fulldayPrice: -127.22 },
    'fulldayPrice NaN': { fulldayPrice: NaN },
    'fulldayPrice Infinity': { fulldayPrice: Infinity },
    'fulldayPrice equal to the regular price (nothing newer)': { fulldayPrice: 123.28 },
    'gap over 60% up (123.28 → 198.49 is +61%)': { fulldayPrice: 198.49 },
    'gap over 60% down (123.28 → 48.08 is −61%)': { fulldayPrice: 48.08 },
  }
  for (const [what, over] of Object.entries(absent)) {
    const q = nvdaQuote(over)
    assert.equal(hasExt(q), false, what)
    assert.equal(q.price, 123.28, `${what}: the regular price is untouched`)
  }
})

test('quote.ext: a gap of exactly 60% is kept, anything over is dropped (both ways)', () => {
  // regular price 100, so the percentage is just the difference; made-up round numbers
  const at = (p) => nvdaQuote({ regularMarketPrice: 100, previousClose: 99, fulldayPrice: p }).ext
  assert.deepEqual(at(160), { price: 160, change: 60, changePct: 60 })
  assert.equal(at(160.01), undefined)
  assert.deepEqual(at(40), { price: 40, change: -60, changePct: -60 })
  assert.equal(at(39.99), undefined)
})

test('quote.ext is part of the proxy answer: it survives the JSON the app receives, and is not there when absent', () => {
  const json = JSON.parse(JSON.stringify(nvdaQuote()))
  assert.deepEqual(json.ext, { price: 127.22, change: 3.94, changePct: 3.196 })
  assert.equal('ext' in JSON.parse(JSON.stringify(nvdaQuote({ fulldayPrice: 123.28 }))), false)
})

test('history inside set dates: the dates go to Yahoo, and "not listed yet" is an empty answer, not an error', async () => {
  const real = globalThis.fetch
  const asked = []
  clearCache()
  globalThis.fetch = async (url) => {
    asked.push(String(url))
    if (String(url).includes('PLTR')) return Response.json({ chart: { result: null, error: { code: 'Bad Request', description: "Data doesn't exist for startDate = 1, endDate = 2" } } }, { status: 400 })
    if (String(url).includes('FAIL')) return new Response('oops', { status: 400 })
    return Response.json({ chart: { result: [{ meta: { symbol: 'BHP.AX', currency: 'AUD', exchangeTimezoneName: 'Australia/Sydney' }, timestamp: [1582070400], indicators: { adjclose: [{ adjclose: [30.5] }] } }] } })
  }
  const get = async (q) => {
    const res = await handle(new Request(`http://x/api/${q}`))
    return { status: res.status, body: await res.json() }
  }
  try {
    const dates = 'from=2020-02-19&to=2020-03-23'
    const full = await get(`history?s=BHP.AX&${dates}`)
    assert.deepEqual(full.body.days, [['2020-02-19', 30.5]])
    assert.deepEqual(full.body.window, { from: '2020-02-19', to: '2020-03-23' })
    assert.match(asked[0], /period1=1581206400&period2=1585008000&interval=1d/)
    const young = await get(`history?s=PLTR&${dates}`)
    assert.equal(young.status, 200)
    assert.deepEqual([young.body.days, young.body.currency], [[], null])
    assert.equal((await get(`history?s=FAIL&${dates}`)).status, 502)
    for (const bad of ['from=2020-02-19', 'to=2020-03-23', 'from=2020-03-23&to=2020-02-19', 'from=1980-01-01&to=1981-01-01', 'from=2007-01-01&to=2026-01-01', 'from=x&to=y']) assert.equal((await get(`history?s=BHP.AX&${bad}`)).status, 400, bad)
    assert.equal(asked.length, 3)
  } finally {
    globalThis.fetch = real
  }
})

test('exchange rates can stop at an end date', async () => {
  const real = globalThis.fetch
  let url
  clearCache()
  globalThis.fetch = async (u) => ((url = String(u)), Response.json({ rates: { '2020-02-19': { AUD: 1.5 } } }))
  try {
    const res = await handle(new Request('http://x/api/fxseries?base=USD&to=AUD&from=2020-01-30&end=2020-03-23'))
    assert.equal(res.status, 200)
    assert.match(url, /2020-01-30\.\.2020-03-23\?base=USD&symbols=AUD/)
    assert.equal((await handle(new Request('http://x/api/fxseries?base=USD&to=AUD&from=2020-01-30&end=soon'))).status, 400)
  } finally {
    globalThis.fetch = real
  }
})

test('results days: only 8-K item 2.02, in New York time, one per quarter', async () => {
  const { resultsReports } = await import('../api/_lib/proxy.js')
  const filings = {
    form: ['8-K', '8-K', '10-Q', '8-K', '8-K/A', '8-K'],
    items: ['2.02,9.01', '5.02', '', '12.02', '2.02', '2.02'],
    acceptanceDateTime: ['2026-07-30T20:30:28.000Z', '2026-07-01T12:00:00.000Z', '2026-07-31T10:00:00.000Z', '2026-05-01T10:00:00.000Z', '2026-04-02T10:00:00.000Z', '2026-01-29T12:05:00.000Z'],
  }
  assert.deepEqual(resultsReports(filings), [{ date: '2026-07-30', time: '16:30' }, { date: '2026-01-29', time: '07:05' }])
})

test('/sec/results reads older pages until it has enough, and keeps one report per results', async (t) => {
  const page = (times) => ({ form: times.map(() => '8-K'), items: times.map(() => '2.02'), acceptanceDateTime: times })
  const asked = []
  const real = globalThis.fetch
  t.after(() => (globalThis.fetch = real))
  globalThis.fetch = async (url) => {
    asked.push(String(url).split('/').at(-1))
    const body = String(url).endsWith('submissions-001.json')
      ? page(['2025-10-30T20:30:00.000Z'])
      : { filings: { recent: page(['2026-04-30T20:30:00.000Z', '2026-05-02T20:30:00.000Z', '2026-01-29T21:30:00.000Z']), files: [{ name: 'CIK0000320193-submissions-001.json', filingTo: '2025-12-31' }, { name: '../evil.json', filingTo: '2026' }] } }
    return new Response(JSON.stringify(body), { status: 200 })
  }
  const r = await handle(new Request('http://x/api/sec/results?ticker=AAPL'))
  const j = await r.json()
  assert.equal(r.status, 200)
  assert.deepEqual(j.reports.map((x) => x.date), ['2026-04-30', '2026-01-29', '2025-10-30'])
  assert.deepEqual(asked, ['CIK0000320193.json', 'CIK0000320193-submissions-001.json'])
  assert.equal((await handle(new Request('http://x/api/sec/results?ticker=1;2'))).status, 400)
})
