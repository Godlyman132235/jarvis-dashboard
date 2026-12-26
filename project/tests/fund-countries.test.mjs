// Which countries a fund invests in: the three companies' own files, cut down and made up. No live calls.
import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { countryCode, readBetashares, readIshares, readVanguard, splitOf } from '../api/_lib/fundCountries.js'
import { clearCache, handle } from '../api/_lib/proxy.js'

const vRow = (countryCode, fundMktPercent, holdingStatCode = 'FTCTYATPCS', date = '2026-11-30') => ({ date, countryCode, countryName: 'x', fundMktPercent, holdingStatCode })
const vanguard = (rows) => ({ data: [{ marketAllocation: rows }] })
const beta = (rows, { code = 'NDQ', head = 'Ticker,Name,Asset Class,Sector,Country,Currency,Weight (%),Shares/Units (#)' } = {}) =>
  ['\uFEFFBetashares Portfolio Holdings,', ',', 'Fund Name,Some Fund', `Fund ASX Code,${code}`, 'Date,2026-12-24', ',', head, ...rows, '""'].join('\r\n')
const ishares = (rows, code = 'IVV') => `<html><title>iShares Some ETF | ${code} | -</title><p>as of 01-Jan-2020</p><script>var subTabsCountriesDataTable =[${rows.map(([n, v]) => `{"name": "${n}","value": "${v}","rank" : 0,}`).join(',')} ];</script><div> as of 24-Dec-2026 </div>`

test('country names become codes; "Other", cash and groups of countries never do', () => {
  assert.deepEqual(['Germany', 'Korea (South)', 'South Korea', 'Britain', 'United Kingdom', 'Hong Kong', 'Taiwan', 'Turkey'].map(countryCode), ['DE', 'KR', 'KR', 'GB', 'GB', 'HK', 'TW', 'TR'])
  for (const n of ['Other', 'Cash and/or Derivatives', 'Supranational', 'European Union', '', null]) assert.equal(countryCode(n), null, String(n))
})

test('a split always adds up to the whole fund', () => {
  assert.deepEqual(splitOf([['US', 60], ['JP', 30], ['US', 5], [null, 5]]), { countries: [{ code: 'US', pct: 65 }, { code: 'JP', pct: 30 }], rest: 5 })
  const over = splitOf([['US', 81], ['JP', 20]]) // rounding in the source: 101%
  assert.ok(Math.abs(over.countries.reduce((s, c) => s + c.pct, over.rest) - 100) < 0.001)
  assert.equal(splitOf([['US', 30], [null, 70]]), null, 'mostly unnamed')
  assert.equal(splitOf([['US', 230], [null, -130]]), null, 'borrowed money')
  assert.equal(splitOf([['US', 100], ['JP', -5]]), null, 'a bet against a country')
  assert.equal(splitOf([['US', NaN]]), null)
})

test('Vanguard: one whole table, never two mixed; "Other" stays unnamed', () => {
  const rows = [vRow('US', 70), vRow('JP', 28), vRow('OT', 2), vRow('US', 71, 'MSCTYATPCS'), vRow('JP', 29, 'MSCTYATPCS'), vRow(null, 100, 'SASTTYPPC')]
  assert.deepEqual(readVanguard(vanguard(rows)), { countries: [{ code: 'US', pct: 70 }, { code: 'JP', pct: 28 }], rest: 2, date: '2026-11-30' })
  assert.deepEqual(readVanguard(vanguard([vRow('US', 40), vRow('US', 100, 'MSCTYATPCS')])).countries, [{ code: 'US', pct: 100 }], 'half a table is skipped')
  // a bond fund: SP is Vanguard's own code for bodies like the World Bank, not a country; Curaçao is one, however it is spelt
  const bonds = readVanguard(vanguard([vRow('AU', 88, 'CNTRYATPCB'), { ...vRow('SP', 9, 'CNTRYATPCB'), countryName: 'Supranational' }, { ...vRow('CW', 1, 'CNTRYATPCB'), countryName: 'Curacao' }, vRow('OT', 2, 'CNTRYATPCB')]))
  assert.deepEqual(bonds, { countries: [{ code: 'AU', pct: 88 }, { code: 'CW', pct: 1 }], rest: 11, date: '2026-11-30' })
  assert.equal(readVanguard(vanguard([])), null) // a fund of funds
  assert.equal(readVanguard({}), null)
})

test('Betashares: adds up its companies by country; another fund’s file or a fund of funds is refused', () => {
  const rows = ['AAPL UW,"APPLE, INC",Equities,Tech,United States,USD,60.5,"1,000"', '7203 JT,TOYOTA,Equities,Cars,Japan,JPY,39,5', 'AUD,CASH,Cash,,,AUD,0.5,5']
  assert.deepEqual(readBetashares(beta(rows), 'NDQ'), { countries: [{ code: 'US', pct: 60.5 }, { code: 'JP', pct: 39 }], rest: 0.5, date: '2026-12-24' })
  assert.equal(readBetashares(beta(rows), 'A200'), null)
  assert.equal(readBetashares(beta(['IVV UP,ISHARES S&P 500,Equities,,,USD,100,5']), 'NDQ'), null, 'no country given for the fund inside')
  assert.equal(readBetashares(beta(['VTI UP,VANGUARD,USD,100'], { head: 'Ticker,Name,Currency,Weight (%)' }), 'NDQ'), null)
})

test('iShares: the country table and the date beside it, only from the page with that ASX code', () => {
  const html = ishares([['United States', '99.83'], ['Cash and/or Derivatives', '0.17']])
  assert.deepEqual(readIshares(html, 'IVV'), { countries: [{ code: 'US', pct: 99.83 }], rest: 0.17, date: '2026-12-24' })
  assert.equal(readIshares(html, 'IVE'), null)
  assert.equal(readIshares(ishares([]), 'IVV'), null)
})

const real = globalThis.fetch
afterEach(() => { globalThis.fetch = real; clearCache() })
const ask = async (s) => { const r = await handle(new Request(`http://x/api/fund/countries?s=${s}`)); return { status: r.status, body: await r.json(), age: r.headers.get('cache-control') } }

test('route: an ASX-listed S&P 500 ETF is found by its code and is all US', async () => {
  const asked = []
  globalThis.fetch = async (url) => {
    asked.push(String(url))
    if (/funds\/etf/.test(url)) return Response.json({ data: [{ productType: 'etf', portId: '1', tradingSymbols: { TICKER: 'VGS' } }] })
    if (/betashares/.test(url)) return new Response('no', { status: 404 })
    if (/autoComplete/.test(url)) return Response.json([{ label: 'iShares Other ETF', id: 'https://www.blackrock.com/au/products/11/', category: 'productAutocomplete' }, { label: 'iShares S&P 500 ETF', id: 'https://www.blackrock.com/au/products/22/', category: 'productAutocomplete' }])
    return new Response(/products\/22\/ishares-s-p-500-etf$/.test(url) ? ishares([['United States', '100']]) : ishares([['Japan', '100']], 'OTH'))
  }
  const r = await ask('ivv.ax')
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, { symbol: 'IVV.AX', countries: [{ code: 'US', pct: 100 }], rest: 0, date: '2026-12-24', source: 'iShares Australia (BlackRock)', url: 'https://www.blackrock.com/au/products/22/ishares-s-p-500-etf' })
  assert.match(r.age, /max-age=43200/)
  const n = asked.length
  await ask('IVV.AX')
  assert.equal(asked.length, n, 'kept for half a day')
})

test('route: not found, no table and a site that is down are three different answers; only the last is asked again', async () => {
  let n = 0
  let down = true
  globalThis.fetch = async (url) => {
    n++
    if (/funds\/etf/.test(url)) return Response.json({ data: [{ productType: 'etf', portId: '8221', tradingSymbols: { TICKER: 'VDHG' } }] })
    if (/8221/.test(url)) return Response.json(vanguard([]))
    if (/betashares/.test(url)) return down ? new Response('', { status: 503 }) : new Response('', { status: 404 })
    return Response.json([])
  }
  assert.deepEqual(await ask('VDHG.AX').then((r) => [r.status, r.body.error]), [404, 'Vanguard Australia gives no usable country figures for this fund'])
  assert.deepEqual(await ask('STW.AX').then((r) => [r.status, r.body.error]), [502, 'Betashares did not answer just now'])
  down = false
  assert.match((await ask('STW.AX')).body.error, /^not one of the funds/)
  const before = n
  await ask('STW.AX')
  assert.equal(n, before)
  assert.match((await ask('SPY')).body.error, /only funds listed in Australia/)
  assert.equal(n, before, 'nobody is asked about a US listing')
  assert.equal((await ask('a%20b')).status, 400)
})
