import { shortAmount } from './insiders'
import { describe, expect, it } from 'vitest'
import {
  accOf, cleanTicker, companyRows, filterRows, groupCounts, groupLines, mergeCompany, politicianRows, secUrl, stockRows,
  type CompanyTrade, type Filter, type LiveRow, type PoliticianReport, type PoliticianTrade, type Row,
} from './insiders'

// ---------- fixtures ----------

const trade = (o: Partial<CompanyTrade> = {}): CompanyTrade => ({
  acc: '0000000001-26-000001', cik: 320193, ticker: 'AAPL', company: 'Apple Inc.', who: 'Doe Jane', role: 'CEO', group: 'ceo',
  side: 'buy', date: '2026-11-20', filed: '2026-11-24', shares: 100, price: 10, value: 1000, ...o,
})

const row = (o: Partial<Row> = {}): Row => ({
  key: 'k', group: 'ceo', who: 'Jane Doe', role: 'CEO', ticker: 'AAPL', cik: 320193, company: 'Apple Inc.', side: 'buy', what: 'Buy',
  date: '2026-11-20', filed: '2026-11-24', shares: 100, price: 10, value: 1000, amount: null, size: 1000, after: null, note: null, url: 'u', ...o,
})

const pTrade = (o: Partial<PoliticianTrade> = {}): PoliticianTrade => ({
  ticker: 'AAPL', cik: 320193, asset: 'Apple Inc.', kind: 'ST', type: 'buy', date: '2026-11-10', min: 1001, max: 15000, owner: 'self', note: null, amended: false, ...o,
})

const report = (trades: PoliticianTrade[], o: Partial<PoliticianReport> = {}): PoliticianReport => ({
  doc: '20036875', year: 2026, filed: '2026-11-24', name: 'Hon. Kevin Hern', district: 'OK01', scanned: false, trades, ...o,
})

const live = (o: Partial<LiveRow> = {}): LiveRow => ({
  owner: 'Doe Jane', role: 'CFO', group: 'exec', date: '2026-11-24', code: 'S', acquired: false, shares: 100, price: 10, after: 900, filed: '2026-11-25',
  url: 'https://www.sec.gov/Archives/edgar/data/320193/000169684126000022/form4.xml', ...o,
})

const ALL: Filter = { group: 'all', side: 'all', q: '', only: null }

// ---------- cleanTicker ----------

describe('cleanTicker', () => {
  it('drops exchange prefixes', () => {
    expect(cleanTicker('NASDAQ: AAPL')).toBe('AAPL')
    expect(cleanTicker('NYSE: IBM')).toBe('IBM')
    expect(cleanTicker('NYSE American: XYZ')).toBe('XYZ')
    expect(cleanTicker('OTCQB: ABCD')).toBe('ABCD')
  })
  it('one spelling for share classes: BRK.B and "NYSE: BRK.B" are BRK-B', () => {
    expect(cleanTicker('BRK.B')).toBe('BRK-B')
    expect(cleanTicker('NYSE: BRK.B')).toBe('BRK-B')
    expect(cleanTicker('BRK-B')).toBe('BRK-B')
  })
  it('a list of tickers keeps the first', () => {
    expect(cleanTicker('GOOG, GOOGL')).toBe('GOOG')
  })
  it('upper-cases and trims', () => {
    expect(cleanTicker('  aapl ')).toBe('AAPL')
  })
  // BUG (low): a market sub-name before the colon is not stripped, so the exchange name itself comes back as the ticker
  it('an exchange name is never returned as the ticker ("NASDAQ GS: ABC", "NYSE MKT: ABC")', () => {
    expect(cleanTicker('NASDAQ GS: ABC')).toBe('ABC')
    expect(cleanTicker('NYSE MKT: ABC')).toBe('ABC')
    expect(cleanTicker('NYSE')).toBeNull()
  })
  it('placeholders and empty input give null', () => {
    expect(cleanTicker('NONE')).toBeNull()
    expect(cleanTicker('none')).toBeNull()
    expect(cleanTicker('N/A')).toBeNull()
    expect(cleanTicker('')).toBeNull()
    expect(cleanTicker('   ')).toBeNull()
    expect(cleanTicker(null)).toBeNull()
    expect(cleanTicker(undefined)).toBeNull()
  })
})

// ---------- groupLines ----------

describe('groupLines', () => {
  const d = '2026-11-24'

  it('several lines, same side and day: total shares, weighted average price, total value', () => {
    const out = groupLines([
      { date: d, code: 'P', shares: 100, price: 10 },
      { date: d, code: 'P', shares: 300, price: 20 },
    ])
    expect(out).toEqual([{ side: 'buy', date: d, shares: 400, price: 17.5, value: 7000 }])
  })

  it('a buy and a sale on the same day stay apart', () => {
    const out = groupLines([
      { date: d, code: 'P', shares: 100, price: 10 },
      { date: d, code: 'S', shares: 50, price: 12 },
    ])
    expect(out).toHaveLength(2)
    expect(out.find((t) => t.side === 'buy')).toMatchObject({ shares: 100, value: 1000 })
    expect(out.find((t) => t.side === 'sell')).toMatchObject({ shares: 50, value: 600 })
  })

  it('the same side on different days stays apart', () => {
    const out = groupLines([
      { date: '2026-11-23', code: 'S', shares: 10, price: 5 },
      { date: '2026-11-24', code: 'S', shares: 20, price: 5 },
    ])
    expect(out.map((t) => t.date).sort()).toEqual(['2026-11-23', '2026-11-24'])
  })

  it('awards, tax withholding, gifts and option exercises are not open-market trades', () => {
    const out = groupLines([
      { date: d, code: 'A', shares: 1000, price: 0 },
      { date: d, code: 'F', shares: 300, price: 50 },
      { date: d, code: 'G', shares: 10, price: null },
      { date: d, code: 'M', shares: 500, price: 5 },
      { date: d, code: null, shares: 1, price: 1 },
    ])
    expect(out).toEqual([])
  })

  it('a line with no date cannot be placed on a day, so it is left out', () => {
    expect(groupLines([{ date: null, code: 'P', shares: 100, price: 10 }])).toEqual([])
  })

  it('a missing price gives price null AND value null, never 0 (shares are still known)', () => {
    const [t] = groupLines([{ date: d, code: 'P', shares: 100, price: null }])
    expect(t.shares).toBe(100)
    expect(t.price).toBeNull()
    expect(t.value).toBeNull()
  })

  it('a price of 0 means "see the footnote", so price and value are null, never 0', () => {
    const [t] = groupLines([{ date: d, code: 'S', shares: 100, price: 0 }])
    expect(t.shares).toBe(100)
    expect(t.price).toBeNull()
    expect(t.value).toBeNull()
  })

  it('one unpriced line among priced ones: no value for the day (value needs every line priced)', () => {
    const [t] = groupLines([
      { date: d, code: 'P', shares: 100, price: 10 },
      { date: d, code: 'P', shares: 100, price: null },
    ])
    expect(t.shares).toBe(200)
    expect(t.price).toBeNull()
    expect(t.value).toBeNull()
  })

  it('missing shares gives shares null (and so no value or price)', () => {
    const [t] = groupLines([{ date: d, code: 'P', shares: null, price: 10 }])
    expect(t.shares).toBeNull()
    expect(t.price).toBeNull()
    expect(t.value).toBeNull()
  })

  it('one line without shares among others: total shares unknown, not a partial sum', () => {
    const [t] = groupLines([
      { date: d, code: 'S', shares: 100, price: 10 },
      { date: d, code: 'S', shares: null, price: 10 },
    ])
    expect(t.shares).toBeNull()
    expect(t.value).toBeNull()
  })
})

// ---------- mergeCompany ----------

describe('mergeCompany', () => {
  const FROM = '2026-11-01'

  it('the same report read twice does not double its trades', () => {
    const t = trade({ acc: 'A' })
    expect(mergeCompany([t], [{ trades: [t], amended: false }], FROM)).toHaveLength(1)
    expect(mergeCompany([], [{ trades: [t], amended: false }, { trades: [t], amended: false }], FROM)).toHaveLength(1)
  })

  it('a re-read report replaces its old version', () => {
    const before = trade({ acc: 'A', value: 1000 })
    const after = trade({ acc: 'A', value: 2000 })
    const out = mergeCompany([before], [{ trades: [after], amended: false }], FROM)
    expect(out.map((t) => t.value)).toEqual([2000])
  })

  it('an amended report (4/A) replaces the trade it corrects, even when it comes first in the list', () => {
    const original = trade({ acc: 'ORIG', who: 'Doe Jane', side: 'buy', date: '2026-11-20', value: 1000 })
    const fix = trade({ acc: 'FIX', who: 'Doe Jane', side: 'buy', date: '2026-11-20', value: 1500 })
    // the correction first, the original it corrects second
    const out = mergeCompany([], [{ trades: [fix], amended: true }, { trades: [original], amended: false }], FROM)
    expect(out.map((t) => t.acc)).toEqual(['FIX'])
  })

  it('an amended report also replaces a saved trade from an earlier run', () => {
    const original = trade({ acc: 'ORIG', value: 1000 })
    const fix = trade({ acc: 'FIX', value: 1500 })
    const out = mergeCompany([original], [{ trades: [fix], amended: true }], FROM)
    expect(out.map((t) => t.acc)).toEqual(['FIX'])
  })

  it('an amended report finds the same person whatever the capital letters', () => {
    const original = trade({ acc: 'ORIG', who: 'SMITH JANE A' })
    const fix = trade({ acc: 'FIX', who: 'Smith Jane A' })
    expect(mergeCompany([original], [{ trades: [fix], amended: true }], FROM).map((t) => t.acc)).toEqual(['FIX'])
  })

  it('an amended report leaves other people, other sides, other days and other companies alone', () => {
    const fix = trade({ acc: 'FIX', who: 'Doe Jane', side: 'buy', date: '2026-11-20' })
    const others = [
      trade({ acc: 'P', who: 'Roe Richard' }),
      trade({ acc: 'S', side: 'sell' }),
      trade({ acc: 'D', date: '2026-11-19' }),
      trade({ acc: 'C', cik: 789019 }),
    ]
    const out = mergeCompany(others, [{ trades: [fix], amended: true }], FROM)
    expect(out.map((t) => t.acc).sort()).toEqual(['C', 'D', 'FIX', 'P', 'S'])
  })

  // BUG: the job reads reports in whatever order its 6 workers finish, and mergeCompany lets the LAST correction in the
  // list win. So the older of two corrections can overwrite the newer one. The newest correction (latest filed) should stay.
  it('when a trade is corrected twice, the newest correction stays whatever the order in the list', () => {
    const first = trade({ acc: 'FIX1', filed: '2026-11-25', value: 111 })
    const second = trade({ acc: 'FIX2', filed: '2026-11-26', value: 222 })
    const newestFirst = mergeCompany([], [{ trades: [second], amended: true }, { trades: [first], amended: true }], FROM)
    const oldestFirst = mergeCompany([], [{ trades: [first], amended: true }, { trades: [second], amended: true }], FROM)
    expect(newestFirst.map((t) => t.acc)).toEqual(['FIX2'])
    expect(oldestFirst.map((t) => t.acc)).toEqual(['FIX2'])
  })

  it('two ordinary reports for the same person and day both stay', () => {
    const a = trade({ acc: 'A', value: 1000 })
    const b = trade({ acc: 'B', value: 2000 })
    const out = mergeCompany([], [{ trades: [a], amended: false }, { trades: [b], amended: false }], FROM)
    expect(out.map((t) => t.acc).sort()).toEqual(['A', 'B'])
  })

  it('a report with no trades changes nothing', () => {
    const t = trade({ acc: 'A' })
    expect(mergeCompany([t], [{ trades: [], amended: true }], FROM)).toEqual([t])
  })

  it('old filings drop off (a filing on the first day is kept)', () => {
    const out = mergeCompany(
      [trade({ acc: 'OLD', filed: '2026-10-31' }), trade({ acc: 'EDGE', filed: '2026-11-01' }), trade({ acc: 'NEW', filed: '2026-11-24' })],
      [],
      FROM,
    )
    expect(out.map((t) => t.acc).sort()).toEqual(['EDGE', 'NEW'])
  })

  it('order: newest filed first, then largest value, a missing value counting as smallest', () => {
    const out = mergeCompany(
      [
        trade({ acc: 'OLDBIG', filed: '2026-11-24', value: 9_999_999 }),
        trade({ acc: 'NEWSMALL', filed: '2026-11-25', value: 100 }),
        trade({ acc: 'NEWBIG', filed: '2026-11-25', value: 500 }),
        trade({ acc: 'NEWNONE', filed: '2026-11-25', value: null, price: null }),
      ],
      [],
      FROM,
    )
    expect(out.map((t) => t.acc)).toEqual(['NEWBIG', 'NEWSMALL', 'NEWNONE', 'OLDBIG'])
  })

  it('order is steady when filed day and value tie (by report number)', () => {
    const a = trade({ acc: 'A-1', value: 100 })
    const b = trade({ acc: 'B-2', value: 100 })
    expect(mergeCompany([b, a], [], FROM).map((t) => t.acc)).toEqual(['A-1', 'B-2'])
  })
})

// ---------- politicianRows ----------

describe('politicianRows', () => {
  it('keeps the reported range as text; never turns it into one dollar figure', () => {
    const [r] = politicianRows({ reports: [report([pTrade({ min: 1001, max: 15000 })])] })
    expect(r.amount).toBe('US$1,001 – US$15,000')
    expect(r.value).toBeNull()
    expect(r.shares).toBeNull()
    expect(r.price).toBeNull()
    expect(r.size).toBe(1001) // sorting only: the bottom of the range
  })

  it('an open-ended top range reads "Over ..."', () => {
    const [r] = politicianRows({ reports: [report([pTrade({ min: 1000001, max: null })])] })
    expect(r.amount).toBe('Over US$1,000,001')
    expect(r.value).toBeNull()
  })

  it('an unreadable amount is null (not 0)', () => {
    const [r] = politicianRows({ reports: [report([pTrade({ min: null, max: null })])] })
    expect(r.amount).toBeNull()
    expect(r.value).toBeNull()
  })

  it('drops "Hon." from the name and says it is a politician with the district', () => {
    const [r] = politicianRows({ reports: [report([pTrade()])] })
    expect(r.who).toBe('Kevin Hern')
    expect(r.group).toBe('politician')
    expect(r.role).toBe('US House OK01')
  })

  it('a name without "Hon." is left as it is', () => {
    const [r] = politicianRows({ reports: [report([pTrade()], { name: 'Kevin Hern' })] })
    expect(r.who).toBe('Kevin Hern')
  })

  it('a scanned (picture-only) report gives no rows', () => {
    expect(politicianRows({ reports: [report([], { scanned: true })] })).toEqual([])
  })

  it('no file gives no rows', () => {
    expect(politicianRows(null)).toEqual([])
  })

  it('a trade owned by the spouse shows that in the role; the member alone shows nothing extra', () => {
    const rows = politicianRows({ reports: [report([pTrade({ owner: 'SP' }), pTrade({ owner: 'self' }), pTrade({ owner: 'JT' }), pTrade({ owner: 'DC' })])] })
    expect(rows.map((r) => r.role)).toEqual(['US House OK01 · spouse', 'US House OK01', 'US House OK01 · joint', 'US House OK01 · dep. child'])
  })

  it('options are marked; plain stock is not', () => {
    const [opt, stock] = politicianRows({ reports: [report([pTrade({ kind: 'OP' }), pTrade({ kind: 'ST' })])] })
    expect(opt.what).toBe('Buy (options)')
    expect(stock.what).toBe('Buy')
  })

  it('buy, sell, partial sale, exchange and unreadable type map to sides and words', () => {
    const rows = politicianRows({
      reports: [report([pTrade({ type: 'buy' }), pTrade({ type: 'sell' }), pTrade({ type: 'partial_sell' }), pTrade({ type: 'exchange' }), pTrade({ type: null })])],
    })
    expect(rows.map((r) => r.side)).toEqual(['buy', 'sell', 'sell', 'other', 'other'])
    expect(rows.map((r) => r.what)).toEqual(['Buy', 'Sell', 'Sell (partial)', 'Exchange', 'Type unreadable'])
  })

  it('carries the filing day, the trade day, the stock and a link to the official PDF', () => {
    const [r] = politicianRows({ reports: [report([pTrade({ date: '2026-11-10' })])] })
    expect(r.filed).toBe('2026-11-24')
    expect(r.date).toBe('2026-11-10')
    expect(r.ticker).toBe('AAPL')
    expect(r.cik).toBe(320193)
    expect(r.company).toBe('Apple Inc.')
    expect(r.url).toBe('https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/20036875.pdf')
  })

  it('each trade gets its own key', () => {
    const rows = politicianRows({ reports: [report([pTrade(), pTrade()])] })
    expect(new Set(rows.map((r) => r.key)).size).toBe(2)
  })
})

// ---------- accOf ----------

describe('accOf', () => {
  it('reads the report number out of an SEC link', () => {
    expect(accOf('https://www.sec.gov/Archives/edgar/data/1696841/000169684126000022/x.xml')).toBe('0001696841-26-000022')
  })
  it('works on the index link this app builds', () => {
    expect(accOf(secUrl(1696841, '0001696841-26-000022'))).toBe('0001696841-26-000022')
  })
  it('gives null for a link with no report number', () => {
    expect(accOf('https://example.com/x.xml')).toBeNull()
    expect(accOf('https://www.sec.gov/Archives/edgar/data/1696841/')).toBeNull()
    expect(accOf('')).toBeNull()
  })
})

// ---------- stockRows ----------

describe('stockRows', () => {
  const apple = politicianRows({ reports: [report([pTrade({ ticker: 'AAPL', cik: 320193 })], { doc: '1' })] })
  const microsoft = politicianRows({ reports: [report([pTrade({ ticker: 'MSFT', cik: 789019, asset: 'Microsoft Corp.' })], { doc: '2' })] })
  const googClassC = politicianRows({ reports: [report([pTrade({ ticker: 'GOOG', cik: 1652044, asset: 'Alphabet Inc. Class C' })], { doc: '3' })] })

  it("a politician's trade in a stock shows on that stock, and not on another one", () => {
    const pols = [...apple, ...microsoft]
    const onApple = stockRows({ ticker: 'AAPL', cik: 320193, live: [], company: [], politicians: pols })
    expect(onApple.map((r) => r.ticker)).toEqual(['AAPL'])
    const onMsft = stockRows({ ticker: 'MSFT', cik: 789019, live: [], company: [], politicians: pols })
    expect(onMsft.map((r) => r.ticker)).toEqual(['MSFT'])
    expect(stockRows({ ticker: 'TSLA', cik: 1318605, live: [], company: [], politicians: pols })).toEqual([])
  })

  it('matches on the ticker alone when the SEC number is not known', () => {
    const noCik = politicianRows({ reports: [report([pTrade({ ticker: 'AAPL', cik: null })])] })
    expect(stockRows({ ticker: 'AAPL', cik: null, live: [], company: [], politicians: noCik })).toHaveLength(1)
    expect(stockRows({ ticker: 'MSFT', cik: null, live: [], company: [], politicians: noCik })).toHaveLength(0)
  })

  it('a stock typed as BRK.B finds trades saved as BRK-B', () => {
    const brk = politicianRows({ reports: [report([pTrade({ ticker: 'BRK-B', cik: null, asset: 'Berkshire Hathaway' })])] })
    expect(stockRows({ ticker: 'BRK.B', cik: null, live: [], company: [], politicians: brk })).toHaveLength(1)
  })

  it('a GOOG trade shows on GOOGL through the shared SEC company number', () => {
    const onGoogl = stockRows({ ticker: 'GOOGL', cik: 1652044, live: [], company: [], politicians: googClassC })
    expect(onGoogl).toHaveLength(1)
    expect(onGoogl[0].ticker).toBe('GOOG')
  })

  it('without the SEC number, GOOG does not show on GOOGL (different ticker, nothing to link them)', () => {
    expect(stockRows({ ticker: 'GOOGL', cik: null, live: [], company: [], politicians: googClassC })).toEqual([])
  })

  it('company insiders saved for this stock show; those of another stock do not', () => {
    const company = companyRows({
      trades: [
        trade({ acc: '0000000001-26-000001', ticker: 'AAPL', cik: 320193 }),
        trade({ acc: '0000000002-26-000002', ticker: 'MSFT', cik: 789019 }),
      ],
    })
    const out = stockRows({ ticker: 'AAPL', cik: 320193, live: [], company, politicians: [] })
    expect(out).toHaveLength(1)
    expect(out[0].url).toContain('000000000126000001') // the Apple report, not Microsoft's
  })

  it('a saved trade already in the live list is not doubled; one the live list lacks still shows', () => {
    const accInLive = '0001696841-26-000022'
    const company = companyRows({
      trades: [
        trade({ acc: accInLive, cik: 320193 }),
        trade({ acc: '0001696841-26-000099', cik: 320193 }),
      ],
    })
    const out = stockRows({ ticker: 'AAPL', cik: 320193, live: [live()], company, politicians: [] })
    // 1 live row + the one saved trade the live list does not have
    expect(out).toHaveLength(2)
    expect(out.filter((r) => r.url.includes('000169684126000022'))).toHaveLength(1)
    expect(out.filter((r) => r.url.includes('000169684126000099'))).toHaveLength(1)
  })

  it('live rows are always shown, with the stock filled in and no value when the price is 0 or missing', () => {
    const out = stockRows({
      ticker: 'AAPL', cik: 320193,
      live: [live({ price: 0 }), live({ price: null, url: 'https://www.sec.gov/x/000000000126000002/a.xml' }), live({ price: 10, shares: 5, url: 'https://www.sec.gov/x/000000000126000003/a.xml' })],
      company: [], politicians: [],
    })
    expect(out).toHaveLength(3)
    expect(out.every((r) => r.ticker === 'AAPL')).toBe(true)
    const values = out.map((r) => r.value).sort((a, b) => (a ?? -1) - (b ?? -1))
    expect(values).toEqual([null, null, 50])
  })

  it('everything about one stock is in one list, newest report first', () => {
    const pols = politicianRows({ reports: [report([pTrade()], { filed: '2026-11-20' })] })
    const company = companyRows({ trades: [trade({ acc: 'A', filed: '2026-11-22' })] })
    const out = stockRows({ ticker: 'AAPL', cik: 320193, live: [live({ filed: '2026-11-25' })], company, politicians: pols })
    expect(out.map((r) => r.filed)).toEqual(['2026-11-25', '2026-11-22', '2026-11-20'])
    expect(out.map((r) => r.group)).toEqual(['exec', 'ceo', 'politician'])
  })
})

// ---------- filterRows ----------

describe('filterRows', () => {
  const rows: Row[] = [
    row({ key: '1', group: 'politician', who: 'Kevin Hern', role: 'US House OK01', ticker: 'AAPL', company: 'Apple Inc.', side: 'buy' }),
    row({ key: '2', group: 'politician', who: 'Ed Case', role: 'US House HI01', ticker: 'MSFT', company: 'Microsoft Corp.', side: 'sell' }),
    row({ key: '3', group: 'ceo', who: 'Tim Cook', role: 'CEO', ticker: 'AAPL', company: 'Apple Inc.', side: 'sell' }),
    row({ key: '4', group: 'director', who: 'Jane Doe', role: 'Director', ticker: 'NVDA', company: 'NVIDIA Corp.', side: 'buy' }),
    row({ key: '5', group: 'exec', who: 'Richard Roe', role: 'CFO', ticker: null, company: 'Private Co', side: 'other' }),
  ]
  const keys = (f: Partial<Filter>) => filterRows(rows, { ...ALL, ...f }).map((r) => r.key)

  it('no filter shows everything', () => {
    expect(keys({})).toEqual(['1', '2', '3', '4', '5'])
  })

  it('by group', () => {
    expect(keys({ group: 'politician' })).toEqual(['1', '2'])
    expect(keys({ group: 'ceo' })).toEqual(['3'])
    expect(keys({ group: 'owner' })).toEqual([])
  })

  it('by side: a buy filter shows buys only, a sell filter sells only (unclear-side rows only under "all")', () => {
    expect(keys({ side: 'buy' })).toEqual(['1', '4'])
    expect(keys({ side: 'sell' })).toEqual(['2', '3'])
    expect(keys({ side: 'all' })).toContain('5')
  })

  it('only my stocks: just those tickers; a row with no ticker cannot match', () => {
    expect(keys({ only: new Set(['AAPL']) })).toEqual(['1', '3'])
    expect(keys({ only: new Set(['AAPL', 'NVDA']) })).toEqual(['1', '3', '4'])
    expect(keys({ only: new Set() })).toEqual([])
  })

  it('search by person, ticker or company, any capitals', () => {
    expect(keys({ q: 'hern' })).toEqual(['1'])
    expect(keys({ q: 'KEVIN' })).toEqual(['1'])
    expect(keys({ q: 'msft' })).toEqual(['2'])
    expect(keys({ q: 'nvidia' })).toEqual(['4'])
    expect(keys({ q: 'apple' })).toEqual(['1', '3'])
  })

  it('search with several words needs all of them (a person and a stock together)', () => {
    expect(keys({ q: 'cook apple' })).toEqual(['3'])
    expect(keys({ q: 'apple cook' })).toEqual(['3'])
    expect(keys({ q: 'kevin aapl' })).toEqual(['1'])
    expect(keys({ q: 'cook microsoft' })).toEqual([])
  })

  it('extra spaces in the search box do not matter', () => {
    expect(keys({ q: '   cook    apple  ' })).toEqual(['3'])
    expect(keys({ q: '   ' })).toEqual(['1', '2', '3', '4', '5'])
  })

  it('filters work together', () => {
    expect(keys({ group: 'politician', side: 'buy', only: new Set(['AAPL']), q: 'hern' })).toEqual(['1'])
    expect(keys({ group: 'politician', side: 'sell', only: new Set(['AAPL']) })).toEqual([])
  })
})

// ---------- groupCounts ----------

describe('groupCounts', () => {
  it('counts every group and the total', () => {
    const rows = [
      row({ group: 'politician' }), row({ group: 'politician' }), row({ group: 'ceo' }),
      row({ group: 'director' }), row({ group: 'other' }), row({ group: 'other' }), row({ group: 'other' }),
    ]
    expect(groupCounts(rows)).toEqual({ all: 7, politician: 2, ceo: 1, exec: 0, director: 1, owner: 0, other: 3 })
  })
  it('an empty list is all zeros', () => {
    expect(groupCounts([])).toEqual({ all: 0, politician: 0, ceo: 0, exec: 0, director: 0, owner: 0, other: 0 })
  })
})

describe('corrected politicians’ lines', () => {
  const line = { ticker: 'AAPL', cik: 320193, asset: 'Apple Inc.', kind: 'ST', type: 'buy' as const, date: '2026-11-10', min: 1001, max: 15000, owner: 'self' as const, note: null, amended: false }
  const rep = (doc: string, filed: string, trades: (typeof line)[], name = 'Hon. Jane Doe') => ({ doc, year: 2026, filed, name, district: 'CA12', scanned: false, trades })
  it('replace the first version, for that member only', () => {
    const rows = politicianRows({ reports: [rep('20000002', '2026-12-01', [{ ...line, min: 15001, max: 50000, amended: true }]), rep('20000001', '2026-11-20', [line, { ...line, ticker: 'MSFT' }]), rep('20000003', '2026-11-20', [line], 'Hon. John Roe')] })
    expect(rows.map((r) => r.key)).toEqual(['20000002|0', '20000001|1', '20000003|0'])
    expect(rows[0].what).toBe('Buy (corrected)')
  })
})

describe('shortAmount', () => {
  it('keeps the range readable on one line', () => {
    expect(shortAmount('US$1,001 – US$15,000')).toBe('$1K–$15K')
    expect(shortAmount('US$500,001 – US$1,000,000')).toBe('$500K–$1M')
    expect(shortAmount('Over US$50,000,000')).toBe('Over $50M')
  })
})
