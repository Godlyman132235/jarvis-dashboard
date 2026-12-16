// Ratio charts on a small fixed fixture: dates with no ratio stay gaps (never filled, never bridged).
import { describe, expect, it } from 'vitest'
import { splitRuns } from './chartRuns'
import { liquidityHistory, type Facts, type FactRow } from './fundamentals'
import { buildLiquidityLines, buildPeLines, ratioDate, ratioReadings } from './ratioLines'

const row = (end: string, val: number): FactRow => ({ start: null, end, val, fy: 2024, fp: 'Q', form: '10-Q', filed: '2025-01-15', accn: 'a' })
const t = (d: string) => Date.parse(d) / 1000
const NOW = Date.parse('2025-02-01')

// four balance sheets; the filings for 30 Jun and 30 Sep do not list InventoryNet
const facts: Facts = {
  AssetsCurrent: { unit: 'USD', rows: [row('2024-03-31', 200), row('2024-06-30', 210), row('2024-09-30', 220), row('2024-12-31', 230)] },
  LiabilitiesCurrent: { unit: 'USD', rows: [row('2024-03-31', 100), row('2024-06-30', 100), row('2024-09-30', 110), row('2024-12-31', 100)] },
  InventoryNet: { unit: 'USD', rows: [row('2024-03-31', 50), row('2024-12-31', 30)] },
}
const WHY_INV = 'not reported (inventory not listed in that filing)'

describe('buildLiquidityLines', () => {
  const [cur, quick] = buildLiquidityLines(liquidityHistory(facts), NOW)

  it('keeps the same ids, labels and colours, Current first', () => {
    expect([cur.id, cur.label, cur.color]).toEqual(['cur', 'Current', '#4FD1C5'])
    expect([quick.id, quick.label, quick.color]).toEqual(['quick', 'Quick', '#C3A6FF'])
    expect(cur.width).toBe(2)
  })

  it('Current has every date, and an empty gaps list (dots on, nothing missing)', () => {
    expect(cur.data.map((p) => p.time)).toEqual(['2024-03-31', '2024-06-30', '2024-09-30', '2024-12-31'].map(t))
    expect(cur.data.map((p) => p.value)).toEqual([2, 2.1, 220 / 110, 2.3])
    expect(cur.gaps).toEqual([])
  })

  it('Quick keeps only the dates with inventory; every other date is a gap with its reason, never a value', () => {
    expect(quick.data).toEqual([{ time: t('2024-03-31'), value: 1.5 }, { time: t('2024-12-31'), value: 2 }])
    expect(quick.gaps).toEqual([{ time: t('2024-06-30'), why: WHY_INV }, { time: t('2024-09-30'), why: WHY_INV }])
  })

  it('the chart would draw Quick as two separate pieces, with nothing across the gap', () => {
    const { runs, blanks } = splitRuns(quick.data, quick.gaps)
    expect(runs.map((r) => r.map((p) => p.time))).toEqual([[t('2024-03-31')], [t('2024-12-31')]])
    expect(blanks).toEqual([t('2024-06-30'), t('2024-09-30')])
  })

  it('drops balance sheets older than six years (now passed in)', () => {
    const [c] = buildLiquidityLines(liquidityHistory(facts), Date.parse('2030-07-01')) // six years back is just after 30 Jun 2024
    expect(c.data.map((p) => p.time)).toEqual([t('2024-09-30'), t('2024-12-31')])
    expect(buildLiquidityLines(liquidityHistory(facts), Date.parse('2031-01-01'))).toEqual([])
  })

  it('a company that never lists inventory has no Quick line at all (as before)', () => {
    const none = buildLiquidityLines(liquidityHistory({ ...facts, InventoryNet: { unit: 'USD', rows: [] } }), NOW)
    expect(none.map((l) => l.id)).toEqual(['cur'])
    expect(buildLiquidityLines([], NOW)).toEqual([])
  })
})

describe('buildPeLines', () => {
  const rows = [
    { end: '2024-03-31', pe: 20.04 },
    { end: '2024-06-30', pe: null }, // loss-making quarter
    { end: '2024-09-30', pe: 25 },
  ]
  const [pe] = buildPeLines(rows)

  it('P/E keeps its id, label and colour; a quarter with no P/E is a gap, not a zero or a neighbour', () => {
    expect([pe.id, pe.label, pe.color]).toEqual(['pe', 'P/E', '#F2C14E'])
    expect(pe.data).toEqual([{ time: t('2024-03-31'), value: 20.04 }, { time: t('2024-09-30'), value: 25 }])
    expect(pe.gaps).toEqual([{ time: t('2024-06-30'), why: 'none (no profit in those 12 months)' }])
  })

  it('no quarter with a P/E = no line', () => {
    expect(buildPeLines([{ end: '2024-03-31', pe: null }])).toEqual([])
    expect(buildPeLines([])).toEqual([])
  })
})

describe('ratioReadings', () => {
  const lines = buildLiquidityLines(liquidityHistory(facts), NOW)

  it('at a date every line says its value, or that it is not reported and why', () => {
    expect(ratioReadings(lines, t('2024-03-31'))).toEqual([
      { label: 'Current', color: '#4FD1C5', value: '2.0×' },
      { label: 'Quick', color: '#C3A6FF', value: '1.5×' },
    ])
    expect(ratioReadings(lines, t('2024-06-30'))).toEqual([
      { label: 'Current', color: '#4FD1C5', value: '2.1×' },
      { label: 'Quick', color: '#C3A6FF', why: WHY_INV },
    ])
  })

  it('never takes a neighbour: a date with no filing has no value for any line', () => {
    const r = ratioReadings(lines, t('2024-07-15'))
    expect(r.every((x) => 'why' in x)).toBe(true)
    expect(JSON.stringify(r)).not.toMatch(/×/)
  })

  it('latest = each line at its newest reported date; a gap there is not covered by an older value', () => {
    expect(ratioReadings(lines, null)).toEqual([
      { label: 'Current', color: '#4FD1C5', value: '2.3×' },
      { label: 'Quick', color: '#C3A6FF', value: '2.0×' },
    ])
    const newestGap = { ...lines[1], gaps: [...lines[1].gaps!, { time: t('2025-03-31'), why: WHY_INV }] }
    expect(ratioReadings([newestGap], null)).toEqual([{ label: 'Quick', color: '#C3A6FF', why: WHY_INV }])
  })

  it('a line with no gaps list and a line with nothing at all still get a row', () => {
    const plain = { id: 'x', label: 'X', color: '#fff', data: [{ time: 10, value: 3.14159 }] }
    expect(ratioReadings([plain], 10)).toEqual([{ label: 'X', color: '#fff', value: '3.1×' }])
    expect(ratioReadings([plain], 11)).toEqual([{ label: 'X', color: '#fff', why: 'no filing on this date' }])
    expect(ratioReadings([{ ...plain, data: [] }], null)).toEqual([{ label: 'X', color: '#fff', why: 'no data' }])
  })

  it('P/E reads the same way', () => {
    const pe = buildPeLines([{ end: '2024-03-31', pe: 20.04 }, { end: '2024-06-30', pe: null }])
    expect(ratioReadings(pe, t('2024-03-31'))).toEqual([{ label: 'P/E', color: '#F2C14E', value: '20.0×' }])
    expect(ratioReadings(pe, t('2024-06-30'))).toEqual([{ label: 'P/E', color: '#F2C14E', why: 'none (no profit in those 12 months)' }])
    expect(ratioReadings(pe, null)).toEqual([{ label: 'P/E', color: '#F2C14E', why: 'none (no profit in those 12 months)' }])
  })
})

describe('ratioDate', () => {
  it('is day, short month, year', () => {
    expect(ratioDate(t('2024-06-30'))).toBe('30 Jun 2024')
    expect(ratioDate(t('2024-12-31'))).toBe('31 Dec 2024')
  })
})
