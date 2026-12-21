// The insider trades job end to end with a fake SEC, a fake House Clerk and a fake GitHub (no live calls).
import { describe, expect, it } from 'vitest'
import { COMPANIES, easternDay, listed, POLITICIANS, runInsiders, STATE, tradesOf, type Store } from '../../jobs/insiders'
import type { CompanyFile, PoliticianFile } from '../../app/src/finance/insiders'
import { validate } from '../src/validate'

const NOW = new Date('2026-12-18T03:23:00Z') // Thu 17 Dec, 10:23pm in New York
const CONTACT = 'contact@example.com'
const acc = (n: number) => `0001234567-26-${String(n).padStart(6, '0')}`

interface Fake { n: number; day: string; code?: string; price?: string; type?: string; who?: string; shares?: number; bad?: number }
const xml = (r: Fake) => `<?xml version="1.0"?><ownershipDocument><documentType>${r.type ?? '4'}</documentType>
<issuer><issuerCik>0000320193</issuerCik><issuerName>Apple &amp; Co</issuerName><issuerTradingSymbol>AAPL</issuerTradingSymbol></issuer>
<reportingOwner><reportingOwnerId><rptOwnerName>${r.who ?? `Person ${r.n}`}</rptOwnerName></reportingOwnerId><reportingOwnerRelationship><isOfficer>1</isOfficer><officerTitle>Chief Executive Officer</officerTitle></reportingOwnerRelationship></reportingOwner>
<nonDerivativeTable><nonDerivativeTransaction><transactionDate><value>2026-12-15</value></transactionDate><transactionCoding><transactionCode>${r.code ?? 'S'}</transactionCode></transactionCoding>
<transactionAmounts><transactionShares><value>${r.shares ?? 100}</value></transactionShares><transactionPricePerShare>${r.price ?? '<value>10.5</value><footnoteId id="F1"/>'}</transactionPricePerShare></transactionAmounts></nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>`

const EMPTY_ZIP = (() => {
  const name = new TextEncoder().encode('2026FD.xml')
  const body = new TextEncoder().encode('<FinancialDisclosure></FinancialDisclosure>')
  const b = new Uint8Array(30 + name.length + body.length)
  const v = new DataView(b.buffer)
  v.setUint32(0, 0x04034b50, true)
  v.setUint32(18, body.length, true)
  v.setUint32(22, body.length, true)
  v.setUint16(26, name.length, true)
  b.set(name, 30)
  b.set(body, 30 + name.length)
  return b
})()

function world(reports: Fake[]) {
  const files = new Map<string, string>()
  const calls: { url: string; ua: string | null }[] = []
  const store: Store = {
    readJson: async <T>(p: string) => ({ data: files.has(p) ? (JSON.parse(files.get(p)!) as T) : null }),
    writeText: async (p, t) => void files.set(p, t),
  }
  const f = (async (u: string, init?: RequestInit) => {
    const url = String(u)
    calls.push({ url, ua: new Headers(init?.headers).get('User-Agent') })
    if (url.includes('disclosures-clerk')) return new Response(EMPTY_ZIP)
    if (url.includes('efts.sec.gov')) {
      const q = new URL(url).searchParams
      const day = reports.filter((r) => r.day === q.get('startdt'))
      const from = Number(q.get('from'))
      const hits = day.slice(from, from + 100).map((r) => ({ _id: `${acc(r.n)}:form4.xml`, _source: { adsh: acc(r.n), ciks: ['0009999999', '0000320193'], file_type: r.type ?? '4', file_date: r.day } }))
      return Response.json({ hits: { total: { value: day.length }, hits } })
    }
    const r = reports.find((x) => url.includes(acc(x.n).replace(/-/g, '')))!
    return r.bad ? new Response('no', { status: r.bad }) : new Response(xml(r))
  }) as typeof fetch
  const run = (o = {}) => runInsiders(store, { now: NOW, fetch: f, env: { SEC_CONTACT: CONTACT }, log: () => {}, secGapMs: 0, houseGapMs: 0, ...o })
  const read = <T>(p: string) => JSON.parse(files.get(p)!) as T
  return { run, read, calls, files, sec: () => calls.filter((c) => c.url.includes('sec.gov')) }
}

describe('insider trades job', () => {
  it('collects buys and sales only, priced despite a footnote, and every file passes its schema', async () => {
    const w = world([{ n: 1, day: '2026-12-17' }, { n: 2, day: '2026-12-16', code: 'A' }, { n: 3, day: '2026-12-16', code: 'P', price: '<footnoteId id="F1"/>' }])
    await w.run()
    const c = w.read<CompanyFile>(COMPANIES)
    expect(c.trades).toEqual([
      { acc: acc(1), cik: 320193, ticker: 'AAPL', company: 'Apple & Co', who: 'Person 1', role: 'Chief Executive Officer', group: 'ceo', side: 'sell', date: '2026-12-15', filed: '2026-12-17', shares: 100, price: 10.5, value: 1050 },
      expect.objectContaining({ acc: acc(3), side: 'buy', shares: 100, price: null, value: null }),
    ])
    expect([c.unread, c.note]).toEqual([0, null])
    for (const p of [COMPANIES, POLITICIANS, STATE]) expect(validate(p, w.read(p)), p).toBeNull()
    expect(w.sec().every((x) => x.ua?.includes(CONTACT))).toBe(true)
    expect(w.calls.filter((x) => !x.url.includes('sec.gov')).some((x) => x.ua?.includes(CONTACT))).toBe(false) // the address goes to the SEC only
    expect([...w.files.values()].join('')).not.toContain(CONTACT)
  })

  it('without a contact address it asks the SEC nothing, keeps the old list and says why', async () => {
    const w = world([{ n: 1, day: '2026-12-17' }])
    await w.run()
    const before = w.sec().length
    await w.run({ env: {} })
    expect(w.sec().length).toBe(before)
    const c = w.read<CompanyFile>(COMPANIES)
    expect(c.trades).toHaveLength(1)
    expect(c.note).toMatch(/SEC_CONTACT/)
  })

  it('opens each report once, pages through a busy day, and fills up over several runs', async () => {
    const w = world(Array.from({ length: 230 }, (_, i) => ({ n: i + 1, day: '2026-12-17' })))
    const opened = () => w.sec().filter((c) => c.url.includes('/Archives/')).length
    await w.run({ maxReads: 150 })
    expect(opened()).toBe(150)
    expect(w.read<CompanyFile>(COMPANIES).note).toMatch(/80 reports to go/)
    await w.run({ maxReads: 150 })
    await w.run({ maxReads: 150 })
    expect(opened()).toBe(230)
    expect(w.read<CompanyFile>(COMPANIES).trades).toHaveLength(230)
    expect(w.read<CompanyFile>(COMPANIES).note).toBeNull()
  })

  it('stops when the SEC refuses, counts nothing as done, and picks it up next time', async () => {
    const reports: Fake[] = Array.from({ length: 40 }, (_, i) => ({ n: i + 1, day: '2026-12-17', bad: 403 }))
    const w = world(reports)
    await w.run()
    expect(w.sec().filter((c) => c.url.includes('/Archives/')).length).toBeLessThanOrEqual(6)
    expect(w.read<CompanyFile>(COMPANIES).note).toMatch(/refused/)
    reports.forEach((r) => delete r.bad)
    await w.run()
    expect(w.read<CompanyFile>(COMPANIES).trades).toHaveLength(40)
  })

  it('an unreadable report is counted and tried again', async () => {
    const reports: Fake[] = [{ n: 1, day: '2026-12-17', bad: 500 }, { n: 2, day: '2026-12-17' }]
    const w = world(reports)
    await w.run()
    expect(w.read<CompanyFile>(COMPANIES)).toMatchObject({ unread: 1, trades: [{ acc: acc(2) }] })
    delete reports[0].bad
    await w.run()
    expect(w.read<CompanyFile>(COMPANIES)).toMatchObject({ unread: 0 })
    expect(w.read<CompanyFile>(COMPANIES).trades).toHaveLength(2)
  })

  it('a correction replaces the trade it corrects', async () => {
    const w = world([{ n: 9, day: '2026-12-17', type: '4/A', who: 'Same Person', shares: 50 }, { n: 1, day: '2026-12-16', who: 'Same Person' }])
    await w.run()
    expect(w.read<CompanyFile>(COMPANIES).trades).toMatchObject([{ acc: acc(9), shares: 50 }])
  })

  it('drops the oldest days when the file would grow too big, and says from when it counts', async () => {
    const w = world([...Array.from({ length: 5 }, (_, i) => ({ n: i + 1, day: '2026-12-07' })), { n: 99, day: '2026-12-17' }])
    await w.run({ maxBytes: 700 })
    const c = w.read<CompanyFile>(COMPANIES)
    expect(c.trades.map((t) => t.acc)).toEqual([acc(99)])
    expect(c.from > '2026-12-07').toBe(true)
  })

  it('a House outage keeps the saved politicians and says so', async () => {
    const w = world([])
    const saved: PoliticianFile = { built: NOW.toISOString(), source: 'x', from: '2025-12-17', unread: 0, note: null, reports: [{ doc: '20034567', year: 2026, filed: '2026-12-10', name: 'Hon. Jane Doe', district: 'CA12', scanned: true, trades: [] }] }
    w.files.set(POLITICIANS, JSON.stringify(saved))
    await w.run({ fetch: (async (u: string) => (String(u).includes('disclosures-clerk') ? new Response('', { status: 503 }) : Response.json({ hits: { total: { value: 0 }, hits: [] } }))) as typeof fetch })
    const p = w.read<PoliticianFile>(POLITICIANS)
    expect(p.reports).toHaveLength(1)
    expect(p.note).toMatch(/503/)
  })

  it('builds report addresses from checked parts only', () => {
    const src = { adsh: acc(1), ciks: ['0000320193'], file_type: '4', file_date: '2026-12-17' }
    expect(listed({ _id: `${acc(1)}:form4.xml`, _source: src })?.url).toBe('https://www.sec.gov/Archives/edgar/data/320193/000123456726000001/form4.xml')
    for (const h of [{ _id: `${acc(1)}:../../x.xml`, _source: src }, { _id: `${acc(1)}:form4.xml`, _source: { ...src, ciks: ['1/../2'] } }, { _id: `${acc(1)}:form4.xml`, _source: { ...src, file_type: '3' } }, {}]) expect(listed(h)).toBeNull()
  })

  it('refuses the SEC’s "undeclared tool" page in place of a report, and dates by New York', () => {
    expect(() => tradesOf('<html>Undeclared Automated Tool</html>', { acc: acc(1), filed: '2026-12-17' })).toThrow()
    expect(easternDay(NOW)).toBe('2026-12-17')
  })
})
