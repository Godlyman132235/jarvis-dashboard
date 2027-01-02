import { describe, expect, it } from 'vitest'
import { asxPreview, ASX_SAVED, change, nextPeriod, usPreview, type AsxInput, type Preview, type UsInput } from './preview'
import { MAX_HISTORIES, parseEarningsHistory, pickHistoryTargets, type ResearchName } from './stockResearch'
import type { Facts } from './fundamentals'
import type { Day } from './maths'
import type { Accounts } from './value'

const TODAY = '2026-12-27'
const PRICES_TO = '2026-12-24'
/** One close a weekday from Jan 2025, moving a little each day. */
const days: Day[] = []
for (let t = Date.parse('2025-01-02'), i = 0; t <= Date.parse(PRICES_TO); t += 86400_000) {
  const d = new Date(t)
  if (d.getUTCDay() % 6) days.push({ date: d.toISOString().slice(0, 10), price: 100 + (i++ % 5) })
}

// made-up company, real shapes: four quarters a year, two years
const row = (start: string, end: string, val: number) => ({ start, end, val, fy: 2026, fp: 'Q', form: '10-Q', filed: end.slice(0, 4) === '2026' ? '2026-10-30' : '2025-10-30', accn: end })
const QUARTERS: [string, string][] = [
  ['2025-01-01', '2025-03-31'], ['2025-04-01', '2025-06-30'], ['2025-07-01', '2025-09-30'], ['2025-10-01', '2025-12-31'],
  ['2026-01-01', '2026-03-31'], ['2026-04-01', '2026-06-30'], ['2026-07-01', '2026-09-30'],
]
const concept = (unit: string, vals: number[]) => ({ unit, rows: QUARTERS.map(([s, e], i) => row(s, e, vals[i])) })
const facts: Facts = {
  Revenues: concept('USD', [100e9, 110e9, 120e9, 140e9, 112e9, 121e9, 138e9]),
  NetIncomeLoss: concept('USD', [20e9, 22e9, 24e9, 35e9, 25e9, 26e9, 30e9]),
  EarningsPerShareDiluted: concept('USD/shares', [1.2, 1.4, 1.5, 2.2, 1.6, 1.7, 1.9]),
}
const research: ResearchName = {
  earnings: { fetched: '2026-12-26T22:40:00Z', source: 'Alpha Vantage earnings calendar', reportDate: '2027-01-28', fiscalDateEnding: '2026-12-31', estimate: 2.45, currency: 'USD', time: 'after-close' },
  past: { fetched: '2026-12-26T22:40:00Z', source: 'Alpha Vantage earnings history', for: '2027-01-28', quarters: [{ end: '2026-09-30', reported: '2026-10-29', eps: 2.0, estimate: 1.9 }] },
}
const us: UsInput = {
  today: TODAY, research, researchWhy: 'research job has not run yet', facts, factsWhy: '', days, pricesTo: PRICES_TO, outside: [],
  reports: [{ date: '2026-10-29', time: '16:30' }, { date: '2026-07-30', time: '16:30' }, { date: '2026-04-30', time: '16:30' }],
  reportsWhy: '',
}

const accounts: Accounts = {
  symbol: 'BHP.AX', currency: 'USD', splits: [], source: 'Yahoo Finance yearly accounts', asOf: '2026-12-27T01:00:00Z',
  years: [
    { year: '2025-06-30', sales: 51262e6, netIncome: 9019e6 },
    { year: '2026-06-30', sales: 58760e6, netIncome: 9833e6 },
  ],
} as unknown as Accounts
const asx: AsxInput = { today: TODAY, company: ASX_SAVED.companies['BHP.AX'], accounts, accountsWhy: '', days, pricesTo: PRICES_TO, outside: [] }

/** Every figure shown has a source and a date; every one missing says why. */
function sourced(p: Preview) {
  const figures = [p.due, ...p.expected, ...p.compare.figures, ...p.move.figures]
  for (const f of figures) {
    if (f.value === null) expect(f.why, f.label).toBeTruthy()
    else expect([f.source.length > 5, /^\d{4}-\d{2}-\d{2}$/.test(f.date)], f.label).toEqual([true, true])
  }
  for (const x of [...p.watch, ...p.past.rows]) {
    expect(x.source.length).toBeGreaterThan(5)
    expect(x.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  }
}
const value = (p: Preview, label: RegExp) => [p.due, ...p.expected, ...p.compare.figures, ...p.move.figures].find((f) => label.test(f.label))?.value

describe('earnings preview: a US company', () => {
  const p = usPreview(us)
  it('says what is expected, when, and three things to watch, all with sources', () => {
    sourced(p)
    expect(p.due.value).toBe('28 Jan 2027, after the US market closes (in 32 days, expected)')
    expect(value(p, /analysts expect \(EPS/)).toBe('US$2.45')
    expect(p.watch.map((w) => w.title)).toEqual(['Profit per share against the guess', 'Sales growth', 'Profit margin'])
  })
  it('compares with the same quarter last year', () => {
    expect(p.compare.title).toContain('31 Dec 2025')
    expect(value(p, /^Sales$/)).toBe('US$140.00B')
    expect(value(p, /as reported/)).toBe('US$2.20')
    expect(value(p, /each dollar/)).toBe('25.0¢')
  })
  it('shows how the last results went and the usual move', () => {
    expect(p.past.rows[0]).toMatchObject({ period: 'Quarter to 30 Sept 2026', cells: ['US$138.00B', 'up 15.0%', 'US$1.90', 'up 26.7%', 'US$2.00 vs US$1.90 expected'] })
    expect(p.move.days).toHaveLength(3)
    expect(value(p, /results day/)).toMatch(/^±\d+\.\d%$/)
  })
  it('says so when there is no estimate, and still compares with last year', () => {
    const none = usPreview({ ...us, research: { earnings: { ...research.earnings!, estimate: null } } })
    sourced(none)
    expect(none.expected[0].why).toContain('same quarter last year')
    expect(none.watch[0].text).toContain('No estimate')
    expect(value(none, /^Sales$/)).toBe('US$140.00B')
  })
  it('works with no research file and no filings: says why, invents nothing', () => {
    const empty = usPreview({ ...us, research: undefined, facts: null, factsWhy: 'SEC did not answer', reports: [], reportsWhy: 'no reports', days: [], pricesTo: null })
    sourced(empty)
    expect(empty.due.why).toBe('research job has not run yet')
    expect([...empty.expected, ...empty.compare.figures].every((f) => f.value === null)).toBe(true)
    expect(empty.watch).toEqual([])
  })
})

describe('earnings preview: an ASX company', () => {
  const p = asxPreview(asx)
  it('has no estimate, so compares with the same half last year from the company’s report', () => {
    sourced(p)
    expect(p.due.value).toBe('Half year to 31 Dec 2026: due by 28 Feb 2027. No exact day from a free source.')
    expect(p.expected[0]).toMatchObject({ value: null })
    expect(p.expected[0].why).toContain('same half last year')
    expect(p.compare.title).toBe('Same half last year (to 31 Dec 2025)')
    expect(p.compare.figures.map((f) => [f.value, f.note])).toEqual([
      ['US$27.90B', 'up 10.8% on the half a year before (US$25.18B)'],
      ['US$5.64B', 'up 27.7% on the half a year before (US$4.42B)'],
      ['111.1 US cents', 'up 27.6% on the half a year before (87.1 US cents)'],
    ])
    expect(p.compare.figures[0].url).toContain('asx.com.au')
  })
  it('has three things to watch, past results and the usual move', () => {
    expect(p.watch).toHaveLength(3)
    expect(p.past.rows.map((r) => r.period)).toEqual(['Half to 31 Dec 2025', 'Year to 30 June 2026', 'Year to 30 June 2025'])
    expect(p.move.days.map((d) => d.date)).toEqual(['2026-08-18', '2026-02-17', '2025-08-19', '2025-02-18'])
    expect(value(p, /results day/)).toMatch(/^±/)
  })
  it('uses the company’s own date when it published one', () => {
    const cba = asxPreview({ ...asx, company: ASX_SAVED.companies['CBA.AX'] })
    expect(cba.due.value).toContain('10 Feb 2027')
    expect(cba.due.url).toContain('commbank.com.au')
  })
  it('for a company with nothing saved, says so and keeps what the yearly accounts give', () => {
    const other = asxPreview({ ...asx, company: undefined })
    sourced(other)
    expect(other.compare.figures).toEqual([])
    expect(other.compare.why).toContain('has not been copied')
    expect(other.move.why).toContain('none saved')
    expect(other.watch.map((w) => w.title).slice(0, 2)).toEqual(['Profit', 'Sales'])
  })
  it('stops leading with a saved half once it is over a year old', () => {
    const later = asxPreview({ ...asx, today: '2027-12-01', accounts: { ...accounts, years: [...accounts.years, { year: '2027-06-30', sales: 6e10, netIncome: 1e10 }] } as unknown as Accounts })
    expect(later.watch[0].text).toContain('in the year to 30 June 2027')
    expect(later.compare.why).toContain('has not been copied')
  })
  it('compares a full-year report with the full year before', () => {
    const wds = asxPreview({ ...asx, company: undefined, accounts: { ...accounts, years: [{ year: '2024-12-31', sales: 1e9, netIncome: 2e8 }, { year: '2025-12-31', sales: 2e9, netIncome: -1e8 }] } as unknown as Accounts })
    sourced(wds)
    expect(wds.due.value).toContain('Full year to 31 Dec 2026')
    expect(wds.compare.title).toBe('The full year before (to 31 Dec 2025)')
    expect(wds.compare.figures.map((f) => f.note)).toEqual(['up 100.0% on the year before', 'turned into a loss on the year before'])
  })
})

it('works out which report is next', () => {
  expect(nextPeriod('2026-12-27', '2026-06-30', null)).toEqual({ end: '2026-12-31', half: true, due: '2027-02-28' })
  expect(nextPeriod('2027-02-15', '2026-06-30', null)).toMatchObject({ end: '2026-12-31' })
  expect(nextPeriod('2027-03-01', '2026-06-30', null)).toEqual({ end: '2027-06-30', half: false, due: '2027-08-31' })
  expect(nextPeriod('2026-12-27', '2025-12-31', null)).toMatchObject({ end: '2026-12-31', half: false })
})

it('puts a change from a loss in words', () => {
  expect([change(5, -2), change(-1, -2), change(-3, -2), change(1, 0)]).toEqual(['was a loss before', 'a smaller loss than before', 'a bigger loss than before', null])
})

it('the hand-copied ASX file is well formed', () => {
  const day = /^\d{4}-\d{2}-\d{2}$/
  for (const [ticker, c] of Object.entries(ASX_SAVED.companies)) {
    expect(ticker).toMatch(/^[A-Z0-9]{2,6}\.AX$/)
    for (const r of c.results) expect([day.test(r.date), r.url.startsWith('https://'), r.date <= ASX_SAVED.checked], ticker).toEqual([true, true, true])
    for (const h of c.halves) {
      expect([day.test(h.end), day.test(h.published), h.published > h.end, h.url.startsWith('https://')], ticker).toEqual([true, true, true, true])
      for (const pair of [h.sales, h.profit, h.eps]) expect(pair.map(Number.isFinite), ticker).toEqual([true, true])
    }
    if (c.next) expect(c.next.date > c.next.published).toBe(true)
  }
})

it('reads Alpha Vantage’s earnings history and leaves blanks blank', () => {
  const got = parseEarningsHistory({ quarterlyEarnings: [
    { fiscalDateEnding: '2026-06-30', reportedDate: '2026-07-22', reportedEPS: '2.93', estimatedEPS: 'None' },
    { fiscalDateEnding: '2026-09-30', reportedDate: '2026-10-21', reportedEPS: '2.95', estimatedEPS: '2.88' },
    { fiscalDateEnding: '2026-03-31', reportedEPS: 'None', estimatedEPS: '1.81' },
  ] }, 'now', '2027-01-20')
  expect(got?.quarters).toEqual([
    { end: '2026-09-30', reported: '2026-10-21', eps: 2.95, estimate: 2.88 },
    { end: '2026-06-30', reported: '2026-07-22', eps: 2.93, estimate: null },
  ])
  expect(parseEarningsHistory({ Information: 'limit reached' }, 'now', 'x')).toBeNull()
  expect(parseEarningsHistory({}, 'now', 'x')).toBeNull()
})

it('fetches histories only for names reporting soon, once a report, held first', () => {
  const at = (reportDate: string, past?: string): ResearchName => ({ earnings: { ...research.earnings!, reportDate }, ...(past ? { past: { ...research.past!, for: past } } : {}) })
  const names = { A: at('2027-01-10'), B: at('2027-01-05'), C: at('2027-03-01'), D: at('2027-01-05', '2027-01-05'), E: at('2027-01-12'), F: at('2027-01-08') }
  expect(pickHistoryTargets(Object.keys(names), new Set(['E']), names, TODAY, MAX_HISTORIES)).toEqual(['E', 'B', 'F'])
})
