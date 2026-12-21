// House PTR reader: three real Nancy Pelosi reports (PDFs saved in tests/fixtures/ptr, downloaded
// from disclosures-clerk.house.gov), a scanned/no-text report, strict input checks and the route.
// The expected trades below were checked by reading each PDF's text by hand. No live calls.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readPtr, handlePtr, validatePtr, ptrUrl, clearPtrCache, MAX_BYTES } from '../api/_lib/ptr.js'
import { handleApi } from '../api/_lib/router.js'
import { parsePtr, parseAmount, parseAsset, usDate } from '../api/_lib/houseTrades.js'

const pdf = (name) => new Uint8Array(readFileSync(new URL(`./fixtures/ptr/${name}`, import.meta.url)))
// [ticker, asset type, owner, type, trade date, notified, min, max]
const row = (t) => [t.ticker, t.assetType, t.owner, t.type, t.date, t.notified, t.amount?.min, t.amount?.max]

test('PTR 20026590 (Jan 2025, two pages): 9 trades, options and shares, a trade split across the page break', async () => {
  const r = await readPtr(pdf('2025_20026590.pdf'))
  assert.equal(r.scanned, false)
  assert.equal(r.filingId, '20026590')
  assert.equal(r.member, 'Hon. Nancy Pelosi')
  assert.deepEqual(r.trades.map(row), [
    ['GOOGL', 'OP', 'SP', 'buy', '2025-01-14', '2025-01-14', 250001, 500000],
    ['AMZN', 'OP', 'SP', 'buy', '2025-01-14', '2025-01-14', 250001, 500000],
    ['AAPL', 'ST', 'SP', 'partial_sell', '2024-12-31', '2024-12-31', 5000001, 25000000],
    ['NVDA', 'ST', 'SP', 'partial_sell', '2024-12-31', '2024-12-31', 1000001, 5000000],
    ['NVDA', 'ST', 'SP', 'buy', '2024-12-20', '2024-12-20', 500001, 1000000],
    ['NVDA', 'OP', 'SP', 'buy', '2025-01-14', '2025-01-14', 250001, 500000],
    ['PANW', 'ST', 'SP', 'buy', '2024-12-20', '2024-12-20', 1000001, 5000000],
    ['TEM', 'OP', 'SP', 'buy', '2025-01-14', '2025-01-14', 50001, 100000],
    ['VST', 'OP', 'SP', 'buy', '2025-01-14', '2025-01-14', 500001, 1000000],
  ])
  const [goog, , aapl, , nvdaEx, nvdaCall, panw] = r.trades
  assert.equal(goog.asset, 'Alphabet Inc. - Class A Common Stock') // name wrapped over two lines
  assert.equal(goog.description, 'Purchased 50 call options with a strike price of $150 and an expiration date of 1/16/26.')
  assert.equal(goog.filingStatus, 'New')
  assert.equal(aapl.typeCode, 'S (partial)')
  assert.equal(aapl.amountText, '$5,000,001 - $25,000,000')
  assert.equal(aapl.description, 'Sold 31,600 shares.')
  assert.equal(nvdaEx.description, 'Exercised 500 call options purchased 11/22/23 (50,000 shares) at a strike price of $12 with an expiration date of 12/20/24.') // wrapped
  // the description of this trade starts on page 2
  assert.equal(nvdaCall.description, 'Purchased 50 call options with a strike price of $80 and an expiration date of 1/16/26.')
  assert.equal(panw.description, 'Exercised 140 call options purchased 2/12/24 & 2/21/24 (14,000 shares) at a strike price of $100 with an expiration date of 12/20/24.')
})

test('PTR 20030630 (Jul 2025): a stock option exercise, then a mutual fund sale with location and comments, no ticker', async () => {
  const r = await readPtr(pdf('2025_20030630.pdf'))
  assert.equal(r.filingId, '20030630')
  assert.deepEqual(r.trades.map(row), [
    ['AVGO', 'ST', 'SP', 'buy', '2025-06-20', '2025-06-20', 1000001, 5000000],
    [null, 'OT', 'SP', 'sell', '2025-06-20', '2025-06-20', 15001, 50000],
  ])
  const fund = r.trades[1]
  assert.equal(fund.asset, 'Matthews International Mutual Fund')
  assert.equal(fund.ticker, null) // the report prints none: never guessed
  assert.equal(fund.amountText, '$15,001 - $50,000')
  assert.equal(fund.location, 'US')
  assert.equal(fund.description, 'Sale of 2,822 units.')
  assert.equal(fund.comments, 'Loss of $28,948 on sale.')
})

test('PTR 20025368 (Jul 2024): four trades with buys, a full sale and a partial sale', async () => {
  const r = await readPtr(pdf('2024_20025368.pdf'))
  assert.equal(r.filingId, '20025368')
  assert.deepEqual(r.trades.map(row), [
    ['AVGO', 'OP', 'SP', 'buy', '2024-06-24', '2024-06-24', 1000001, 5000000],
    ['NVDA', 'ST', 'SP', 'buy', '2024-06-26', '2024-06-26', 1000001, 5000000],
    ['TSLA', 'ST', 'SP', 'sell', '2024-06-24', '2024-06-24', 250001, 500000],
    ['V', 'ST', 'SP', 'partial_sell', '2024-07-01', '2024-07-01', 500001, 1000000],
  ])
  assert.deepEqual(r.trades.map((t) => t.description), [
    'Purchased 20 call options with a strike price of $800 and an expiration date of 6/20/25.',
    'Purchased 10,000 shares.',
    'Sold 2,500 shares.',
    'Sold 2,000 shares.',
  ])
})

/** A valid one-page PDF with no text at all: what a scanned paper report looks like to a text reader. */
function blankPdf() {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>']
  let out = '%PDF-1.4\n'
  const offs = []
  objs.forEach((o, i) => {
    offs.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(out)
}

test('a report with no text layer (scanned paper) is flagged scanned with no trades', async () => {
  const r = await readPtr(blankPdf())
  assert.equal(r.scanned, true)
  assert.deepEqual(r.trades, [])
  assert.deepEqual(parsePtr([[], []]), { trades: [], scanned: true, filingId: null, member: null })
})

test('an unreadable field is null, never guessed; a blank owner is the filer', () => {
  const item = (x, y, s) => ({ x, y, s })
  const page = [
    item(65, 503, 'Owner'), item(104, 503, 'Asset'), item(261, 503, 'Transaction'), item(325, 503, 'Date'), item(380, 503, 'Notification'), item(445, 503, 'Amount'),
    // no owner, odd type, bad date, unknown amount wording
    item(104, 459, 'Acme Corp (ACME) [ST]'), item(261, 459, 'X'), item(325, 459, '13/45/2025'), item(380, 459, '01/02/2025'), item(445, 459, 'Over $1,000,000'),
    item(25, 400, '* For the complete list of asset type abbreviations, see the House site.'),
  ]
  // the row is found by its date columns; the bad trade date makes it unreadable, so the notification date anchors it
  const { trades } = parsePtr([page])
  assert.equal(trades.length, 1)
  const t = trades[0]
  assert.equal(t.owner, 'self')
  assert.equal(t.ticker, 'ACME')
  assert.equal(t.type, null)
  assert.equal(t.typeCode, 'X')
  assert.equal(t.date, null)
  assert.equal(t.notified, '2025-01-02')
  assert.deepEqual(t.amount, { min: 1000000, max: null })
})

test('amounts, assets and dates', () => {
  assert.deepEqual(parseAmount('$1,001 - $15,000'), { min: 1001, max: 15000 })
  assert.deepEqual(parseAmount('$50,000,001  -  $50,000,000'), null) // reversed range is not trusted
  assert.equal(parseAmount('about $5'), null)
  assert.equal(parseAmount(null), null)
  assert.deepEqual(parseAsset('Apple Inc. - Common Stock (AAPL) [ST]'), { name: 'Apple Inc. - Common Stock', ticker: 'AAPL', assetType: 'ST' })
  assert.deepEqual(parseAsset('US Treasury Bill [GS]'), { name: 'US Treasury Bill', ticker: null, assetType: 'GS' })
  assert.deepEqual(parseAsset('Berkshire Hathaway Inc. Class B (BRK.B) [ST]').ticker, 'BRK.B')
  assert.equal(parseAsset('Ameriprise Financial , Inc . Common Stock (AMP) [ST]').name, 'Ameriprise Financial, Inc. Common Stock')
  assert.equal(usDate('05/08/2023'), '2023-05-08')
  assert.equal(usDate('2023-05-08'), null)
  assert.equal(usDate('13/01/2023'), null)
})

// ---------- the route: strict input, fixed URL ----------

test('only a real year and an 7–9 digit document number get through', () => {
  const now = new Date('2026-11-27T00:00:00Z')
  assert.deepEqual(validatePtr('2025', '20026590', now), { year: 2025, doc: '20026590' })
  assert.deepEqual(validatePtr('2027', '200265901', now), { year: 2027, doc: '200265901' }) // current year + 1 allowed
  assert.deepEqual(validatePtr('2026', '9116437', now), { year: 2026, doc: '9116437' }) // paper reports have 7 digits
  for (const [y, d] of [
    ['2007', '20026590'], ['2028', '20026590'], ['25', '20026590'], ['2025/../2024', '20026590'], ['', '20026590'], [null, '20026590'],
    ['2025', '200265'], ['2025', '2002659012'], ['2025', '20026590x'], ['2025', '../../etc/passwd'], ['2025', '20026590/../1'], ['2025', '20026590.pdf'], ['2025', '2002 6590'], ['2025', ''], ['2025', null],
    ['2025', '１２３４５６７８'], // full-width digits
  ])
    assert.ok(validatePtr(y, d, now).error, `${y} ${d}`)
})

const get = (qs) => new Request(`http://localhost/api/house/ptr?${qs}`)

test('the route rejects bad input before any fetch, and only ever asks for the Clerk PTR URL', async () => {
  clearPtrCache()
  const asked = []
  const fetchPdf = async (url) => (asked.push(url), pdf('2025_20030630.pdf'))
  for (const qs of ['year=2025&doc=../../x', 'year=../2024&doc=20030630', 'year=2025&doc=abcdefgh', 'doc=20030630', 'year=2025', 'year=2025&doc=20030630/../..']) {
    const res = await handlePtr(get(qs), { fetchPdf })
    assert.equal(res.status, 400, qs)
  }
  assert.deepEqual(asked, [])
  // other hosts / URLs smuggled in as extra parameters are ignored: the URL is built from year + doc alone
  const ok = await handlePtr(get('year=2025&doc=20030630&url=https://evil.example/x.pdf&host=evil.example'), { fetchPdf })
  assert.equal(ok.status, 200)
  assert.deepEqual(asked, ['https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2025/20030630.pdf'])
  assert.equal(ptrUrl(2025, '20030630'), asked[0])
  assert.equal((await handlePtr(new Request('http://localhost/api/house/ptr?year=2025&doc=20030630', { method: 'POST' }), { fetchPdf })).status, 405)
})

test('a good answer: trades, source link, fetched time, cached a day; the same report is not downloaded twice', async () => {
  clearPtrCache()
  let calls = 0
  const fetchPdf = async () => (calls++, pdf('2025_20030630.pdf'))
  const res = await handlePtr(get('year=2025&doc=20030630'), { fetchPdf, now: () => new Date('2026-11-27T01:02:03Z') })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('cache-control'), /s-maxage=86400/)
  const j = await res.json()
  assert.equal(j.doc, '20030630')
  assert.equal(j.year, 2025)
  assert.equal(j.scanned, false)
  assert.equal(j.source, 'https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2025/20030630.pdf')
  assert.equal(j.fetched, '2026-11-27T01:02:03.000Z')
  assert.equal(j.trades.length, 2)
  const again = await handlePtr(get('year=2025&doc=20030630'), { fetchPdf })
  assert.equal((await again.json()).fetched, j.fetched)
  assert.equal(calls, 1)
})

test('a scanned report answers scanned:true; a broken or missing file is an error, not an empty list', async () => {
  clearPtrCache()
  const scanned = await (await handlePtr(get('year=2025&doc=80012345'), { fetchPdf: async () => blankPdf() })).json()
  assert.equal(scanned.scanned, true)
  assert.deepEqual(scanned.trades, [])
  const junk = await handlePtr(get('year=2025&doc=20099999'), { fetchPdf: async () => new TextEncoder().encode('%PDF-1.4 not really') })
  assert.equal(junk.status, 502)
  assert.match((await junk.json()).error, /could not read/)
})

test('the real download path: no redirects, size cap, 404 passes through (stubbed fetch)', async () => {
  clearPtrCache()
  const real = globalThis.fetch
  try {
    const seen = []
    globalThis.fetch = async (url, init) => {
      seen.push([String(url), init.redirect])
      if (String(url).endsWith('/20000001.pdf')) return new Response('', { status: 404 })
      if (String(url).endsWith('/20000002.pdf')) return new Response('', { status: 302, headers: { Location: 'https://evil.example/' } })
      if (String(url).endsWith('/20000003.pdf')) return new Response('x', { headers: { 'content-length': String(MAX_BYTES + 1) } })
      if (String(url).endsWith('/20000004.pdf')) return new Response(new Uint8Array(MAX_BYTES + 10)) // no length header: counted while streaming
      return new Response(pdf('2025_20030630.pdf'))
    }
    assert.equal((await handlePtr(get('year=2025&doc=20000001'))).status, 404)
    assert.equal((await handlePtr(get('year=2025&doc=20000002'))).status, 502)
    assert.equal((await handlePtr(get('year=2025&doc=20000003'))).status, 413)
    assert.equal((await handlePtr(get('year=2025&doc=20000004'))).status, 413)
    assert.equal((await handlePtr(get('year=2025&doc=20000005'))).status, 200)
    assert.ok(seen.every(([u, redirect]) => u.startsWith('https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2025/') && redirect === 'manual'))
  } finally {
    globalThis.fetch = real
  }
})

test('the shared /api router sends the PDF route to the reader and everything else to the price proxy', async () => {
  assert.equal((await handleApi(new Request('http://localhost/api/house/ptr?year=1999&doc=1'))).status, 400)
  const other = await handleApi(new Request('http://localhost/api/nope'))
  assert.equal(other.status, 404)
  assert.equal((await other.json()).error, 'unknown route')
})
