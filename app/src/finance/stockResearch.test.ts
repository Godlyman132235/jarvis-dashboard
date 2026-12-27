// Pure helpers behind research/stocks.json (Alpha Vantage free tier): number clean-up, refusals,
// OVERVIEW + EARNINGS_CALENDAR parsing, which names to refresh, pruning. No network.
import { describe, expect, it } from 'vitest'
import {
  AV_SOURCE_EARNINGS,
  AV_SOURCE_OVERVIEW,
  avNum,
  avRefusal,
  daysUntil,
  isUSListing,
  parseEarningsCsv,
  parseOverview,
  pickOverviewTargets,
  prune,
  type Overview,
  type ResearchName,
} from './stockResearch'

const FETCHED = '2026-12-10T04:00:00.000Z'
const HOUR = 3600_000


// the parser returns null for a non-calendar answer; these tests read the result directly
const pec = (...a: Parameters<typeof parseEarningsCsv>) => parseEarningsCsv(...a)!

describe('avNum', () => {
  it.each(['None', '-', '', '   ', 'N/A', 'NaN', 'abc', 'Infinity'])('treats %j as no data', (v) => {
    expect(avNum(v)).toBeNull()
  })

  it('treats NaN, Infinity and non-number/non-string values as no data', () => {
    expect(avNum(NaN)).toBeNull()
    expect(avNum(Infinity)).toBeNull()
    expect(avNum(-Infinity)).toBeNull()
    expect(avNum(null)).toBeNull()
    expect(avNum(undefined)).toBeNull()
    expect(avNum(true)).toBeNull()
    expect(avNum({})).toBeNull()
    expect(avNum([])).toBeNull()
  })

  it('parses numeric strings (trimmed) and passes real numbers through, zero and negatives included', () => {
    expect(avNum('12.5')).toBe(12.5)
    expect(avNum('  12.5  ')).toBe(12.5)
    expect(avNum('1e3')).toBe(1000)
    expect(avNum('-3.2')).toBe(-3.2)
    expect(avNum('0')).toBe(0)
    expect(avNum(0)).toBe(0)
    expect(avNum(7)).toBe(7)
    expect(avNum(-7)).toBe(-7)
  })

  it('positive: rejects zero and negatives (string or number) but keeps positives', () => {
    expect(avNum('0', { positive: true })).toBeNull()
    expect(avNum(0, { positive: true })).toBeNull()
    expect(avNum('-1', { positive: true })).toBeNull()
    expect(avNum(-1, { positive: true })).toBeNull()
    expect(avNum('0.0001', { positive: true })).toBe(0.0001)
    expect(avNum(5, { positive: true })).toBe(5)
    expect(avNum('None', { positive: true })).toBeNull()
  })
})

describe('avRefusal', () => {
  it('detects Information, Note and Error Message', () => {
    expect(avRefusal({ Information: 'rate limit is 25 requests per day' })).toBe('rate limit is 25 requests per day')
    expect(avRefusal({ Note: 'Thank you for using Alpha Vantage' })).toBe('Thank you for using Alpha Vantage')
    expect(avRefusal({ 'Error Message': 'Invalid API call' })).toBe('Invalid API call')
  })

  it('cuts a long message to 200 characters', () => {
    expect(avRefusal({ Information: 'x'.repeat(500) })).toHaveLength(200)
  })

  it('returns null for a normal object, and ignores non-string message fields', () => {
    expect(avRefusal({ Symbol: 'NVDA' })).toBeNull()
    expect(avRefusal({})).toBeNull()
    expect(avRefusal({ Note: 5 })).toBeNull()
    expect(avRefusal({ Information: null })).toBeNull()
  })

  it('calls an empty or non-object answer "empty answer"', () => {
    expect(avRefusal(null)).toBe('empty answer')
    expect(avRefusal(undefined)).toBe('empty answer')
    expect(avRefusal('')).toBe('empty answer')
    expect(avRefusal('text')).toBe('empty answer')
    expect(avRefusal(0)).toBe('empty answer')
  })
})

/** Shaped like a real Alpha Vantage OVERVIEW answer: every value is a string, gaps are "None". */
const NVDA_OVERVIEW = () => ({
  Symbol: 'NVDA',
  AssetType: 'Common Stock',
  Name: 'NVIDIA Corporation',
  Description: 'NVIDIA Corporation provides graphics and compute software ...',
  Exchange: 'NASDAQ',
  Currency: 'USD',
  Country: 'USA',
  Sector: 'TECHNOLOGY',
  Industry: 'SEMICONDUCTORS & RELATED DEVICES',
  MarketCapitalization: '4300000000000',
  EBITDA: '90000000000',
  PERatio: '52.1',
  PEGRatio: '1.3',
  BookValue: '2.5',
  DividendPerShare: '0.04',
  DividendYield: '0.0003',
  EPS: '3.1',
  ProfitMargin: '0.55',
  QuarterlyEarningsGrowthYOY: '0.62',
  QuarterlyRevenueGrowthYOY: '0.56',
  AnalystTargetPrice: '210.5',
  AnalystRatingStrongBuy: '25',
  AnalystRatingBuy: '30',
  AnalystRatingHold: '6',
  AnalystRatingSell: '1',
  AnalystRatingStrongSell: '0',
  TrailingPE: '50.2',
  ForwardPE: '30.4',
  Beta: '1.72',
  ExDividendDate: '2026-12-04',
  LatestQuarter: '2026-10-26',
})

describe('parseOverview', () => {
  it('maps a realistic OVERVIEW answer to numbers, tidy words and ISO dates', () => {
    const o = parseOverview(NVDA_OVERVIEW(), FETCHED)!
    expect(o).toEqual({
      fetched: FETCHED,
      source: AV_SOURCE_OVERVIEW,
      name: 'NVIDIA Corporation',
      sector: 'Technology',
      industry: 'Semiconductors & Related Devices',
      currency: 'USD',
      marketCap: 4_300_000_000_000,
      eps: 3.1,
      peTrailing: 50.2,
      peForward: 30.4,
      peg: 1.3,
      beta: 1.72,
      dividendPerShare: 0.04,
      dividendYield: 0.0003,
      exDividendDate: '2026-12-04',
      targetPrice: 210.5,
      ratings: { strongBuy: 25, buy: 30, hold: 6, sell: 1, strongSell: 0 },
      profitMargin: 0.55,
      revenueGrowthYoY: 0.56,
      earningsGrowthYoY: 0.62,
      latestQuarter: '2026-10-26',
    })
  })

  it('title-cases sector and industry, including hyphenated SIC-style industries', () => {
    const o = parseOverview({ ...NVDA_OVERVIEW(), Sector: 'LIFE SCIENCES', Industry: 'SERVICES-PREPACKAGED SOFTWARE' }, FETCHED)!
    expect(o.sector).toBe('Life Sciences')
    expect(o.industry).toBe('Services-Prepackaged Software')
  })

  // Cosmetic bug: title() capitalises the letter after an apostrophe. Real SIC industry names like
  // "RETAIL-WOMEN'S CLOTHING STORES" come out as "Retail-Women'S Clothing Stores".
  it('does not capitalise the letter after an apostrophe', () => {
    const o = parseOverview({ ...NVDA_OVERVIEW(), Industry: "RETAIL-WOMEN'S CLOTHING STORES" }, FETCHED)!
    expect(o.industry).toBe("Retail-Women's Clothing Stores")
  })

  it('gives null for every "None" / "-" / empty field instead of a guess', () => {
    const o = parseOverview(
      {
        Symbol: 'XYZ',
        Name: 'None',
        Sector: 'None',
        Industry: '-',
        Currency: '',
        MarketCapitalization: 'None',
        EPS: '-',
        PERatio: 'None',
        TrailingPE: 'None',
        ForwardPE: '-',
        PEGRatio: 'None',
        Beta: 'None',
        DividendPerShare: 'None',
        DividendYield: 'None',
        ExDividendDate: 'None',
        AnalystTargetPrice: '-',
        ProfitMargin: 'None',
        QuarterlyRevenueGrowthYOY: 'None',
        QuarterlyEarningsGrowthYOY: 'None',
        LatestQuarter: 'None',
      },
      FETCHED,
    )!
    expect(o).toEqual({
      fetched: FETCHED,
      source: AV_SOURCE_OVERVIEW,
      name: null,
      sector: null,
      industry: null,
      currency: null,
      marketCap: null,
      eps: null,
      peTrailing: null,
      peForward: null,
      peg: null,
      beta: null,
      dividendPerShare: null,
      dividendYield: null,
      exDividendDate: null,
      targetPrice: null,
      ratings: null,
      profitMargin: null,
      revenueGrowthYoY: null,
      earningsGrowthYoY: null,
      latestQuarter: null,
    })
  })

  it('TrailingPE "None" falls back to PERatio; TrailingPE wins when both exist', () => {
    expect(parseOverview({ ...NVDA_OVERVIEW(), TrailingPE: 'None', PERatio: '52.1' }, FETCHED)!.peTrailing).toBe(52.1)
    expect(parseOverview({ ...NVDA_OVERVIEW(), TrailingPE: 'None', PERatio: 'None' }, FETCHED)!.peTrailing).toBeNull()
    expect(parseOverview({ ...NVDA_OVERVIEW(), TrailingPE: '50.2', PERatio: '52.1' }, FETCHED)!.peTrailing).toBe(50.2)
    // a zero/negative trailing P/E is "impossible" -> also falls back
    expect(parseOverview({ ...NVDA_OVERVIEW(), TrailingPE: '0', PERatio: '52.1' }, FETCHED)!.peTrailing).toBe(52.1)
    expect(parseOverview({ ...NVDA_OVERVIEW(), TrailingPE: '-4', PERatio: 'None' }, FETCHED)!.peTrailing).toBeNull()
  })

  it('ratings: all five counts present -> object; any one missing -> null; all zero -> null', () => {
    expect(parseOverview(NVDA_OVERVIEW(), FETCHED)!.ratings).toEqual({ strongBuy: 25, buy: 30, hold: 6, sell: 1, strongSell: 0 })
    expect(parseOverview({ ...NVDA_OVERVIEW(), AnalystRatingHold: 'None' }, FETCHED)!.ratings).toBeNull()
    const noSell = NVDA_OVERVIEW() as Record<string, unknown>
    delete noSell.AnalystRatingSell
    expect(parseOverview(noSell, FETCHED)!.ratings).toBeNull()
    const zeros = { ...NVDA_OVERVIEW(), AnalystRatingStrongBuy: '0', AnalystRatingBuy: '0', AnalystRatingHold: '0', AnalystRatingSell: '0', AnalystRatingStrongSell: '0' }
    expect(parseOverview(zeros, FETCHED)!.ratings).toBeNull()
  })

  it('keeps zero/negative where they are meaningful (EPS, beta, margins) and nulls them where impossible', () => {
    const o = parseOverview({ ...NVDA_OVERVIEW(), EPS: '-1.25', Beta: '-0.3', ProfitMargin: '-0.1', MarketCapitalization: '0', DividendPerShare: '0', DividendYield: '0', AnalystTargetPrice: '0', ForwardPE: '-2' }, FETCHED)!
    expect(o.eps).toBe(-1.25)
    expect(o.beta).toBe(-0.3)
    expect(o.profitMargin).toBe(-0.1)
    expect(o.marketCap).toBeNull()
    expect(o.dividendPerShare).toBeNull()
    expect(o.dividendYield).toBeNull()
    expect(o.targetPrice).toBeNull()
    expect(o.peForward).toBeNull()
  })

  it('accepts only YYYY-MM-DD for dates', () => {
    const o = parseOverview({ ...NVDA_OVERVIEW(), ExDividendDate: '12/04/2026', LatestQuarter: '2026-10-26T00:00:00Z' }, FETCHED)!
    expect(o.exDividendDate).toBeNull()
    expect(o.latestQuarter).toBeNull()
  })

  it('returns null for a refusal', () => {
    expect(parseOverview({ Information: 'rate limit is 25 requests per day' }, FETCHED)).toBeNull()
    expect(parseOverview({ Note: 'Thank you for using Alpha Vantage' }, FETCHED)).toBeNull()
    expect(parseOverview({ 'Error Message': 'Invalid API call' }, FETCHED)).toBeNull()
    // even when a Symbol is also present
    expect(parseOverview({ ...NVDA_OVERVIEW(), Information: 'limit' }, FETCHED)).toBeNull()
  })

  it('returns null when Symbol is missing, blank or "None" (Alpha Vantage answers {} for unknown tickers)', () => {
    expect(parseOverview({}, FETCHED)).toBeNull()
    expect(parseOverview({ Symbol: '' }, FETCHED)).toBeNull()
    expect(parseOverview({ Symbol: 'None', Name: 'x' }, FETCHED)).toBeNull()
    expect(parseOverview({ Symbol: 123 as unknown as string }, FETCHED)).toBeNull()
    const noSymbol = NVDA_OVERVIEW() as Record<string, unknown>
    delete noSymbol.Symbol
    expect(parseOverview(noSymbol, FETCHED)).toBeNull()
  })
})

describe('parseEarningsCsv', () => {
  const HEAD = 'symbol,name,reportDate,fiscalDateEnding,estimate,currency,timeOfTheDay'
  const TODAY = '2026-12-10'
  const csv = (...rows: string[]) => [HEAD, ...rows].join('\n')

  it('keeps only wanted tickers, with every column mapped', () => {
    const out = pec(
      csv('NVDA,NVIDIA Corp,2027-02-25,2027-01-31,0.85,USD,post-market', 'MSFT,Microsoft,2027-01-28,2026-12-31,3.1,USD,post-market', 'ZZZZ,Not Ours,2027-01-02,2026-12-31,0.1,USD,pre-market'),
      ['NVDA'],
      TODAY,
      FETCHED,
    )
    expect(Object.keys(out)).toEqual(['NVDA'])
    expect(out.NVDA).toEqual({
      fetched: FETCHED,
      source: AV_SOURCE_EARNINGS,
      reportDate: '2027-02-25',
      fiscalDateEnding: '2027-01-31',
      estimate: 0.85,
      currency: 'USD',
      time: 'after-close',
    })
  })

  it('matches tickers case-insensitively, and accepts any iterable (Set)', () => {
    const out = pec(csv('nvda,NVIDIA,2027-02-25,2027-01-31,0.85,USD,post-market', 'AAPL,Apple,2027-01-29,2026-12-31,2.1,USD,post-market'), new Set(['Nvda', 'aapl']), TODAY, FETCHED)
    expect(Object.keys(out).sort()).toEqual(['AAPL', 'NVDA'])
  })

  it('drops past dates, keeps today and later', () => {
    const out = pec(
      csv('AAA,A,2026-12-09,2026-09-30,1,USD,', 'BBB,B,2026-12-10,2026-09-30,1,USD,', 'CCC,C,2026-12-11,2026-09-30,1,USD,'),
      ['AAA', 'BBB', 'CCC'],
      TODAY,
      FETCHED,
    )
    expect(out.AAA).toBeUndefined()
    expect(out.BBB.reportDate).toBe('2026-12-10')
    expect(out.CCC.reportDate).toBe('2026-12-11')
  })

  it('keeps the soonest future date per ticker, whichever row comes first', () => {
    const later = 'NVDA,NVIDIA,2027-05-20,2027-04-30,1.1,USD,post-market'
    const sooner = 'NVDA,NVIDIA,2027-02-25,2027-01-31,0.85,USD,post-market'
    const past = 'NVDA,NVIDIA,2026-11-19,2026-10-31,0.7,USD,post-market'
    expect(pec(csv(later, sooner), ['NVDA'], TODAY, FETCHED).NVDA.reportDate).toBe('2027-02-25')
    expect(pec(csv(sooner, later), ['NVDA'], TODAY, FETCHED).NVDA.reportDate).toBe('2027-02-25')
    // a past row never beats (or replaces) a future one
    expect(pec(csv(past, later, sooner), ['NVDA'], TODAY, FETCHED).NVDA.reportDate).toBe('2027-02-25')
    // and the estimate belongs to the row that won
    expect(pec(csv(later, sooner), ['NVDA'], TODAY, FETCHED).NVDA.estimate).toBe(0.85)
  })

  it('a blank estimate is null (never 0); a negative estimate is kept', () => {
    const out = pec(csv('AAA,A,2027-01-05,2026-12-31,,USD,', 'BBB,B,2027-01-06,2026-12-31,-0.25,USD,', 'CCC,C,2027-01-07,2026-12-31,None,USD,'), ['AAA', 'BBB', 'CCC'], TODAY, FETCHED)
    expect(out.AAA.estimate).toBeNull()
    expect(out.BBB.estimate).toBe(-0.25)
    expect(out.CCC.estimate).toBeNull()
  })

  it('handles a quoted company name containing a comma (columns after it stay aligned)', () => {
    const out = pec(csv('AAPL,"Apple, Inc.",2027-01-29,2026-12-31,2.1,USD,post-market'), ['AAPL'], TODAY, FETCHED)
    expect(out.AAPL).toMatchObject({ reportDate: '2027-01-29', fiscalDateEnding: '2026-12-31', estimate: 2.1, currency: 'USD' })
  })

  it('handles escaped quotes inside a quoted field', () => {
    const out = pec(csv('AAA,"The ""A"" Co, Ltd",2027-01-29,2026-12-31,1.5,USD,'), ['AAA'], TODAY, FETCHED)
    expect(out.AAA).toMatchObject({ reportDate: '2027-01-29', estimate: 1.5 })
  })

  it('handles CRLF line endings and a trailing newline / blank lines', () => {
    const text = [HEAD, 'NVDA,NVIDIA,2027-02-25,2027-01-31,0.85,USD,post-market', '', 'AAPL,Apple,2027-01-29,2026-12-31,2.1,USD,post-market', ''].join('\r\n')
    const out = pec(text, ['NVDA', 'AAPL'], TODAY, FETCHED)
    expect(out.NVDA.currency).toBe('USD')
    expect(out.AAPL.reportDate).toBe('2027-01-29')
  })

  it('header-only gives {} (a real calendar with no rows)', () => {
    expect(pec(HEAD, ['NVDA'], TODAY, FETCHED)).toEqual({})
    expect(pec(HEAD + '\n', ['NVDA'], TODAY, FETCHED)).toEqual({})
  })

  it('empty, blank or non-CSV input gives null (not the calendar: keep the old dates)', () => {
    expect(pec('', ['NVDA'], TODAY, FETCHED)).toBeNull()
    expect(pec('\n\n  \n', ['NVDA'], TODAY, FETCHED)).toBeNull()
    expect(pec('name,reportDate\nNVIDIA,2027-02-25', ['NVDA'], TODAY, FETCHED)).toBeNull()
    expect(pec('symbol,name\nNVDA,NVIDIA', ['NVDA'], TODAY, FETCHED)).toBeNull()
    expect(pec('<html><body>Error</body></html>', ['NVDA'], TODAY, FETCHED)).toBeNull()
  })

  it('header names are case-insensitive and column order is free', () => {
    const out = pec('REPORTDATE,Symbol\n2027-02-25,NVDA', ['NVDA'], TODAY, FETCHED)
    expect(out.NVDA).toEqual({ fetched: FETCHED, source: AV_SOURCE_EARNINGS, reportDate: '2027-02-25', fiscalDateEnding: null, estimate: null, currency: null })
  })

  it('missing optional columns (fiscalDateEnding, estimate, currency) give nulls', () => {
    const out = pec('symbol,reportDate\nNVDA,2027-02-25', ['NVDA'], TODAY, FETCHED)
    expect(out.NVDA).toMatchObject({ fiscalDateEnding: null, estimate: null, currency: null, reportDate: '2027-02-25' })
  })

  it('skips rows with a bad or missing date, and short rows', () => {
    const out = pec(csv('AAA,A,,2026-12-31,1,USD,', 'BBB,B,TBD,2026-12-31,1,USD,', 'CCC,C,01/05/2027,2026-12-31,1,USD,', 'DDD'), ['AAA', 'BBB', 'CCC', 'DDD'], TODAY, FETCHED)
    expect(out).toEqual({})
  })

  it('a bad fiscalDateEnding is null but the row is still kept', () => {
    const out = pec(csv('AAA,A,2027-01-05,N/A,1,USD,'), ['AAA'], TODAY, FETCHED)
    expect(out.AAA).toMatchObject({ reportDate: '2027-01-05', fiscalDateEnding: null })
  })

  it('stamps every result with fetched and the calendar source', () => {
    const out = pec(csv('AAA,A,2027-01-05,2026-12-31,1,USD,'), ['AAA'], TODAY, FETCHED)
    expect(out.AAA.fetched).toBe(FETCHED)
    expect(out.AAA.source).toBe(AV_SOURCE_EARNINGS)
  })

  it('no wanted tickers -> {}', () => {
    expect(pec(csv('AAA,A,2027-01-05,2026-12-31,1,USD,'), [], TODAY, FETCHED)).toEqual({})
  })
})

describe('isUSListing', () => {
  it.each(['NVDA', 'AAPL', 'A', 'BRK-B', 'BF-B', 'GOOGL', 'ABCDEF'])('%s is a US listing', (t) => {
    expect(isUSListing(t)).toBe(true)
  })

  it.each(['CBA.AX', 'BHP.AX', '^GSPC', 'AUDUSD=X', 'BTC-USD', 'nvda', '', '1ABC', 'ABCDEFG', 'RY.TO', 'VOD.L'])('%j is not', (t) => {
    expect(isUSListing(t)).toBe(false)
  })

  it('a one-letter suffix is a US share class, not an exchange (BRK.B, BF.B)', () => {
    expect(isUSListing('BRK.B')).toBe(true)
    expect(isUSListing('BF.B')).toBe(true)
  })
})

describe('pickOverviewTargets', () => {
  const NOW = new Date('2026-12-10T04:00:00Z')
  const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR).toISOString()
  /** minimal Overview with only `fetched` mattering */
  const ov = (hoursAgo: number): ResearchName => ({ overview: { fetched: ago(hoursAgo) } as Overview })

  it('never-fetched names are due, ordered alphabetically', () => {
    expect(pickOverviewTargets(['MSFT', 'AAPL', 'NVDA'], new Set(), {}, NOW, 10)).toEqual(['AAPL', 'MSFT', 'NVDA'])
  })

  it('skips anything fetched under 20 hours ago; the boundary is "more than 20 hours"', () => {
    const names = { AAA: ov(2), BBB: ov(19.9), CCC: ov(20), DDD: ov(20.001), EEE: ov(48) }
    expect(pickOverviewTargets(['AAA', 'BBB', 'CCC', 'DDD', 'EEE'], new Set(), names, NOW, 10)).toEqual(['EEE', 'DDD'])
  })

  it('a name with research but no overview yet (earnings only) counts as never fetched', () => {
    const names: Record<string, ResearchName> = { AAA: { earnings: null }, BBB: ov(30) }
    expect(pickOverviewTargets(['BBB', 'AAA'], new Set(), names, NOW, 10)).toEqual(['AAA', 'BBB'])
  })

  it('never-fetched counts as older than any fetched copy', () => {
    const names = { AAA: ov(500), BBB: ov(30) }
    expect(pickOverviewTargets(['AAA', 'BBB', 'ZZZ'], new Set(), names, NOW, 10)).toEqual(['ZZZ', 'AAA', 'BBB'])
  })

  it('everyone else is oldest first, ties by name', () => {
    const names = { AAA: ov(25), BBB: ov(90), CCC: ov(60), DDD: ov(60) }
    expect(pickOverviewTargets(['AAA', 'BBB', 'CCC', 'DDD'], new Set(), names, NOW, 10)).toEqual(['BBB', 'CCC', 'DDD', 'AAA'])
  })

  it('held and stale go first, even before older non-held names, oldest held first', () => {
    const names = { AAA: ov(500), HELDA: ov(30), HELDB: ov(70) }
    const held = new Set(['HELDA', 'HELDB', 'HELDC'])
    // HELDC was never fetched (oldest) -> first, then HELDB (70h), HELDA (30h), then the non-held AAA
    expect(pickOverviewTargets(['AAA', 'HELDA', 'HELDB', 'HELDC'], held, names, NOW, 10)).toEqual(['HELDC', 'HELDB', 'HELDA', 'AAA'])
  })

  it('a held name that is still fresh is skipped like any other', () => {
    const names = { HELD: ov(3), AAA: ov(40) }
    expect(pickOverviewTargets(['HELD', 'AAA'], new Set(['HELD']), names, NOW, 10)).toEqual(['AAA'])
  })

  it('held names beat non-held names under the cap', () => {
    const tickers = ['AAA', 'BBB', 'CCC', 'ZZZ', 'YYY']
    expect(pickOverviewTargets(tickers, new Set(['ZZZ', 'YYY']), {}, NOW, 2).sort()).toEqual(['YYY', 'ZZZ'])
    expect(pickOverviewTargets(tickers, new Set(['ZZZ', 'YYY']), {}, NOW, 3).slice(0, 2).sort()).toEqual(['YYY', 'ZZZ'])
  })

  it('respects the cap, and cap 0 or negative gives []', () => {
    const tickers = ['AAA', 'BBB', 'CCC', 'DDD']
    expect(pickOverviewTargets(tickers, new Set(), {}, NOW, 2)).toEqual(['AAA', 'BBB'])
    expect(pickOverviewTargets(tickers, new Set(), {}, NOW, 1)).toEqual(['AAA'])
    expect(pickOverviewTargets(tickers, new Set(), {}, NOW, 4)).toEqual(tickers)
    expect(pickOverviewTargets(tickers, new Set(), {}, NOW, 99)).toEqual(tickers)
    expect(pickOverviewTargets(tickers, new Set(), {}, NOW, 0)).toEqual([])
    expect(pickOverviewTargets(tickers, new Set(), {}, NOW, -3)).toEqual([])
  })

  it('drops non-US tickers, upper-cases and de-duplicates', () => {
    const out = pickOverviewTargets(['nvda', 'NVDA', 'CBA.AX', '^GSPC', 'AUDUSD=X', 'aapl'], new Set(), {}, NOW, 10)
    expect(out).toEqual(['AAPL', 'NVDA'])
  })

  it('an empty list gives []', () => {
    expect(pickOverviewTargets([], new Set(['NVDA']), {}, NOW, 10)).toEqual([])
  })

  it('does not change its inputs', () => {
    const tickers = ['BBB', 'AAA']
    const names = { AAA: ov(30) }
    const held = new Set(['BBB'])
    pickOverviewTargets(tickers, held, names, NOW, 5)
    expect(tickers).toEqual(['BBB', 'AAA'])
    expect([...held]).toEqual(['BBB'])
    expect(Object.keys(names)).toEqual(['AAA'])
  })
})

describe('prune', () => {
  const TODAY = '2026-12-10'
  const earn = (reportDate: string) => ({ fetched: FETCHED, source: AV_SOURCE_EARNINGS, reportDate, fiscalDateEnding: null, estimate: null, currency: null })
  const overview = { fetched: FETCHED } as Overview

  it('drops names that are no longer held or watched', () => {
    const out = prune({ NVDA: { overview }, OLD: { overview }, GONE: { earnings: null } }, new Set(['NVDA']), TODAY)
    expect(Object.keys(out)).toEqual(['NVDA'])
  })

  it('turns a past earnings date into null, keeps today and future dates', () => {
    const out = prune({ PAST: { earnings: earn('2026-12-09') }, TODAY: { earnings: earn('2026-12-10') }, FUTURE: { earnings: earn('2027-01-15') } }, new Set(['PAST', 'TODAY', 'FUTURE']), TODAY)
    expect(out.PAST.earnings).toBeNull()
    expect(out.TODAY.earnings).toEqual(earn('2026-12-10'))
    expect(out.FUTURE.earnings).toEqual(earn('2027-01-15'))
  })

  it('leaves earnings null as null and an absent earnings key absent', () => {
    const out = prune({ A: { earnings: null, overview }, B: { overview } }, new Set(['A', 'B']), TODAY)
    expect(out.A.earnings).toBeNull()
    expect('earnings' in out.B).toBe(false)
    expect(out.B.overview).toBe(overview)
  })

  it('keeps the overview when earnings are pruned', () => {
    const out = prune({ A: { overview, earnings: earn('2026-01-01') } }, new Set(['A']), TODAY)
    expect(out.A.overview).toBe(overview)
    expect(out.A.earnings).toBeNull()
  })

  it('does not mutate its input', () => {
    const input: Record<string, ResearchName> = { A: { overview, earnings: earn('2026-01-01') }, B: { overview } }
    const snapshot = JSON.parse(JSON.stringify(input))
    prune(input, new Set(['A']), TODAY)
    expect(JSON.parse(JSON.stringify(input))).toEqual(snapshot)
  })

  it('empty input or empty keep set gives {}', () => {
    expect(prune({}, new Set(['A']), TODAY)).toEqual({})
    expect(prune({ A: { overview } }, new Set(), TODAY)).toEqual({})
  })
})

describe('daysUntil', () => {
  it('counts calendar days from today to the date', () => {
    expect(daysUntil('2026-12-10', '2026-12-10')).toBe(0)
    expect(daysUntil('2026-12-11', '2026-12-10')).toBe(1)
    expect(daysUntil('2026-12-17', '2026-12-10')).toBe(7)
  })

  it('is negative for past dates', () => {
    expect(daysUntil('2026-12-09', '2026-12-10')).toBe(-1)
    expect(daysUntil('2026-11-10', '2026-12-10')).toBe(-30)
  })

  it('crosses month, year and leap-day boundaries', () => {
    expect(daysUntil('2027-01-01', '2026-12-31')).toBe(1)
    expect(daysUntil('2027-02-25', '2026-12-10')).toBe(77)
    expect(daysUntil('2028-03-01', '2028-02-28')).toBe(2) // 2028 is a leap year
    expect(daysUntil('2027-03-01', '2027-02-28')).toBe(1)
    expect(daysUntil('2027-12-10', '2026-12-10')).toBe(365)
  })

  it('is not thrown off by a daylight-saving change (pure calendar maths)', () => {
    expect(daysUntil('2026-04-06', '2026-04-05')).toBe(1)
    expect(daysUntil('2026-10-26', '2026-10-25')).toBe(1)
    expect(daysUntil('2026-11-02', '2026-10-31')).toBe(2)
  })
})
