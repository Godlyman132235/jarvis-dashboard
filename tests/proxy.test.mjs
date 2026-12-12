// Price/filings proxy: fixed fixtures, no live calls.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normaliseChart, normaliseDividends, normaliseFormD, parseForm4, slimFilings, handle, clearCache } from '../api/_lib/proxy.js'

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
