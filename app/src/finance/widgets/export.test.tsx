// The spreadsheet export and the short-term widgets, with made-up figures.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { csv, fileName, fileText, textTables } from './export'
import { lineRows } from './draw'
import { okWidget, TRENDS, type SettingsOf } from './core'
import { TrendView, trendRows } from './trend'
import { workOut } from './useTrend'
import type { Sources } from './useValue'

vi.mock('../Chart', () => ({ Chart: () => <i>chart</i> }))

describe('the spreadsheet file', () => {
  it('a name starting with =, +, - or @ is made safe; real numbers stay numbers', () => {
    const out = csv([['=HYPERLINK("http://x.test","a")', '+SUM(1)', '-cmd|x', '@me', '  =1+1', '\t=1', '＝1'], [-3.5, '-3.5%', '+1,200', 0]])
    expect(out).toBe('\uFEFF"\'=HYPERLINK(""http://x.test"",""a"")",\'+SUM(1),\'-cmd|x,\'@me,\'  =1+1,\'\t=1,\'＝1\r\n-3.5,-3.5%,"+1,200",0\r\n')
    expect(fileText('=1+1', [['a']], [], '2026-12-27').split('\r\n')[0]).toBe("\uFEFF'=1+1")
  })
  it('dates are day/month/year, a web address keeps its own, and commas and new lines stay in one box', () => {
    expect(csv([['2026-03-07', 'year to 2026-06-30', 'https://x.test/2026-01-02', 'a, b', 'two\nlines', null, undefined, NaN]])).toBe('\uFEFF07/03/2026,year to 30/06/2026,https://x.test/2026-01-02,"a, b","two\nlines",,,\r\n')
  })
  it('says when it was made and that it is research; the file name is safe and dated', () => {
    expect(fileText('T', [['x']], ['Yahoo Finance, to 2026-12-24', false], '2026-12-27')).toBe('\uFEFFT\r\n\r\nx\r\n\r\n"Yahoo Finance, to 24/12/2026"\r\nExported,27/12/2026\r\nResearch only. Not financial advice.\r\n')
    expect(fileName('..a/b: "c"?', '2026-12-27')).toBe('a b c 27-12-2026.csv')
    expect(fileName('///', '2026-12-27')).toBe('Widget 27-12-2026.csv')
  })
  it('the tables in a note, without the marks', () => {
    expect(textTables('Hello\n\n| Name | Move |\n|---|---|\n| **BHP** | -2% |\n\nbye')).toEqual([['Name', 'Move'], ['BHP', '-2%']])
    expect(textTables('no table here')).toEqual([])
  })
  it('a line chart: one row a day in Perth’s dates, a column each, blank where one has no price', () => {
    const at = (iso: string) => Date.parse(iso) / 1000
    const lines = [{ label: 'A', data: [{ time: at('2026-01-04T23:00:00Z'), value: 1 }, { time: at('2026-01-05T23:00:00Z'), value: 2 }] }, { label: 'B', data: [{ time: at('2026-01-05T23:00:00Z'), value: 3 }] }]
    expect(lineRows(lines, { range: '1Y', show: 'percent' })).toEqual([['Date', 'A (% change)', 'B (% change)'], ['2026-01-05', 1, undefined], ['2026-01-06', 2, 3]])
    expect(lineRows(lines.slice(1), { range: '1D', show: 'price' })).toEqual([['Date (Perth)', 'Time (Perth)', 'B (price)'], ['2026-01-06', '07:00', 3]])
  })
})

// ---------- short-term widgets ----------

const dates = Array.from({ length: 300 }, (_, i) => new Date(Date.parse('2026-01-01') + i * 86400_000).toISOString().slice(0, 10))
const history = { symbol: 'TST', name: null, currency: 'USD', splits: [], source: 'Yahoo Finance daily closes', asOf: '2026-12-26T00:00:00Z', days: dates.map((d, i): [string, number] => [d, 100 + i * 0.1 + (i % 2)]) }
const reports = { reports: [{ date: dates[200], time: '16:30' }], asOf: '2026-12-26T00:00:00Z', source: 'SEC' }
const from = (api: Record<string, unknown>): Sources['api'] => <T,>(url: string) => {
  const x = api[url]
  return typeof x === 'string' ? { data: null, error: x, stale: false } : { data: (x as T) ?? null, error: null, stale: false }
}
const all = from({ '/api/history?s=TST': history, '/api/sec/results?ticker=TST': reports, '/api/history?s=BHP.AX': history })
const html = (s: SettingsOf['trend'], api = all) => renderToStaticMarkup(<TrendView s={s} a={workOut(s, api)} />)

describe('short-term widgets', () => {
  it.each(TRENDS)('%s: a figure, its one-line meaning, source, export, and no signal words', (measure) => {
    const out = html({ measure, symbol: 'TST' })
    expect(out).not.toContain('NO DATA')
    expect(out).toContain('Export to spreadsheet')
    expect(out).toContain('Yahoo Finance daily closes, to 27 Oct 2026')
    expect(out).toContain('This describes the past, not what comes next.')
    expect(out).not.toMatch(/\b(buy|sell|hold|bullish|bearish|signal|overbought|oversold)\b/i)
    const rows = trendRows(workOut({ measure, symbol: 'TST' }, all).trend!, 'USD')
    expect(rows.length).toBe(measure === 'results' ? 2 : 253)
  })
  it('says why when there is nothing, and never a made-up figure', () => {
    expect(html({ measure: 'results', symbol: 'BHP.AX' })).toContain('[NO DATA: past results dates are free only for US companies]')
    expect(workOut({ measure: 'results', symbol: 'TST' }, from({ '/api/history?s=TST': history, '/api/sec/results?ticker=TST': { ...reports, reports: [] } })).why).toMatch(/no results reports/)
    expect(workOut({ measure: 'results', symbol: 'TST' }, from({ '/api/history?s=TST': history, '/api/sec/results?ticker=TST': 'unknown route' })).why).toMatch(/older than this app/)
    expect(workOut({ measure: 'rsi', symbol: 'TST' }, from({})).why).toBe('loading')
    expect(workOut({ measure: 'averages', symbol: 'TST' }, from({ '/api/history?s=TST': { ...history, days: history.days.slice(0, 20) } })).why).toMatch(/only 20 days/)
    const young = from({ '/api/history?s=TST': { ...history, days: history.days.slice(0, 80) } })
    expect(html({ measure: 'averages', symbol: 'TST' }, young)).toContain('[NO DATA: under 200 days of prices]')
  })
  it('the record: one share only', () => {
    const w = { id: 'wtre001', ticker: null, kind: 'trend', title: 'T', size: 'm', order: 1, by: 'app', created: '2026-12-27T00:00:00Z', updated: '2026-12-27T00:00:00Z', placed: '2026-12-27T00:00:00Z' }
    expect(okWidget({ ...w, settings: { measure: 'rsi', symbol: 'TST' } })).toBe(true)
    expect(okWidget({ ...w, settings: { measure: 'rsi', symbol: 'PORTFOLIO' } })).toBe(false)
  })
})
