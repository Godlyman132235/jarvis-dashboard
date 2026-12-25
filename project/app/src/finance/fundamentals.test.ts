// SEC maths on a small fixed fixture shaped like real EDGAR rows (Apple-style fiscal year).
import { describe, expect, it } from 'vitest'
import { liquidityHistory, peHistory, periods, quarters, stats, statementTable, ttmSeries, type Facts, type FactRow } from './fundamentals'

const row = (start: string | null, end: string, val: number, filed = '2026-11-03', form = '10-K'): FactRow => ({ start, end, val, fy: 2026, fp: 'FY', form, filed, accn: 'a' })

// FY2025: 2024-09-29..2025-09-27, FY2026: 2025-09-28..2026-09-26, with Q1–Q3 of each as 3-month rows.
const eps: FactRow[] = [
  row('2024-09-29', '2024-12-28', 2.4, '2025-01-31', '10-Q'),
  row('2024-12-29', '2025-03-29', 1.6, '2025-05-02', '10-Q'),
  row('2025-03-30', '2025-06-28', 1.5, '2025-08-01', '10-Q'),
  row('2024-09-29', '2025-09-27', 7.5),
  row('2025-09-28', '2025-12-27', 2.8, '2026-01-30', '10-Q'),
  // the same period repeated in a later filing (comparative column): later filing wins
  row('2025-09-28', '2025-12-27', 2.84, '2027-01-30', '10-Q'),
  row('2025-12-28', '2026-03-28', 2.01, '2026-05-01', '10-Q'),
  row('2025-09-28', '2026-06-27', 6.88, '2026-07-31', '10-Q'), // 9-month YTD: ignored as a quarter
  row('2026-03-29', '2026-06-27', 2.02, '2026-07-31', '10-Q'),
  row('2025-09-28', '2026-09-26', 8.98),
]
const facts: Facts = {
  EarningsPerShareDiluted: { unit: 'USD/shares', rows: eps },
  RevenueFromContractWithCustomerExcludingAssessedTax: { unit: 'USD', rows: [row('2024-09-29', '2025-09-27', 400e9), row('2025-09-28', '2026-09-26', 478.834e9)] },
  NetIncomeLoss: { unit: 'USD', rows: [row('2025-09-28', '2026-09-26', 120e9)] },
  AssetsCurrent: { unit: 'USD', rows: [row(null, '2026-09-26', 173.857e9)] },
  LiabilitiesCurrent: { unit: 'USD', rows: [row(null, '2026-09-26', 160e9)] },
  InventoryNet: { unit: 'USD', rows: [row(null, '2026-09-26', 14.541e9)] },
  EntityCommonStockSharesOutstanding: { unit: 'shares', rows: [row(null, '2026-10-23', 14.532182e9)] },
}

describe('quarters and TTM', () => {
  it('Q4 = full year − Q1 − Q2 − Q3, marked derived', () => {
    const q = quarters(periods(facts, ['EarningsPerShareDiluted'], 'USD/shares'))
    const q4 = q.find((x) => x.end === '2026-09-26')!
    // 8.98 − (2.84 + 2.01 + 2.02) = 2.11
    expect(q4.val).toBeCloseTo(2.11, 6)
    expect(q4.derived).toBe(true)
    expect(q.find((x) => x.end === '2025-12-27')!.val).toBe(2.84) // later filing won
  })
  it('TTM EPS at the last quarter = the full year', () => {
    const t = ttmSeries(periods(facts, ['EarningsPerShareDiluted'], 'USD/shares'))
    expect(t.at(-1)!.end).toBe('2026-09-26')
    expect(t.at(-1)!.val).toBeCloseTo(8.98, 6)
  })
})

describe('ratios at today’s price', () => {
  const s = stats(facts, 355.58, '2026-11-26')
  it('P/E = price ÷ TTM EPS', () => {
    // 355.58 ÷ 8.98 = 39.597
    expect(s.pe).toBeCloseTo(39.597, 2)
  })
  it('market cap = price × shares outstanding (cover page)', () => {
    expect(s.marketCap!.val).toBeCloseTo(355.58 * 14.532182e9, -3)
    expect(s.marketCap!.sharesAsOf).toBe('2026-10-23')
  })
  it('liquidity: current and quick ratio', () => {
    expect(s.current!.val).toBeCloseTo(173.857 / 160, 6)
    expect(s.quick!.val).toBeCloseTo((173.857 - 14.541) / 160, 6)
  })
  it('several share classes on one cover page are added; a years-old count is refused', () => {
    const two: Facts = { ...facts, EntityCommonStockSharesOutstanding: { unit: 'shares', rows: [row(null, '2026-10-20', 5e9), row(null, '2026-10-20', 7e9)] } }
    expect(stats(two, 10, '2026-11-26').marketCap!.val).toBe(120e9)
    const old: Facts = { ...facts, EntityCommonStockSharesOutstanding: { unit: 'shares', rows: [row(null, '2010-01-27', 5e9, '2010-02-01')] } }
    expect(stats(old, 10, '2026-11-26').marketCap).toBeNull()
  })
  it('negative earnings → no P/E, with the reason', () => {
    const neg: Facts = { ...facts, EarningsPerShareDiluted: { unit: 'USD/shares', rows: eps.map((r) => ({ ...r, val: -Math.abs(r.val) })) } }
    const n = stats(neg, 10)
    expect(n.pe).toBeNull()
    expect(n.peNote).toMatch(/negative/)
  })
  it('a missing figure is null, never 0', () => {
    const s2 = stats({}, 100)
    expect(s2.pe).toBeNull()
    expect(s2.current).toBeNull()
    expect(s2.marketCap).toBeNull()
  })
})

describe('history', () => {
  it('P/E history uses the close on or before each quarter end', () => {
    const t = (d: string) => Date.parse(d) / 1000
    const h = peHistory(facts, [{ t: t('2026-09-20'), c: 250 }, { t: t('2026-09-30'), c: 999 }])
    const last = h.at(-1)!
    expect(last.end).toBe('2026-09-26')
    expect(last.price).toBe(250)
    expect(last.pe).toBeCloseTo(250 / 8.98, 6)
  })
  it('liquidity history per balance-sheet date', () => {
    expect(liquidityHistory(facts)).toHaveLength(1)
  })
  it('statements: one column per fiscal year, gaps stay null', () => {
    const st = statementTable(facts)
    expect(st.years.map((y) => y.end)).toEqual(['2025-09-27', '2026-09-26'])
    expect(st.values['Revenue']).toEqual([400e9, 478.834e9])
    expect(st.values['Net income']).toEqual([null, 120e9])
    expect(st.values['Free cash flow']).toEqual([null, null])
  })
})
