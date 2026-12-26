// Reads the SEC's free quarterly 13F file (every big manager's report, about 100 MB zipped) and picks out who holds
// a given list of US shares. Used by jobs/investors.ts. Official sources only, plain code:
//   13F sets       sec.gov/data-research/sec-markets-data/form-13f-data-sets  (tab-separated tables in a zip)
//   ticker → CUSIP the SEC's fails-to-deliver files, the one free official list that carries both
// Rules: options and bonds are not counted as shares held; a corrected report replaces the first one; a report that
// adds holdings is added on; a report whose prices make no sense beside everyone else's is left out.
import { createInflateRaw, inflateRawSync } from 'node:zlib'
import { Readable } from 'node:stream'
import type { Candidate } from '../app/src/finance/investors'

export const SETS_PAGE = 'https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets'
export const FAILS_PAGE = 'https://www.sec.gov/data-research/sec-markets-data/fails-deliver-data'

/** Zip links on an SEC page, newest first as the page lists them. */
export function zipLinks(html: string, name: RegExp): string[] {
  return [...new Set([...html.matchAll(/href="([^"]+\.zip)"/gi)].map((m) => new URL(m[1], 'https://www.sec.gov')).filter((u) => u.origin === 'https://www.sec.gov' && name.test(u.pathname)).map((u) => u.href))]
}

// ---------- zip ----------
interface Entry { name: string; method: number; data: Buffer }
function entries(zip: Buffer): Entry[] {
  let e = zip.length - 22
  while (e >= 0 && zip.readUInt32LE(e) !== 0x06054b50) e--
  if (e < 0) throw new Error('not a zip file')
  const out: Entry[] = []
  let at = zip.readUInt32LE(e + 16)
  for (let i = zip.readUInt16LE(e + 10); i > 0; i--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('zip list unreadable')
    const [size, nameLen, extra, comment, local] = [zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)]
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    out.push({ name: zip.toString('utf8', at + 46, at + 46 + nameLen), method: zip.readUInt16LE(at + 10), data: zip.subarray(start, start + size) })
    at += 46 + nameLen + extra + comment
  }
  return out
}
const pick = (all: Entry[], name: string) => {
  const e = all.find((x) => x.name.toUpperCase().split('/').at(-1) === name)
  if (!e) throw new Error(`${name} is not in the SEC file`)
  return e
}
/** Lines one at a time: the biggest table is several hundred MB, too big for one string. */
async function* lines(e: Entry): AsyncGenerator<string> {
  const chunks: AsyncIterable<Buffer> = e.method === 0 ? Readable.from([e.data]) : Readable.from([e.data]).pipe(createInflateRaw())
  const text = new TextDecoder()
  let rest = ''
  for await (const c of chunks) {
    const parts = (rest + text.decode(c, { stream: true })).split('\n')
    rest = parts.pop()!
    yield* parts
  }
  if (rest) yield rest
}
/** Rows of a tab-separated table, by the column names in its first line. */
async function* rows<K extends string>(e: Entry, want: readonly K[]): AsyncGenerator<Record<K, string>> {
  let at: number[] | null = null
  for await (const line of lines(e)) {
    const cells = line.replace(/\r$/, '').split('\t')
    if (!at) {
      at = want.map((w) => cells.findIndex((c) => c.trim().toUpperCase() === w))
      const gone = want.filter((_, i) => at![i] < 0)
      if (gone.length) throw new Error(`${e.name} has no ${gone.join(', ')} column`)
      continue
    }
    if (cells.length > 1) yield Object.fromEntries(want.map((w, i) => [w, (cells[at![i]] ?? '').trim()])) as Record<K, string>
  }
}

// ---------- ticker → CUSIP ----------
/** Tickers are written BRK-B, BRK.B or BRKB depending on who writes them. */
const bare = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, '')
/** CUSIP → ticker, from fails-to-deliver files (SETTLEMENT DATE|CUSIP|SYMBOL|…), newest file first. */
export function cusips(files: Buffer[], tickers: string[]): Map<string, string> {
  const want = new Map(tickers.map((t) => [bare(t), t]))
  const found = new Map<string, string>()
  for (const f of files) {
    const e = entries(f)[0]
    const text = (e.method === 0 ? e.data : inflateRawSync(e.data)).toString('latin1')
    // the last line for a symbol in the newest file wins: a company can change its CUSIP
    const here = new Map<string, string>()
    for (const line of text.split('\n')) {
      const [, cusip, symbol] = line.split('|')
      const t = symbol && want.get(bare(symbol))
      if (t && /^[0-9A-Z]{9}$/i.test(cusip)) here.set(t, cusip.toUpperCase())
    }
    for (const [t, c] of here) if (!found.has(t)) found.set(t, c)
  }
  return new Map([...found].map(([t, c]) => [c, t]))
}

// ---------- the 13F tables ----------
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
/** 30-SEP-2026 → 2026-09-30 */
export function secDate(s: string): string | null {
  const m = /^(\d{1,2})-([A-Z]{3})-(\d{4})$/i.exec(s.trim())
  const k = m ? MONTHS.indexOf(m[2].toUpperCase()) : -1
  return m && k >= 0 ? `${m[3]}-${String(k + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null
}

interface Report { acc: string; cik: string; filed: string; adds: boolean; name: string; state: string | null; total: number; held: Map<string, { shares: number; value: number }>; companies: Set<number> }
export interface Quarter {
  /** the day the holdings describe */
  period: string
  /** ticker → everyone who holds it (without `change`) */
  holders: Map<string, Omit<Candidate, 'change'>[]>
  /** managers with a report for this quarter */
  filers: Set<string>
}

export async function readQuarter(zip: Buffer, byCusip: Map<string, string>): Promise<Quarter> {
  const all = entries(zip)
  // 1. holdings reports, and the quarter most of them are for (late reports for older quarters are skipped)
  const subs: { acc: string; cik: string; filed: string; period: string }[] = []
  const count = new Map<string, number>()
  for await (const r of rows(pick(all, 'SUBMISSION.TSV'), ['ACCESSION_NUMBER', 'FILING_DATE', 'SUBMISSIONTYPE', 'CIK', 'PERIODOFREPORT'])) {
    const [filed, period] = [secDate(r.FILING_DATE), secDate(r.PERIODOFREPORT)]
    if (!/^13F-HR(\/A)?$/.test(r.SUBMISSIONTYPE) || !filed || !period || !/^\d{1,10}$/.test(r.CIK) || !/^\d{10}-\d{2}-\d{6}$/.test(r.ACCESSION_NUMBER)) continue
    subs.push({ acc: r.ACCESSION_NUMBER, cik: String(Number(r.CIK)), filed, period })
    count.set(period, (count.get(period) ?? 0) + 1)
  }
  const period = [...count].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (!period) throw new Error('no 13F reports in the SEC file')
  const reports = new Map<string, Report>(subs.filter((s) => s.period === period).map((s) => [s.acc, { ...s, adds: false, name: '', state: null, total: 0, held: new Map(), companies: new Set() }]))
  // 2. who they are, and whether a correction replaces or adds
  for await (const r of rows(pick(all, 'COVERPAGE.TSV'), ['ACCESSION_NUMBER', 'AMENDMENTTYPE', 'FILINGMANAGER_NAME', 'FILINGMANAGER_STATEORCOUNTRY'])) {
    const x = reports.get(r.ACCESSION_NUMBER)
    if (x) Object.assign(x, { adds: /new holdings/i.test(r.AMENDMENTTYPE), name: r.FILINGMANAGER_NAME, state: r.FILINGMANAGER_STATEORCOUNTRY || null })
  }
  // 3. every holding: the report's total, how many different ones, and ours
  for await (const r of rows(pick(all, 'INFOTABLE.TSV'), ['ACCESSION_NUMBER', 'CUSIP', 'VALUE', 'SSHPRNAMT', 'SSHPRNAMTTYPE', 'PUTCALL'])) {
    const x = reports.get(r.ACCESSION_NUMBER)
    const [value, shares] = [Number(r.VALUE), Number(r.SSHPRNAMT)]
    if (!x || r.PUTCALL || r.SSHPRNAMTTYPE !== 'SH' || !(value > 0) || !(shares > 0)) continue
    const cusip = r.CUSIP.toUpperCase()
    x.total += value
    x.companies.add(parseInt(cusip, 36)) // a number takes far less room than a string; there are millions
    const t = byCusip.get(cusip)
    if (!t) continue
    const h = x.held.get(t) ?? { shares: 0, value: 0 }
    x.held.set(t, { shares: h.shares + shares, value: h.value + value })
  }
  // 4. one answer per manager: the newest full report, plus reports that add to it
  const byManager = new Map<string, Report[]>()
  for (const r of reports.values()) byManager.set(r.cik, [...(byManager.get(r.cik) ?? []), r])
  const holders: Quarter['holders'] = new Map()
  const filers = new Set<string>()
  for (const [cik, rs] of byManager) {
    rs.sort((a, b) => a.filed.localeCompare(b.filed) || a.acc.localeCompare(b.acc))
    const base = rs.filter((r) => !r.adds).at(-1)
    if (!base) continue
    filers.add(cik)
    const parts = [base, ...rs.filter((r) => r.adds && r.filed >= base.filed)]
    const total = parts.reduce((s, r) => s + r.total, 0)
    const companies = new Set(parts.flatMap((r) => [...r.companies])).size
    for (const t of new Set(parts.flatMap((r) => [...r.held.keys()]))) {
      const own = parts.filter((r) => r.held.has(t))
      const latest = own.at(-1)!
      const [shares, value] = [own.reduce((s, r) => s + r.held.get(t)!.shares, 0), own.reduce((s, r) => s + r.held.get(t)!.value, 0)]
      const list = holders.get(t) ?? []
      list.push({ cik, name: base.name, state: base.state, shares, value, total, companies, filed: latest.filed, url: `https://www.sec.gov/Archives/edgar/data/${cik}/${latest.acc.replace(/-/g, '')}/${latest.acc}-index.htm` })
      holders.set(t, list)
    }
  }
  // 5. some still report in thousands or mistype: their price per share is far from everyone else's
  for (const [t, list] of holders) {
    const mid = middle(list.map((h) => h.value / h.shares))
    holders.set(t, list.filter((h) => h.value / h.shares < mid * 3 && h.value / h.shares > mid / 3))
  }
  return { period, holders, filers }
}

export function middle(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor((s.length - 1) / 2)] ?? NaN
}
