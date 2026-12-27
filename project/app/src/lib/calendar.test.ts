// Coming dates (J17). Made-up research data; the bank dates are the real list in jobs/central-banks.json.
import { describe, expect, it } from 'vitest'
import { parseEarningsCsv, parseOverview, type ResearchFile } from '../finance/stockResearch'
import { BANKS, bankEvents, calendarEvents, calendarMessage, duePings, markSent, missingDates, perthOf, usReport } from './calendar'

const T = '2027-02-01T00:00:00Z'
const research = (reportDate: string, time: 'before-open' | 'after-close' | null = 'after-close'): ResearchFile => ({
  built: T, avDate: '2027-02-01', avCalls: 2, note: null,
  names: { NVDA: { earnings: { fetched: T, source: 'Alpha Vantage earnings calendar', reportDate, fiscalDateEnding: '2027-01-31', estimate: 0.85, currency: 'USD', time } } },
})
const NO_BANKS = { checked: '2027-02-01', banks: {}, meetings: [] }

describe('Perth dates', () => {
  it('a US after-close report is the next day in Perth, in US winter and summer time', () => {
    expect(usReport('2027-02-24', 'after-close')).toMatchObject({ perth: '2027-02-25' }) // New York UTC-5: 4 pm = 05:00 Perth
    expect(usReport('2027-02-24', 'after-close').when).toContain('05:00 Perth time')
    expect(usReport('2027-05-26', 'after-close')).toMatchObject({ perth: '2027-05-27' }) // UTC-4: 04:00 Perth
    expect(usReport('2027-05-26', 'after-close').when).toContain('04:00 Perth time')
    expect(usReport('2026-12-31', 'after-close').perth).toBe('2027-01-01')
  })
  it('a pre-market report is the same day; with no time the US date is shown and says so', () => {
    expect(usReport('2027-02-24', 'before-open')).toMatchObject({ perth: '2027-02-24' })
    expect(usReport('2027-02-24', null)).toMatchObject({ perth: '2027-02-24' })
    expect(usReport('2027-02-24', null).when).toContain('time of day not given')
  })
  it('Fed lands the next morning in Perth, the RBA the same day', () => {
    const ev = bankEvents()
    expect(ev.find((e) => e.id === 'bank|Fed|2027-01')).toMatchObject({ date: '2027-01-27', perth: '2027-01-28', expected: true })
    expect(ev.find((e) => e.id === 'bank|RBA|2027-02')).toMatchObject({ date: '2027-02-09', perth: '2027-02-09', expected: false })
    expect(ev.find((e) => e.id === 'bank|RBI|2027-02')).toMatchObject({ perth: '2027-02-05', expected: false })
    expect(perthOf('America/New_York', '2027-03-17', '14:00')).toEqual({ date: '2027-03-18', hm: '02:00' })
  })
  it('the bank list has one entry per bank and month (ids stay unique)', () => {
    const ids = bankEvents().map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const m of BANKS.meetings) expect(BANKS.banks[m.bank]).toBeDefined()
  })
})

describe('the list', () => {
  it('a moved date replaces the old one', () => {
    const at = (date: string) => calendarEvents({ tickers: ['NVDA'], research: research(date), today: '2027-02-01', banks: NO_BANKS })
    expect(at('2027-02-24').map((e) => e.perth)).toEqual(['2027-02-25'])
    const moved = at('2027-03-03')
    expect(moved.map((e) => e.perth)).toEqual(['2027-03-04'])
    expect(moved[0].id).toBe(at('2027-02-24')[0].id)
    expect(moved[0].expected).toBe(true)
  })
  it('leaves out past dates, keeps each bank’s next meeting, and works with nothing held', () => {
    const e = calendarEvents({ tickers: [], research: null, today: '2027-02-10' })
    expect(e.every((x) => x.kind === 'bank' && x.perth >= '2027-02-10')).toBe(true)
    expect(e.map((x) => x.id)).toContain('bank|RBA|2027-03')
    expect(e.map((x) => x.id)).not.toContain('bank|RBI|2027-02')
    expect(missingDates({ tickers: [], research: null, events: e })).toEqual([{ what: 'Reserve Bank of India', reason: expect.stringContaining('no later date') }])
  })
  it('lists dividend dates, and says why a name has none', () => {
    const r = research('2027-02-24')
    r.names.NVDA.overview = parseOverview({ Symbol: 'NVDA', ExDividendDate: '2027-03-03', DividendDate: '2027-03-25' }, T)!
    const tickers = ['NVDA', 'VAS.AX', 'AAPL']
    const e = calendarEvents({ tickers, research: r, today: '2027-02-01', banks: NO_BANKS })
    expect(e.map((x) => [x.kind, x.perth, x.expected])).toEqual([['results', '2027-02-25', true], ['exdiv', '2027-03-03', true], ['paid', '2027-03-25', true]])
    expect(missingDates({ tickers, research: r, events: e, banks: NO_BANKS })).toEqual([
      { what: 'VAS', reason: 'no free source for ASX dates' },
      { what: 'AAPL', reason: expect.stringContaining('not fetched yet') },
    ])
  })
  it('says it was checked on the Perth day, though the 06:37 research run is still yesterday in UTC', () => {
    const fetched = '2027-02-24T22:37:00Z' // 06:37 on 25 Feb in Perth
    const r = research('2027-03-10')
    r.names.NVDA.earnings!.fetched = fetched
    r.names.NVDA.overview = parseOverview({ Symbol: 'NVDA', ExDividendDate: '2027-03-03', DividendDate: '2027-03-25' }, fetched)!
    const e = calendarEvents({ tickers: ['NVDA'], research: r, today: '2027-02-25', banks: NO_BANKS })
    expect(e.map((x) => [x.kind, x.checked])).toEqual([['exdiv', '2027-02-25'], ['results', '2027-02-25'], ['paid', '2027-02-25']])
    const due = duePings(e, null, '2027-03-02')
    expect(calendarMessage(due, '2027-03-02').embeds![0].description).toContain('checked Thu 25 Feb')
  })
  it('reads the time of day from the earnings calendar', () => {
    const csv = 'symbol,name,reportDate,fiscalDateEnding,estimate,currency,timeOfTheDay\nAAA,A,2027-02-24,2027-01-31,1,USD,post-market\nBBB,B,2027-02-24,2027-01-31,1,USD,pre-market\nCCC,C,2027-02-24,2027-01-31,1,USD,\n'
    const got = parseEarningsCsv(csv, ['AAA', 'BBB', 'CCC'], '2027-02-01', T)!
    expect([got.AAA.time, got.BBB.time, got.CCC.time]).toEqual(['after-close', 'before-open', undefined])
  })
})

describe('one ping per event, the day before', () => {
  const events = (date: string) => calendarEvents({ tickers: ['NVDA'], research: research(date), today: '2027-02-01', banks: NO_BANKS })
  it('is due only the day before (Perth), once', () => {
    expect(duePings(events('2027-02-24'), null, '2027-02-23')).toHaveLength(0)
    const due = duePings(events('2027-02-24'), null, '2027-02-24')
    expect(due).toHaveLength(1)
    const state = markSent(null, due.map((d) => d.event), new Date('2027-02-24T03:00:00Z'))
    expect(duePings(events('2027-02-24'), state, '2027-02-24')).toHaveLength(0)
  })
  it('sends Monday’s date on Saturday, because nothing runs on a Sunday, and not again', () => {
    // US Sunday 28 Feb does not report; a before-open report on Monday 1 Mar is Monday in Perth
    const monday = calendarEvents({ tickers: ['NVDA'], research: research('2027-03-01', 'before-open'), today: '2027-02-27', banks: NO_BANKS })
    expect(duePings(monday, null, '2027-02-26')).toHaveLength(0) // Friday: not yet
    const due = duePings(monday, null, '2027-02-27') // Saturday
    expect(due).toHaveLength(1)
    expect(calendarMessage(due, '2027-02-27').content).toBe('Mon 1 Mar (Perth): 1 date')
    expect(duePings(monday, markSent(null, [due[0].event], new Date('2027-02-27T05:07:00Z')), '2027-02-28')).toHaveLength(0)
  })
  it('does not call a monthly or weekly payer’s next dividend "moved", but does call a few days’ shift that', () => {
    const at = (kind: 'ExDividendDate' | 'DividendDate', date: string, today: string) => {
      const r = research('2027-06-30')
      r.names.NVDA = { overview: parseOverview({ Symbol: 'NVDA', [kind]: date }, T)! }
      return duePings(calendarEvents({ tickers: ['NVDA'], research: r, today, banks: NO_BANKS }), { sent: { 'exdiv|NVDA': ['2027-03-01'], 'paid|NVDA': ['2027-03-01'] } }, today)
    }
    for (const kind of ['ExDividendDate', 'DividendDate'] as const) {
      expect(at(kind, '2027-04-01', '2027-03-31')).toMatchObject([{ movedFrom: null }]) // monthly
      expect(at(kind, '2027-03-29', '2027-03-28')).toMatchObject([{ movedFrom: null }]) // four weeks
      expect(at(kind, '2027-03-08', '2027-03-07')).toMatchObject([{ movedFrom: null }]) // weekly
      expect(at(kind, '2027-03-04', '2027-03-03')).toMatchObject([{ movedFrom: '2027-03-01' }])
    }
  })
  it('a date moved after its ping is pinged for the new date, saying it moved; next quarter is not "moved"', () => {
    const state = { sent: { 'results|NVDA|2027-01-31': ['2027-02-25'] } }
    expect(duePings(events('2027-03-03'), state, '2027-03-03')).toMatchObject([{ movedFrom: '2027-02-25' }])
    const msg = calendarMessage(duePings(events('2027-03-03'), state, '2027-03-03'), '2027-03-03')
    expect(msg.content).toBe('Tomorrow, Thu 4 Mar (Perth): 1 date')
    expect(msg.embeds![0].description).toContain('Moved: it was Thu 25 Feb')
    expect(msg.embeds![0].description).toContain('(expected)')
    expect(msg.embeds![0].footer!.text).toBe('Research only. Not financial advice.')
    expect(duePings(events('2027-04-28'), state, '2027-04-28')).toMatchObject([{ movedFrom: null }])
  })
})
