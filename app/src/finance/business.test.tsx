// The business widgets. Scores against hand sums for two real companies (BHP and Apple, the accounts saved in
// tests/fixtures/value.json), then gaps on made-up SEC filings, and what is on screen.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { normaliseAccounts } from '../../../api/_lib/proxy.js'
import saved from '../../../tests/fixtures/value.json'
import { extras, fromSec, fromYahoo, millions, partFigures, qualityScore, scoreWords, yearRanges, type Business } from './business'
import type { Company, FactRow, Facts } from './fundamentals'
import type { LiveRow } from './insiders'
import type { InvestorFile } from './investors'
import type { Accounts, AccountYear } from './value'
import { BuyingView, insiderTrades, Rivals, Score, Statements } from './widgets/business'
import { okWidget } from './widgets/core'
import { accountUrls, loadBusiness, type Loaded } from './widgets/useBusiness'
import type { Sources } from './widgets/useValue'

const real = (symbol: 'BHP.AX' | 'AAPL'): Business => {
  const read = normaliseAccounts(saved.shares[symbol].raw, symbol) as unknown as { currency: string; years: AccountYear[] }
  return fromYahoo({ symbol, ...read, splits: [], source: '', asOf: '2026-12-26T00:00:00Z' })
}
const marks = (b: Business) => Object.fromEntries(qualityScore(b).parts.map((p) => [p.id, p.pass]))
const pc = (x: number | null) => Math.round(x! * 10000) / 100

describe('scores match a hand sum for two real companies', () => {
  // BHP, US$ millions, year to June 2026 against June 2025 (June 2024 for the assets that year started with)
  //   profit 9,833 and 9,019 · cash from operations 21,778 · assets 121,387 / 108,790 / 102,362 · long-term debt 21,875 / 20,166
  //   current assets 31,033 / 22,830 · current bills 16,465 / 15,639 · sales 58,760 / 51,262 · cost of sales 14,351 / 14,531
  //   shares 5,080.16m / 5,075.29m
  it('BHP: 8 of 9, only the share count fails', () => {
    const b = real('BHP.AX')
    const s = qualityScore(b)
    expect(marks(b)).toEqual({ profit: true, cash: true, returns: true, backed: true, debt: true, liquidity: true, shares: false, margin: true, turnover: true })
    expect(scoreWords(s)).toBe('8 of 9')
    const part = (id: string) => s.parts.find((p) => p.id === id)!
    expect([pc(part('returns').now), pc(part('returns').before)]).toEqual([pc(9833 / 108790), pc(9019 / 102362)]) // 9.04% against 8.81%
    expect([pc(part('debt').now), pc(part('debt').before)]).toEqual([19.01, 19.1]) // 21,875 ÷ 115,088.5 against 20,166 ÷ 105,576
    expect(part('liquidity').now!.toFixed(3)).toBe('1.885') // 31,033 ÷ 16,465
    expect(part('liquidity').before!.toFixed(3)).toBe('1.460') // 22,830 ÷ 15,639
    expect([pc(part('margin').now), pc(part('margin').before)]).toEqual([75.58, 71.65])
    expect(part('turnover').now!.toFixed(4)).toBe('0.5401') // 58,760 ÷ 108,790
    expect(part('turnover').before!.toFixed(4)).toBe('0.5008') // 51,262 ÷ 102,362
    expect(partFigures(part('returns'))).toBe('9.04% (was 8.81%)')
    expect(partFigures(part('backed'))).toBe('cash 21,778, profit 9,833')
    expect(partFigures(part('shares'))).toBe('5,080.163m (was 5,075.291m, up 4,872,385)')
    expect(yearRanges([2007, 2008, 2009, 2015])).toBe('2007 to 2009, 2015')
  })

  // Apple, US$ millions, year to September 2026
  //   profit 132,175 / 112,010 · cash from operations 145,097 · assets 404,548 / 359,241 / 364,980 · debt 68,208 / 78,328
  //   current 173,857 ÷ 169,915 and 147,957 ÷ 165,631 · sales 478,834 / 416,161 · cost 245,232 / 220,960 · shares 14,532 / 14,773
  it('Apple: 9 of 9', () => {
    const b = real('AAPL')
    const s = qualityScore(b)
    expect(scoreWords(s)).toBe('9 of 9')
    const part = (id: string) => s.parts.find((p) => p.id === id)!
    expect([pc(part('returns').now), pc(part('returns').before)]).toEqual([36.79, 30.69])
    expect([pc(part('debt').now), pc(part('debt').before)]).toEqual([17.86, 21.63])
    expect([part('liquidity').now!.toFixed(3), part('liquidity').before!.toFixed(3)]).toEqual(['1.023', '0.893'])
    expect([pc(part('margin').now), pc(part('margin').before)]).toEqual([48.79, 46.91])
    expect([part('turnover').now!.toFixed(3), part('turnover').before!.toFixed(3)]).toEqual(['1.333', '1.140'])
  })

  it('Yahoo’s equipment spending is shown as money spent, and cash from operations is filled from free cash flow only when missing', () => {
    const y = real('BHP.AX').years.at(-1)!
    expect([y.capex, y.freeCashFlow, y.operatingCashFlow].map((x) => millions(x!))).toEqual(['9,849', '11,929', '21,778'])
    const a: Accounts = { symbol: 'T', currency: 'AUD', splits: [], source: '', asOf: '', years: [{ year: '2026-06-30', freeCashFlow: 100e6, capex: -40e6, close: null, fx: null }] }
    expect(fromYahoo(a).years[0].operatingCashFlow).toBe(140e6)
    expect(qualityScore(fromYahoo(a)).refused).toMatch(/bank, insurer/)
  })
})

// ---------- SEC filings ----------

const flow = (year: number, val: number, form = '10-K'): FactRow => ({ start: `${year}-01-01`, end: `${year}-12-31`, val, fy: year, fp: 'FY', form, filed: `${year + 1}-02-01`, accn: 'a' })
const held = (year: number, val: number): FactRow => ({ ...flow(year, val), start: null })
/** 2019 to 2025 with nothing at all for 2021, no gross profit line (worked out from cost) and no debt for 2025. */
const YEARS = [2019, 2020, 2022, 2023, 2024, 2025]
const facts: Facts = Object.fromEntries(
  ([
    ['Revenues', flow, (y: number) => 1000 + (y - 2019) * 100],
    ['CostOfRevenue', flow, () => 600],
    ['NetIncomeLoss', flow, () => 100],
    ['NetCashProvidedByUsedInOperatingActivities', flow, () => 90],
    ['PaymentsToAcquirePropertyPlantAndEquipment', flow, () => 30],
    ['Assets', held, () => 2000],
    ['AssetsCurrent', held, () => 500],
    ['LiabilitiesCurrent', held, () => 250],
    ['LongTermDebtNoncurrent', held, () => 400],
  ] as const).map(([name, row, v]) => [name, { unit: 'USD', rows: YEARS.filter((y) => !(name === 'LongTermDebtNoncurrent' && y === 2025)).map((y) => row(y, v(y) * 1e6)) }]),
)
const company = (f: Facts): Company => ({ ticker: 'TST', cik: '1', name: 'Test', sic: null, fiscalYearEnd: '1231', facts: f, filings: [], asOf: '2026-12-26T00:00:00Z', source: 'SEC' })
const TODAY = Date.parse('2026-12-26')
const sec = fromSec(company(facts), TODAY)!

describe('long-run accounts from the SEC', () => {
  it('every year from the first to the last, a missing one there and empty', () => {
    expect(sec.years.map((y) => y.year)).toEqual([2019, 2020, 2021, 2022, 2023, 2024, 2025])
    expect(sec.years[2]).toEqual({ year: 2021, end: null })
    expect(sec.years.at(-1)).toMatchObject({ sales: 1600e6, grossProfit: 1000e6, freeCashFlow: 60e6, capex: 30e6 })
    expect(sec.years.at(-1)!.longTermDebt).toBeUndefined()
    expect(sec.years.at(-1)!.shares).toBeUndefined()
  })
  it('a “last 12 months” figure in a quarterly report is not a year', () => {
    const extra: Facts = { ...facts, NetIncomeLoss: { unit: 'USD', rows: [...facts.NetIncomeLoss.rows, { ...flow(2026, 5, '10-Q'), start: '2025-07-01', end: '2026-06-30' }] } }
    expect(fromSec(company(extra), TODAY)!.years.at(-1)!.year).toBe(2025)
  })
  it('a year with no sales total gets gross profit plus cost of sales, and says so', () => {
    const noTotal: Facts = { ...facts, Revenues: { unit: 'USD', rows: facts.Revenues.rows.filter((r) => r.end > '2019-12-31') }, GrossProfit: { unit: 'USD', rows: [flow(2019, 400e6)] } }
    const b = fromSec(company(noTotal), TODAY)!
    expect(b.years[0].sales).toBe(1000e6) // 400 + 600
    expect(b.salesAdded).toEqual([2019])
    expect(renderToStaticMarkup(<Statements l={loaded(b)} />)).toContain('Sales for 2019 is gross profit plus cost of sales')
  })
  it('nothing recent enough, or no US-style accounts: no answer, so Yahoo is used', () => {
    expect(fromSec(company({}), TODAY)).toBeNull()
    expect(fromSec(company(facts), Date.parse('2028-06-01'))).toBeNull()
  })
  it('a part with a figure missing scores nothing and is counted apart, never filled in', () => {
    // 2025: no debt and no shares, so 7 of the 9 can be checked. Profit and cash pass; the rest, by hand:
    // returns 100÷2000 both years (no rise) · cash 90 < profit 100 · current 2.0 both years · margin 1000÷1600 > 900÷1500 · turnover 1600÷2000 > 1500÷2000
    const s = qualityScore(sec)
    expect(marks(sec)).toEqual({ profit: true, cash: true, returns: false, backed: false, debt: null, liquidity: false, shares: null, margin: true, turnover: true })
    expect(scoreWords(s)).toBe('4 of 7 that could be checked')
  })
  it('a gap year is not stepped over: the year before has to be the year before', () => {
    const upTo2022: Facts = Object.fromEntries(Object.entries(facts).map(([k, f]) => [k, { ...f, rows: f.rows.filter((r) => r.end <= '2022-12-31') }]))
    const s = qualityScore(fromSec(company(upTo2022), Date.parse('2023-06-01'))!)
    expect(s.checked).toBe(3) // profit, cash, cash against profit: everything else needs 2021
    expect(s.parts.find((p) => p.id === 'liquidity')!.used.map((u) => [u.year, u.value])).toContainEqual([2021, undefined])
  })
  it('sales growth for side by side says over how many years', () => {
    // five years back from 2025 is 2020: (1600 ÷ 1100)^(1/5) − 1
    expect(extras(sec).growth).toEqual({ rate: (1600 / 1100) ** (1 / 5) - 1, years: 5 })
  })
})

// ---------- which source ----------

const api = (answers: Record<string, unknown>): Sources['api'] => <T,>(url: string) => {
  const x = answers[url]
  return typeof x === 'string' ? { data: null, error: x, stale: false } : { data: (x as T) ?? null, error: null, stale: false }
}
const SEC = '/api/sec/company?ticker=TST'
const YAHOO = '/api/accounts?s=TST'
const yahoo: Accounts = { symbol: 'TST', currency: 'USD', splits: [], source: '', asOf: '2026-12-26T00:00:00Z', years: [{ year: '2025-12-31', sales: 5e6, close: null, fx: null }] }

describe('where the accounts come from', () => {
  it('a US company: the SEC, and Yahoo is not even asked', () => {
    expect(accountUrls('TST', api({}), TODAY)).toEqual([SEC])
    expect(accountUrls('TST', api({ [SEC]: company(facts) }), TODAY)).toEqual([SEC])
    expect(loadBusiness('TST', api({}), TODAY).why).toBe('loading')
    expect(loadBusiness('TST', api({ [SEC]: company(facts) }), TODAY).business!.source).toBe('SEC EDGAR')
  })
  it('the SEC can’t serve: Yahoo, and it says why', () => {
    const from = api({ [SEC]: 'not found', [YAHOO]: yahoo })
    expect(accountUrls('TST', from, TODAY)).toEqual([SEC, YAHOO])
    expect(loadBusiness('TST', from, TODAY)).toMatchObject({ note: 'The SEC gave no accounts (not found).', business: { source: 'Yahoo Finance yearly accounts' } })
    expect(accountUrls('TST', api({ [SEC]: company({}) }), TODAY)).toEqual([SEC, YAHOO])
  })
  it('an ASX company goes straight to Yahoo', () => {
    expect(accountUrls('BHP.AX', api({}), TODAY)).toEqual(['/api/accounts?s=BHP.AX'])
    expect(loadBusiness('BHP.AX', api({ '/api/accounts?s=BHP.AX': 'no yearly accounts for BHP.AX' }), TODAY).why).toBe('no yearly accounts for BHP.AX')
  })
})

// ---------- on screen ----------

const loaded = (business: Business | null, symbol = 'TST', why: string | null = null): Loaded => ({ symbol, business, why, note: null, stale: false })
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('on screen', () => {
  it('statements say how many years, and show a missing year as a gap', () => {
    const out = renderToStaticMarkup(<Statements l={loaded(sec)} />)
    expect(text(out)).toContain('6 years of accounts, 2019 to 2025 · US$ millions')
    expect(text(out)).toContain('Nothing at all for 2021.')
    expect(out.match(/for 2021 in this source/g)).toHaveLength(13) // every row, shares are not listed
    expect(out).not.toMatch(/NaN|undefined|Infinity/)
  })
  it('the score shows all nine parts, their rules and every figure used', () => {
    const out = text(renderToStaticMarkup(<Score l={loaded(real('BHP.AX'), 'BHP.AX')} />))
    expect(out).toContain('8 of 9')
    for (const p of qualityScore(real('BHP.AX')).parts) expect(out).toContain(p.name)
    expect(out).toContain('Net profit 2026: 9,833 · Total assets 2025: 108,790 · Net profit 2025: 9,019 · Total assets 2024: 102,362')
    expect(out).toContain('Yahoo’s free accounts give only the last four years.')
    expect(out).toContain('Research only. Not financial advice.')
  })
  it('a missing figure is said to be missing', () => {
    const out = text(renderToStaticMarkup(<Score l={loaded(sec)} />))
    expect(out).toContain('4 of 7 that could be checked')
    expect(out).toContain('2 have no data and are not counted')
    expect(out).toContain('Long-term debt 2025: no data')
  })
  it('a bank gets no score, and why', () => {
    const bank = fromSec(company({ NetIncomeLoss: facts.NetIncomeLoss, Assets: facts.Assets }), TODAY)!
    const out = text(renderToStaticMarkup(<Score l={loaded(bank)} />))
    expect(out).toContain('No score.')
    expect(out).not.toContain('could be checked')
  })
  it('rivals side by side, each with its parts; one with no accounts says so', () => {
    const out = text(renderToStaticMarkup(<Rivals id="wbus" s={{ measure: 'rivals', symbol: 'BHP.AX', rivals: ['AAPL', 'NOPE'] }} all={[loaded(real('BHP.AX'), 'BHP.AX'), loaded(real('AAPL'), 'AAPL'), loaded(null, 'NOPE', 'not found')]} />))
    expect(out).toContain('8 of 9 9 of 9')
    expect(out).toContain('9.04% was 8.81%')
    expect(out).toContain('36.79% was 30.69%')
    expect(out).toContain('NOPE: [NO DATA: not found]')
  })
})

const trade = (owner: string, code: string, shares: number, price: number | null, url = 'https://www.sec.gov/x', date = '2026-12-01'): LiveRow => ({ owner, role: 'Director', date, code, acquired: code === 'P', shares, price, after: null, filed: '2026-12-03', url })
const reports = { rows: [trade('Ann Lee', 'P', 100, 10), trade('Ann Lee', 'P', 100, 12), trade('Bo Ray', 'S', 50, 20, 'https://www.sec.gov/y'), trade('Cy Doe', 'A', 999, 0, 'https://www.sec.gov/z')], read: 4, unread: 0, asOf: '2026-12-26T00:00:00Z' }
const investors: InvestorFile = {
  built: '2026-12-26T00:00:00Z', set: null, period: '2026-09-30', note: null, read: {},
  names: { TST: { why: null, quotes: [], holders: [{ cik: '1', name: 'Big Fund', kind: 'value', shares: 10, value: 2_500_000, weight: 1, companies: 20, change: { kind: 'added', pct: 12.5 }, filed: '2026-11-14', url: 'https://www.sec.gov/f' }] } },
}

describe('insider and fund buying', () => {
  it('lines of one report become one trade, and awards are left out', () => {
    expect(insiderTrades(reports.rows).map((t) => [t.who, t.side, t.value])).toEqual([['Ann Lee', 'buy', 2200], ['Bo Ray', 'sell', 1000]])
  })
  it('shows buys, sales and who of the big investors added', () => {
    const out = text(renderToStaticMarkup(<BuyingView symbol="TST" insiders={{ data: reports, error: null }} funds={{ file: investors, error: null }} />))
    expect(out).toContain('Bought US$2,200 · 1 trade by 1 person')
    expect(out).toContain('Sold US$1,000 · 1 trade by 1 person')
    expect(out).toContain('Of 1 shown that hold it: 0 new, 1 added, 0 cut')
    expect(out).toContain('added 12.5% · US$2.5m')
  })
  it('no free source: it says so, and invents nothing', () => {
    const out = text(renderToStaticMarkup(<BuyingView symbol="BHP.AX" insiders={null} funds={{ file: null, error: 'the big investors job has not run yet' }} />))
    expect(out).toContain('[NO DATA: insiders’ trades are free only for US companies]')
    expect(out).toContain('[NO DATA: the big investors job has not run yet]')
    expect(out).not.toMatch(/US\$/)
  })
})

it('a business widget is settings only', () => {
  const w = { id: 'wbus', ticker: null, kind: 'business', title: 'Quality', size: 'l', order: 1, by: 'app', created: '2026-12-26T00:00:00Z', updated: '2026-12-26T00:00:00Z', placed: '2026-12-26T00:00:00Z' }
  expect(okWidget({ ...w, settings: { measure: 'score', symbol: 'AAPL' } })).toBe(true)
  expect(okWidget({ ...w, settings: { measure: 'score', symbol: 'AAPL', points: 9 } })).toBe(false)
})
