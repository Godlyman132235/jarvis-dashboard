// Possible reasons behind insider and politician trades, with a fake SEC, House Clerk and data repo (no live calls).
import { describe, expect, it } from 'vitest'
import type { Store } from '../../jobs/insiders'
import { committeeReason, filingReasons, houseNoteReasons, parseMembers, pickTrades, runReasons } from '../../jobs/reasons'
import { companyRows, politicianRows, type CompanyTrade, type PoliticianReport } from '../../app/src/finance/insiders'
import type { PtrAnswer } from '../../app/src/finance/houseTrades'
import { REASONS, type ReasonsFile } from '../../app/src/finance/reasons'
import { validate } from '../src/validate'

const NOW = new Date('2026-12-18T03:23:00Z')
const CONTACT = 'contact@example.com'
const acc = (n: number) => `0001234567-26-${String(n).padStart(6, '0')}`

const company = (n: number, o: Partial<CompanyTrade> = {}): CompanyTrade => ({
  acc: acc(n), cik: 100 + n, ticker: `T${n}`, company: `Co ${n}`, who: `Person ${n}`, role: 'Director', group: 'director',
  side: 'sell', date: '2026-12-15', filed: '2026-12-17', shares: 100, price: 10, value: 1000, ...o,
})
const report = (o: Partial<PoliticianReport> = {}): PoliticianReport => ({
  doc: '20034567', year: 2026, filed: '2026-12-10', name: 'Hon. Jane Doe', district: 'CA12', scanned: false,
  trades: [{ ticker: 'AERO', cik: 900, asset: 'Aero Co', kind: 'ST', type: 'buy', date: '2026-12-01', min: 1001, max: 15000, owner: 'self', note: null, amended: false }], ...o,
})
const PLAN_NOTE = 'The sales were effected pursuant to a Rule 10b5-1 trading plan adopted by the reporting person on March 5, 2026.'
const form4 = (o: { note?: string; box?: string; code?: string } = {}) => `<SEC-DOCUMENT><XML><ownershipDocument><aff10b5One>${o.box ?? '0'}</aff10b5One>
<nonDerivativeTable><nonDerivativeTransaction><transactionDate><value>2026-12-15</value></transactionDate><transactionCoding><transactionCode>${o.code ?? 'S'}</transactionCode></transactionCoding>
<transactionAmounts><transactionShares><value>100</value>${o.note ? '<footnoteId id="F1"/>' : ''}</transactionShares></transactionAmounts></nonDerivativeTransaction></nonDerivativeTable>
<footnotes>${o.note ? `<footnote id="F1">${o.note}</footnote>` : ''}</footnotes></ownershipDocument></XML></SEC-DOCUMENT>`

const MEMBERS = `<MemberData publish-date="December 3, 2026"><title-info><congress-num>119</congress-num></title-info><members><member><statedistrict>CA12</statedistrict><member-info><bioguideID>D000001</bioguideID><lastname>Doe</lastname></member-info><committee-assignments><committee comcode="AS00" rank="2"/></committee-assignments></member></members>
<committees><committee type="standing" comcode="AS00"><committee-fullname>Committee on Armed Services</committee-fullname></committee></committees></MemberData>`

interface Filed { form: string; date: string; items?: string }
const submissions = (filed: Filed[], sic = '3721') => ({
  sic, sicDescription: 'Aircraft',
  filings: { recent: { form: filed.map((f) => f.form), filingDate: filed.map((f) => f.date), accessionNumber: filed.map((_, i) => acc(500 + i)), items: filed.map((f) => f.items ?? '') } },
})
/** nothing near the trade, and the list reaches far enough back to say so */
const QUIET: Filed[] = [{ form: '8-K', date: '2026-01-05', items: '8.01' }]

function world(o: { companies?: CompanyTrade[]; reports?: PoliticianReport[]; files?: Record<string, unknown>; subs?: Record<number, ReturnType<typeof submissions>>; xml?: Record<number, string>; fail?: (url: string) => number | null; note?: { description?: string; comments?: string; assetType?: string }; pdfDown?: () => boolean }) {
  const files = new Map<string, string>(Object.entries({
    'market/insiders/companies.json': { trades: o.companies ?? [] },
    'market/insiders/politicians.json': { reports: o.reports ?? [] },
    ...o.files,
  }).map(([p, d]) => [p, JSON.stringify(d)]))
  const calls: { url: string; ua: string | null }[] = []
  const logs: string[] = []
  const store: Store = {
    readJson: async <T>(p: string) => ({ data: files.has(p) ? (JSON.parse(files.get(p)!) as T) : null }),
    writeText: async (p, t) => void files.set(p, t),
  }
  const f = (async (u: string, init?: RequestInit) => {
    const url = String(u)
    calls.push({ url, ua: new Headers(init?.headers).get('User-Agent') })
    const bad = o.fail?.(url)
    if (bad) return new Response('no', { status: bad })
    if (url.includes('MemberData')) return new Response(MEMBERS)
    const cik = /submissions\/CIK0*(\d+)\.json/.exec(url)
    if (cik) return Response.json(o.subs?.[Number(cik[1])] ?? submissions(QUIET))
    const path = /data\/(\d+)\//.exec(url)!
    return new Response(o.xml?.[Number(path[1])] ?? form4())
  }) as typeof fetch
  const readReport = async (year: number, doc: string): Promise<PtrAnswer> => {
    if (o.pdfDown?.()) throw new Error('House Clerk answered 503')
    const lines = o.reports!.find((r) => r.doc === doc)!.trades.map((t) => ({ date: t.date, assetType: o.note?.assetType ?? t.kind, description: o.note?.description ?? null, comments: o.note?.comments ?? null }))
    return { doc, year, trades: lines as PtrAnswer['trades'], scanned: false, source: 'https://x', fetched: NOW.toISOString() }
  }
  const run = async (extra = {}) => {
    await runReasons(store, { now: NOW, fetch: f, env: { SEC_CONTACT: CONTACT }, log: (s) => logs.push(s), secGapMs: 0, houseGapMs: 0, readReport, ...extra })
    const file = JSON.parse(files.get(REASONS)!) as ReasonsFile
    expect(validate(REASONS, file)).toBeNull()
    for (const r of Object.values(file.trades).flat()) expect(r).toMatchObject({ url: expect.stringMatching(/^https:\/\//), date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })
    return file
  }
  return { run, calls, logs, files }
}
const key = (n: number) => `${acc(n)}|sell|2026-12-15`

describe('possible reasons job', () => {
  it('labels a planned sale, with the filing as its link and date', async () => {
    const w = world({ companies: [company(1)], xml: { 101: form4({ box: '1', note: PLAN_NOTE }) } })
    const file = await w.run()
    expect(file.trades[key(1)]).toEqual([{
      text: 'Planned sale: the report says it was made under a trading plan set up in advance (Rule 10b5-1), adopted March 5, 2026',
      url: 'https://www.sec.gov/Archives/edgar/data/101/000123456726000001/0001234567-26-000001-index.htm', date: '2026-12-17',
    }])
  })

  it('a trade with nothing public is recorded as looked up with nothing found', async () => {
    const file = await world({ companies: [company(1)] }).run()
    expect(file.trades[key(1)]).toEqual([])
    expect(file.note).toBeNull()
  })

  it('results, committee seat and news from before the trade, each dated and linked; nothing from the same day or later', async () => {
    const recent = report({ filed: '2026-12-18', trades: [{ ...report().trades[0], date: '2026-12-17' }] }) // stories.json holds 48 hours
    const stories = [{ tickers: ['AERO'], articles: [
      { outlet: 'bbc', headline: 'Aero wins order', url: 'https://example.com/a', time: '2026-12-16T15:00:00Z' },
    ] }, { tickers: ['AERO'], articles: [{ outlet: 'bbc', headline: 'Later news', url: 'https://example.com/b', time: '2026-12-17T15:00:00Z' }] }]
    const w = world({
      reports: [recent],
      subs: { 900: submissions([{ form: '8-K', date: '2026-12-17', items: '5.02' }, { form: '8-K', date: '2026-11-20', items: '2.02,9.01' }, ...QUIET]) },
      files: { 'news/stories.json': stories, 'news/outlets.json': [{ id: 'bbc', name: 'BBC' }], 'watchlist.json': [{ ticker: 'AERO' }] },
    })
    const list = (await w.run()).trades['20034567|0']
    expect(list.map((r) => [r.text, r.date])).toEqual([
      ['Recent results: the company announced results shortly before this trade', '2026-11-20'],
      ['Committee seat (as listed on the date shown): sits on the House Committee on Armed Services, whose work covers this company’s industry (Aircraft)', '2026-12-03'],
      ['In the news: “Aero wins order” (BBC)', '2026-12-16'],
    ])
    expect(list[1].url).toBe('https://clerk.house.gov/members/D000001')
  })

  it('a source that fails leaves the trade unchecked, never "nothing found", and it is tried again', async () => {
    let down = true
    const w = world({ companies: [company(1)], reports: [report()], fail: (u) => (down && (u.includes('MemberData') || u.includes('/Archives/')) ? 500 : null) })
    const first = await w.run()
    expect(first.trades).toEqual({})
    expect(first.note).toMatch(/500/)
    down = false
    expect(Object.keys((await w.run()).trades)).toEqual([key(1), '20034567|0'])
  })

  it('labels a planned House sale from the report’s own note, filed after the trade', async () => {
    const sale = report({ trades: [{ ...report().trades[0], type: 'sell' }] })
    const file = await world({ reports: [sale], note: { comments: 'Sold under a pre-arranged trading plan.' } }).run()
    expect(file.trades['20034567|0'][0]).toEqual({
      text: 'Planned sale: the report’s own note says “Sold under a pre-arranged trading plan.”',
      url: 'https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/20034567.pdf', date: '2026-12-10',
    })
  })

  it('quotes any House note, and names the kind only when the note says it', () => {
    const at = { url: 'https://x', date: '2026-12-10' }
    const read = (comments: string | null, assetType = 'ST', description: string | null = null) => houseNoteReasons({ comments, assetType, description }, 'sell', at).map((r) => r.text.split(/[:“]/)[0].trim())
    expect(read('Shares sold to pay taxes.')).toEqual(['Tax'])
    expect(read('Trade made by my financial advisor without my input.')).toEqual(['Adviser or managed account'])
    expect(read('Automatic dividend reinvestment.')).toEqual(['Dividend reinvestment'])
    expect(read('Sold to buy a house.')).toEqual(['The report’s own note says'])
    expect(read('This was not part of a trading plan.')).toEqual(['The report’s own note says'])
    expect(read(null)).toEqual([])
    expect(read(null, 'OP', '50 call options, strike $120')).toEqual([])
  })

  it('never says "nothing found" for a House trade whose report or committee seat could not be checked', async () => {
    let down = true
    const w = world({ reports: [report()], subs: { 900: submissions(QUIET, '5812') }, pdfDown: () => down }) // restaurants: no seat applies
    expect((await w.run()).trades).toEqual({})
    down = false
    expect((await w.run()).trades).toEqual({ '20034567|0': [] })
    expect((await world({ reports: [report({ name: 'Hon. Someone Else' })] }).run()).trades).toEqual({})
  })

  it('adds a company announcement from the two weeks before', async () => {
    const file = await world({ companies: [company(1)], subs: { 101: submissions([{ form: '8-K', date: '2026-12-10', items: '5.02' }, ...QUIET]) } }).run()
    expect(file.trades[key(1)].map((r) => [r.text, r.date])).toEqual([['Company news: it announced a change of directors or top managers', '2026-12-10']])
  })

  it('quotes a purpose written on a Form 4', () => {
    const [r] = filingReasons(form4({ note: 'Sold for diversification purposes.' }), 'sell', '2026-12-15', { url: 'https://x', date: '2026-12-17' })
    expect(r.text).toBe('The report’s own note: “Sold for diversification purposes.”')
  })

  it('does not say "nothing found" when the SEC list does not reach back far enough', async () => {
    const file = await world({ companies: [company(1)], subs: { 101: submissions([{ form: '4', date: '2026-12-14' }]) } }).run()
    expect(file.trades).toEqual({})
  })

  it('looks up his companies first within the limit, asks each thing once, and keeps what it has', async () => {
    const w = world({
      companies: [company(1, { value: 9e9 }), company(2, { value: 1 }), company(3, { cik: 102, ticker: 'T2' })],
      files: { 'holdings/lots.json': [{ ticker: 'T2' }] },
    })
    const first = await w.run({ maxCompanies: 1 })
    expect(Object.keys(first.trades).sort()).toEqual([key(2), key(3)]) // both are his company (number 102); the huge other one waits
    const asked = w.calls.length
    const second = await w.run()
    expect(Object.keys(second.trades)).toHaveLength(3)
    expect(w.calls.length - asked).toBe(2)
    expect(w.logs.join(' ')).not.toContain('T2') // the log never names his shares
  })

  it('stops when the SEC refuses, and without a contact address asks nobody', async () => {
    const w = world({ companies: [company(1), company(2)], fail: () => 403 })
    const file = await w.run()
    expect(w.calls).toHaveLength(1)
    expect(file.trades).toEqual({})
    expect(file.note).toMatch(/refused/)
    const none = world({ companies: [company(1)] })
    expect((await none.run({ env: {} })).note).toMatch(/SEC_CONTACT/)
    expect(none.calls).toHaveLength(0)
  })

  it('the contact address goes to the SEC only, and into no file', async () => {
    const w = world({ companies: [company(1)], reports: [report()] })
    await w.run()
    for (const c of w.calls) expect(!!c.ua?.includes(CONTACT)).toBe(c.url.includes('sec.gov'))
    expect([...w.files.values()].join('')).not.toContain(CONTACT)
  })

  it('forgets trades that left the lists', async () => {
    const w = world({ files: { [REASONS]: { built: NOW.toISOString(), note: null, trades: { [key(9)]: [] } } } })
    expect((await w.run()).trades).toEqual({})
  })

  it('reads the plan and tax notes only for the lines they belong to', () => {
    const at = { url: 'https://x', date: '2026-12-17' }
    const read = (x: string) => filingReasons(x, 'sell', '2026-12-15', at).map((r) => r.text.split(':')[0])
    expect(read(form4({ box: '1' }))).toEqual(['Planned sale'])
    expect(read(form4({ note: 'These shares were sold to cover tax obligations on vesting.' }))).toEqual(['Tax'])
    expect(read(form4({ note: 'These sales were not made pursuant to a Rule 10b5-1 plan.' }))).toEqual([])
    expect(read(form4({ note: PLAN_NOTE, code: 'M' }))).toEqual([]) // the plan note sits on another line
    expect(() => filingReasons('<html>Undeclared Automated Tool</html>', 'sell', '2026-12-15', at)).toThrow()
  })

  it('a committee seat counts only for the right member, industry and Congress', () => {
    const m = parseMembers(MEMBERS)
    const who = { district: 'CA12', name: 'Jane Doe', date: '2026-12-01' }
    expect(committeeReason(m, who, { sic: '3721' })).not.toBeNull()
    expect(committeeReason(m, who, { sic: '5812' })).toBeNull() // restaurants are not armed services
    expect(committeeReason(m, { ...who, name: 'John Smith' }, { sic: '3721' })).toBeNull()
    expect(committeeReason(m, { ...who, date: '2024-12-01' }, { sic: '3721' })).toBeNull()
  })

  it('picks buys and sales with a company behind them', () => {
    const rows = [...companyRows({ trades: [company(1)] }), ...politicianRows({ reports: [report({ trades: [{ ...report().trades[0], type: 'exchange' }, { ...report().trades[0], cik: null }] })] })]
    expect(pickTrades(rows.slice(0, 1), rows.slice(1), { tickers: new Set(), ciks: new Set() }).map((r) => r.key)).toEqual([key(1)])
  })
})
