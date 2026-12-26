// The reasons line under a trade: shown with links and dates, "no public reason found" only when looked up.
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Row } from './insiders'
import { reasonKey, type ReasonsFile } from './reasons'

let file: ReasonsFile | null = null
vi.mock('./useInsiders', () => ({ useReasons: () => file, useInsiders: () => ({}), useMyTickers: () => new Set() }))
const { InsiderTable } = await import('./InsiderTrades')

const row = (o: Partial<Row>): Row => ({
  key: 'k', group: 'ceo', who: 'Jane Doe', role: 'CEO', ticker: 'AAPL', cik: 1, company: 'Apple', side: 'sell', what: 'Sale', date: '2026-12-15', filed: '2026-12-17',
  shares: 1, price: 1, value: 1, amount: null, size: 1, after: null, note: null, url: 'https://www.sec.gov/Archives/edgar/data/1/000123456726000001/x.xml', ...o,
})
const show = (rows: Row[]) => renderToStaticMarkup(<InsiderTable rows={rows} />)

describe('possible reasons under a trade', () => {
  it('shows each reason with its date and link, says when none was found, and nothing when not looked up', () => {
    file = { built: '', note: null, trades: { a: [{ text: 'Planned sale: under a plan', url: 'https://www.sec.gov/plan', date: '2026-12-17' }], b: [] } }
    const text = show([row({ key: 'a' }), row({ key: 'b' }), row({ key: 'c' })])
    expect(text.match(/Possible reasons, not known/g)).toHaveLength(2) // nothing under the trade not looked up
    expect(text.match(/no public reason found/g)).toHaveLength(1)
    expect(text).toContain('no public reason found in the report’s notes or company filings<') // says what was looked in, not news
    expect(show([row({ key: 'b', group: 'politician' })])).toContain('in the report’s notes, company filings or committee seats')
    expect(text).toContain('Planned sale: under a plan')
    expect(text).toMatch(/href="https:\/\/www\.sec\.gov\/plan"[^>]*>2026-12-17/)
  })

  it('matches a stock page’s live SEC lines to the saved trade, once per trade', () => {
    const live = (key: string) => row({ key })
    expect(reasonKey(live('live|u|0'))).toBe('0001234567-26-000001|sell|2026-12-15')
    expect(reasonKey(row({ key: 'live|u|1', side: 'other' }))).toBeNull()
    file = { built: '', note: null, trades: { '0001234567-26-000001|sell|2026-12-15': [] } }
    expect(show([live('live|u|0'), live('live|u|1')]).match(/no public reason found/g)).toHaveLength(1)
  })

  it('says nothing at all before the job has run', () => {
    file = null
    expect(show([row({ key: 'a' })])).not.toMatch(/Possible reasons|no public reason/)
  })
})
