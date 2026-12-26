// Who is shown for a share, and which quotes count. A quote must be word for word, by an investor, about the company.
import { describe, expect, it } from 'vitest'
import letters from '../../../jobs/investor-letters.json'
import { changeOf, kindGap, kindOf, mergeQuotes, pickHolders, quotesIn, tidyName, type Candidate, type InvestorQuote } from './investors'

const c = (o: Partial<Candidate>): Candidate => ({ cik: '1', name: 'Some Partners LLC', state: 'NY', shares: 100, value: 50e6, total: 2e9, companies: 40, change: null, filed: '2026-11-14', url: 'https://www.sec.gov/x', ...o })

describe('who is shown', () => {
  it('chooses by who really holds it: index funds, one-company owners and specks are left out', () => {
    const got = pickHolders([
      c({ cik: '1', name: 'VANGUARD GROUP INC', companies: 4000, value: 300e9, total: 6e12 }),
      c({ cik: '2', name: 'Founder Family Trust', companies: 6, value: 9e9, total: 10e9 }),
      c({ cik: '3', name: 'Tiny Adviser', value: 5e6, total: 100e6 }),
      c({ cik: '4', name: 'Speck Capital', value: 1e6, total: 5e9 }),
      c({ cik: '5', name: 'Picker Capital', value: 400e6, total: 4e9 }),
      c({ cik: '6', name: 'BERKSHIRE HATHAWAY INC', state: 'NE', value: 60e9, total: 300e9, companies: 41 }),
    ])
    expect(got.map((h) => h.cik)).toEqual(['6', '5'])
    expect(got[0]).toMatchObject({ name: 'Berkshire Hathaway Inc', kind: 'value', weight: 20 })
    expect(got[0]).not.toHaveProperty('total')
  })
  it('keeps room for all four kinds he picked, two of each at most', () => {
    const got = pickHolders([
      ...Array.from({ length: 9 }, (_, i) => c({ cik: `9${i}`, name: `Other ${i}`, value: 90e6 })),
      ...['Baupost Group LLC', 'Dodge & Cox', 'Harris Associates L P', 'Coatue Management', 'Third Point LLC'].map((name, i) => c({ cik: `1${i}`, name })),
      c({ cik: '30', name: 'Sydney Funds Ltd', state: 'C3', total: 300e6, value: 20e6 }),
    ])
    expect(got).toHaveLength(8)
    expect(got.map((h) => h.kind)).toEqual(['value', 'value', 'growth', 'hedge', 'australian', 'other', 'other', 'other'])
    expect(kindGap(got)).toBeNull()
  })
  it('says which kinds are missing, and that Australia is a gap in the reports', () => {
    expect(kindGap(pickHolders([c({ name: 'Coatue Management' })]))).toMatch(/No long-term value, big hedge fund investor.*No Australian fund manager.*gap, not proof/)
  })
  it('labels by name or address; other names stay plain', () => {
    expect(kindOf('PERSHING SQUARE CAPITAL MANAGEMENT, L.P.', 'NY')).toBe('hedge')
    expect(kindOf('Anything Pty Ltd', 'C3')).toBe('australian')
    expect(kindOf('My Berkshire Hathaway Fans', 'NE')).toBe('other')
    expect(tidyName('BAUPOST GROUP LLC/MA')).toBe('Baupost Group LLC/Ma')
    expect(tidyName('Dodge & Cox')).toBe('Dodge & Cox')
  })
  it('change on the quarter before: a split or a missing report is "not known", never a made-up jump', () => {
    expect(changeOf(110, 100, true, 1)).toEqual({ kind: 'added', pct: 10 })
    expect(changeOf(50, 100, true, 1)).toEqual({ kind: 'cut', pct: -50 })
    expect(changeOf(100, 100, true, null)).toEqual({ kind: 'same', pct: 0 })
    expect(changeOf(100, null, true, 1)).toEqual({ kind: 'new', pct: null })
    expect(changeOf(100, null, false, 1)).toBeNull()
    expect(changeOf(1000, 100, true, 10)).toBeNull()
  })
})

const at = { source: 'Test News', url: 'https://news.example/a', published: '2026-12-20' }
const Q = 'Nvidia is still the only company that can ship chips at this scale'
describe('quotes in an article', () => {
  it('takes the exact words, the person and their job', () => {
    expect(quotesIn(`Shares rose. “${Q},” said Jane Q. Doe, a portfolio manager at Example Capital. More text.`, 'NVIDIA', at)).toEqual([{ text: Q, who: 'Jane Q. Doe', role: 'portfolio manager at Example Capital', ...at }])
    expect(quotesIn(`"${Q}," Mark O'Neil, chief investment officer at Example Funds, told Test News.`, 'Nvidia', at)[0]).toMatchObject({ who: "Mark O'Neil", role: 'chief investment officer at Example Funds' })
  })
  it('skips anything not clearly an investor talking about this company', () => {
    const none = (t: string, name = 'Nvidia') => expect(quotesIn(t, name, at)).toEqual([])
    none(`“${Q},” said Jane Doe, an analyst at Example Bank.`)
    none(`“${Q},” said Jane Doe, chief executive of Nvidia.`)
    none(`“${Q},” said Jane Doe, a former portfolio manager at Example Capital.`)
    none(`“${Q},” said a portfolio manager at Example Capital.`)
    none('“They are still the only company that can ship chips at this scale,” said Jane Doe, a portfolio manager at Example Capital. She was asked about Nvidia.')
    none(`“${Q}.” Shares closed higher. Jane Doe is a portfolio manager at Example Capital.`)
    none('“Getting a travel visa for the conference took me about three months,” said Jane Doe, a fund manager at Example Capital.', 'Visa')
    // the words between two quotes are not a quote
    none(`He said "no comment" and Nvidia shares moved a lot in the afternoon, traders thought it was "odd," said Jane Doe, a fund manager at Example Capital.`)
  })
  it('newest first, no repeats, a year of news; letters stay with their old date', () => {
    const q = (text: string, published: string): InvestorQuote => ({ text, who: 'A', role: 'fund manager', source: 's', url: 'https://x.example', published })
    expect(mergeQuotes([q('letter', '2024-02-24')], [q('a', '2026-12-01'), q('a', '2026-12-01'), q('old', '2025-01-01'), q('b', '2026-12-20')], '2026-12-26').map((x) => x.text)).toEqual(['b', 'a', 'letter'])
  })
  it('every saved letter quote has a person, a date and an https link', () => {
    for (const q of Object.values(letters).flat()) {
      expect(q.url).toMatch(/^https:\/\/\S+\.pdf$/)
      expect(q.published).toMatch(/^\d{4}-\d{2}(-\d{2})?$/)
      expect(q.who && q.role && q.source).toBeTruthy()
    }
  })
})
