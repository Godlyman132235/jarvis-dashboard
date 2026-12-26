// The big investors job end to end: a made-up SEC quarter (zip files built here), made-up news, a fake GitHub.
import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { runInvestors } from '../../jobs/investors'
import { cusips, readQuarter, secDate, zipLinks } from '../../jobs/holdings13f'
import type { InvestorFile } from '../../app/src/finance/investors'
import { DataClient } from '../src/github'
import { validate } from '../src/validate'
import { FakeGithub } from './fakeGithub'

const PATH = 'research/investors.json'
const NOW = new Date('2026-12-26T00:00:00Z')

/** A small real zip: names in a folder, contents deflated, as the SEC's are. */
function zip(files: Record<string, string>): Buffer {
  const body: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const [name, text] of Object.entries(files)) {
    const [n, d] = [Buffer.from(name), deflateRawSync(Buffer.from(text))]
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(d.length, 18); local.writeUInt16LE(n.length, 26)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42)
    body.push(local, n, d); list.push(c, n); at += 30 + n.length + d.length
  }
  const dir = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...body, dir, end])
}
type Row = [cusip: string, value: number, shares: number, type?: string, putCall?: string]
interface Rep { cik: number; name: string; state?: string; n?: number; type?: string; amend?: string; period?: string; filed?: string; rows: Row[] }
const FILLER = (n: number): Row[] => Array.from({ length: n }, (_, i) => [`F${String(i).padStart(8, '0')}`, 40e6, 1e6])
const acc = (r: Rep) => `0001000000-26-${String(r.n ?? r.cik).padStart(6, '0')}`
function quarter(reps: Rep[], period = '30-SEP-2026'): Buffer {
  const t = (head: string[], rows: (string | number)[][]) => [head, ...rows].map((r) => r.join('\t')).join('\n') + '\n'
  return zip({
    'x/SUBMISSION.tsv': t(['ACCESSION_NUMBER', 'FILING_DATE', 'SUBMISSIONTYPE', 'CIK', 'PERIODOFREPORT'], reps.map((r) => [acc(r), r.filed ?? '13-NOV-2026', r.type ?? '13F-HR', String(r.cik).padStart(10, '0'), r.period ?? period])),
    'x/COVERPAGE.tsv': t(['ACCESSION_NUMBER', 'ISAMENDMENT', 'AMENDMENTTYPE', 'FILINGMANAGER_NAME', 'FILINGMANAGER_STATEORCOUNTRY'], reps.map((r) => [acc(r), '', r.amend ?? '', r.name, r.state ?? 'NY'])),
    'x/INFOTABLE.tsv': t(['ACCESSION_NUMBER', 'INFOTABLE_SK', 'CUSIP', 'VALUE', 'SSHPRNAMT', 'SSHPRNAMTTYPE', 'PUTCALL'], reps.flatMap((r) => r.rows.map(([c, v, s, k = 'SH', p = '']) => [acc(r), 1, c, v, s, k, p]))),
  })
}
const NVDA = '67066G104'
const FAILS = zip({ 'cnsfails202611b.txt': `SETTLEMENT DATE|CUSIP|SYMBOL|QUANTITY (FAILS)|DESCRIPTION|PRICE\n20261117|${NVDA}|NVDA|12|NVIDIA CORP|200.00\n20261117|084670702|BRKB|3|BERKSHIRE|500.00\n` })

describe('reading the SEC files', () => {
  it('ticker to CUSIP, however the ticker is written; links only from the SEC; its dates', () => {
    expect([...cusips([FAILS], ['NVDA', 'BRK-B', 'ZZZZ'])]).toEqual([[NVDA, 'NVDA'], ['084670702', 'BRK-B']])
    expect(zipLinks('<a href="/files/b_form13f.zip">x</a><a href="https://evil.example/a_form13f.zip">y</a><a href="/files/other.zip">z</a>', /form13f\.zip$/)).toEqual(['https://www.sec.gov/files/b_form13f.zip'])
    expect([secDate('30-SEP-2026'), secDate('2026-09-30')]).toEqual(['2026-09-30', null])
  })
  it('adds a manager’s lines up, leaves out options, bonds, old quarters and nonsense prices', async () => {
    const q = await readQuarter(quarter([
      { cik: 1, name: 'A', rows: [[NVDA, 200e6, 1e6], [NVDA, 100e6, 5e5], [NVDA, 900e6, 1e6, 'SH', 'Call'], [NVDA, 900e6, 1e6, 'PRN'], ...FILLER(9)] },
      { cik: 2, name: 'B', period: '30-JUN-2026', rows: [[NVDA, 200e6, 1e6]] },
      { cik: 3, name: 'In thousands', rows: [[NVDA, 200e3, 1e6]] },
      { cik: 4, name: 'C', rows: [[NVDA, 210e6, 1e6]] },
    ]), new Map([[NVDA, 'NVDA']]))
    expect(q.period).toBe('2026-09-30')
    expect(q.holders.get('NVDA')!.map((h) => [h.cik, h.shares, h.value, h.total, h.companies])).toEqual([['1', 1.5e6, 300e6, 660e6, 10], ['4', 1e6, 210e6, 210e6, 1]])
  })
  it('a corrected report replaces the first; one with new holdings adds on', async () => {
    const q = await readQuarter(quarter([
      { cik: 1, n: 10, name: 'A', rows: [[NVDA, 200e6, 1e6]] },
      { cik: 1, n: 11, name: 'A', type: '13F-HR/A', amend: 'RESTATEMENT', filed: '20-NOV-2026', rows: [[NVDA, 400e6, 2e6]] },
      { cik: 1, n: 12, name: 'A', type: '13F-HR/A', amend: 'NEW HOLDINGS', filed: '25-NOV-2026', rows: [[NVDA, 20e6, 1e5]] },
    ]), new Map([[NVDA, 'NVDA']]))
    expect(q.holders.get('NVDA')).toEqual([expect.objectContaining({ shares: 2.1e6, value: 420e6, filed: '2026-11-25', url: 'https://www.sec.gov/Archives/edgar/data/1/000100000026000012/0001000000-26-000012-index.htm' })])
  })
  it('a table without the expected columns is an error, not a guess', async () => {
    await expect(readQuarter(zip({ 'SUBMISSION.tsv': 'A\tB\n1\t2\n' }), new Map())).rejects.toThrow(/has no ACCESSION_NUMBER/)
  })
})

const ARTICLE = `<article><p>${'Shares of the chip maker rose again on Friday after a strong run this year, traders said. '.repeat(5)}</p><p>“Nvidia is still the one company that can supply chips at this scale,” said Jane Doe, a portfolio manager at Example Capital.</p></article>`
function world(o: { sec?: number; watch?: string[] } = {}) {
  const gh = new FakeGithub()
  gh.set('holdings/lots.json', [])
  gh.set('watchlist.json', (o.watch ?? ['NVDA', 'BHP.AX']).map((ticker) => ({ id: ticker, ticker, name: ticker === 'NVDA' ? 'NVIDIA' : ticker, industry: 'other', listed: true, tier: 'major', note: null, source: 's' })))
  gh.set('news/outlets.json', [{ id: 'x', name: 'Example Times' }])
  gh.set('news/stories.json', [{ id: 's', title: 't', section: 'finance', tickers: ['NVDA'], last: '2026-12-25T00:00:00Z', articles: [{ outlet: 'x', url: 'https://times.example/nvda', time: '2026-12-25T00:00:00Z', headline: 'h' }] }])
  const now = quarter([
    { cik: 5, name: 'BERKSHIRE HATHAWAY INC', rows: [[NVDA, 200e6, 1.1e6], ...FILLER(40)] },
    { cik: 6, name: 'New Picker LLC', rows: [[NVDA, 180e6, 1e6], ...FILLER(40)] },
  ])
  const before = quarter([{ cik: 5, name: 'BERKSHIRE HATHAWAY INC', rows: [[NVDA, 190e6, 1e6], ...FILLER(40)] }, { cik: 6, name: 'New Picker LLC', rows: FILLER(40) }], '30-JUN-2026')
  const asked: string[] = []
  const get = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url)
    asked.push(u)
    if (u === 'https://times.example/nvda') return new Response(ARTICLE, { headers: { 'content-type': 'text/html' } })
    if (o.sec) return new Response('no', { status: o.sec })
    expect(new Headers(init?.headers).get('User-Agent')).toContain('me@example.com')
    if (u.endsWith('form-13f-data-sets')) return new Response('<a href="/files/new_form13f.zip">a</a><a href="/files/old_form13f.zip">b</a>')
    if (u.endsWith('fails-deliver-data')) return new Response('<a href="/files/cnsfails202611b.zip">a</a>')
    const bytes = u.endsWith('new_form13f.zip') ? now : u.endsWith('old_form13f.zip') ? before : FAILS
    return new Response(new Uint8Array(bytes))
  }) as typeof fetch
  const run = (env: Record<string, string> = { SEC_CONTACT: 'me@example.com' }) => runInvestors(new DataClient({ token: 't', fetch: gh.fetch }), { now: NOW, fetch: get, env, log: () => {}, pauseMs: 0 })
  return { gh, asked, run }
}

describe('runInvestors', () => {
  it('saves holders with both dates, a real quote, and why an ASX share has no holders', async () => {
    const w = world()
    await w.run()
    const f = w.gh.json<InvestorFile>(PATH)
    expect(validate(PATH, f)).toBeNull()
    expect(f).toMatchObject({ period: '2026-09-30', set: 'https://www.sec.gov/files/new_form13f.zip', note: null })
    expect(f.names.NVDA.holders).toEqual([
      expect.objectContaining({ name: 'Berkshire Hathaway Inc', kind: 'value', filed: '2026-11-13', change: { kind: 'added', pct: 10 }, companies: 41 }),
      expect.objectContaining({ name: 'New Picker LLC', kind: 'other', change: { kind: 'new', pct: null } }),
    ])
    expect(f.names.NVDA.quotes).toEqual([{ text: 'Nvidia is still the one company that can supply chips at this scale', who: 'Jane Doe', role: 'portfolio manager at Example Capital', source: 'Example Times', url: 'https://times.example/nvda', published: '2026-12-25' }])
    expect(f.names['BHP.AX']).toMatchObject({ holders: [], quotes: [], why: expect.stringContaining('Australian fund managers') })
  })
  it('the next day opens nothing twice and keeps everything', async () => {
    const w = world()
    const first = await w.run()
    w.asked.length = 0
    const second = await w.run()
    expect(w.asked).toEqual(['https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets'])
    expect(second.names).toEqual(first.names)
  })
  it('the SEC refusing, or no contact address: says so, keeps the quotes, makes up no holders', async () => {
    const w = world({ sec: 403 })
    expect(await w.run()).toMatchObject({ note: 'holdings not refreshed: the SEC answered 403', names: { NVDA: { holders: [], why: null, quotes: [{ who: 'Jane Doe' }] } } })
    const x = world()
    expect((await x.run({})).note).toContain('SEC_CONTACT')
    expect(x.asked.some((u) => u.includes('sec.gov'))).toBe(false)
  })
  it('a share with a saved letter gets its quotes; one with none stays empty', async () => {
    const w = world({ watch: ['AAPL', 'TSLA'] })
    const f = await w.run()
    expect(f.names.AAPL.quotes.map((q) => q.who)).toEqual(['Gregory E. Abel', 'Fundsmith'])
    expect(f.names.TSLA.quotes).toEqual([])
  })
})
