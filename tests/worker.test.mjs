// Price/filings proxy: fixed fixtures, no live calls.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normaliseChart, parseForm4, slimFilings, handle, clearCache } from '../worker/src/proxy.js'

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
