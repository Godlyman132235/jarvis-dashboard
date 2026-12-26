// Insider trades job → market/insiders/*.json in jarvis-data. Plain code, no model, free official sources:
//   companies.json    every Form 4 filed with the SEC in the last 14 days, open-market buys and sales only
//   politicians.json  US House members' trade reports of the last 12 months, read from each PDF
//   state.json        which SEC reports were already opened (so each one is asked for once)
//   reasons.json      possible reasons behind some of those trades, from public facts (jobs/reasons.ts)
// Both lists cover the whole market and are never filtered by Sahaj's holdings (they are shared feeds).
// SEC rules: say who you are (SEC_CONTACT, a secret; without it the SEC part does not run), at most 10
// requests a second (this keeps under 8), and stop when refused.
// Run in GitHub Actions or on the Mac: `npm run insiders`. INSIDERS_OUT=/folder writes there instead of
// jarvis-data (a dry run: nothing is read from or saved to GitHub).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readForm4, secUserAgent } from '../api/_lib/form4.js'
import { handlePtr } from '../api/_lib/ptr.js'
import SEC_TICKERS from '../api/_lib/sec-tickers.js'
import { parseHouseIndex, unzipXml, type Filing } from '../app/src/finance/houseIndex'
import { filingYear, ptrPath, readPtrAnswer, type PtrAnswer } from '../app/src/finance/houseTrades'
import { cleanTicker, groupLines, mergeCompany, type CompanyFile, type CompanyTrade, type PoliticianFile, type PoliticianReport } from '../app/src/finance/insiders'
import { DataClient, noTokenHelp, readToken } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import { runReasons } from './reasons'

export const COMPANIES = 'market/insiders/companies.json'
export const POLITICIANS = 'market/insiders/politicians.json'
export const STATE = 'market/insiders/state.json'
const SEC_DAYS = 14
const HOUSE_DAYS = 365
/** One run opens at most this many SEC reports (about 10 minutes); the rest wait for the next run. */
const MAX_READS = 4500
/** GitHub hands files over 1 MB out in two steps and phones have to download them: stay below. */
const MAX_BYTES = 1_000_000
const LIST = 'https://efts.sec.gov/LATEST/search-index?q=&forms=4'
const HOUSE_INDEX = 'https://disclosures-clerk.house.gov/public_disc/financial-pdfs/'

interface State { built: string; seen: Record<string, string[]> }
/** What the job needs from the data repo (a folder on disk in a dry run). */
export interface Store {
  readJson<T>(path: string): Promise<{ data: T | null }>
  writeText(path: string, text: string, message: string): Promise<void>
}
export interface Options {
  now?: Date
  fetch?: typeof fetch
  env?: Record<string, string | undefined>
  log?: (s: string) => void
  /** ms between requests (tests: 0) */
  secGapMs?: number
  houseGapMs?: number
  maxReads?: number
  maxBytes?: number
}

class Refused extends Error {}
const DAY = 86_400_000
const minusDays = (day: string, n: number) => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10)
/** SEC and House dates are US Eastern days. */
export const easternDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Starts calls at least `gap` ms apart, however many workers ask. */
function pacer(gap: number) {
  let next = 0
  return async () => {
    const at = Math.max(Date.now(), next)
    next = at + gap
    if (at > Date.now()) await new Promise((r) => setTimeout(r, at - Date.now()))
  }
}
async function pool<T>(items: T[], workers: number, work: (item: T) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(workers, items.length) }, async () => {
    while (i < items.length) await work(items[i++])
  }))
}

interface Listed { acc: string; url: string; filed: string }
interface Hit { _id?: string; _source?: { adsh?: string; ciks?: string[]; file_type?: string; file_date?: string } }

/** One entry of the SEC's list → the report's address, built from checked parts only. */
export function listed(h: Hit): Listed | null {
  const s = h._source
  const file = h._id?.split(':')[1]
  const cik = s?.ciks?.at(-1)
  if (!s?.adsh || !/^\d{10}-\d{2}-\d{6}$/.test(s.adsh) || !cik || !/^\d{1,10}$/.test(cik) || !file || !/^[\w.-]+\.xml$/i.test(file)) return null
  if (!/^4(\/A)?$/.test(s.file_type ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(s.file_date ?? '')) return null
  return { acc: s.adsh, filed: s.file_date!, url: `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${s.adsh.replace(/-/g, '')}/${file}` }
}

/** One report → its trades (none when it holds no open-market buy or sale). Throws when it can't be trusted. */
export function tradesOf(xml: string, r: Pick<Listed, 'acc' | 'filed'>): { trades: CompanyTrade[]; amended: boolean } {
  if (!/<ownershipDocument[\s>]/i.test(xml)) throw new Error('not a Form 4')
  const f = readForm4(xml)
  const lines = groupLines(f.rows)
  if (!lines.length) return { trades: [], amended: f.amended }
  if (!f.cik || !f.who) throw new Error('company or person unreadable')
  return {
    amended: f.amended,
    trades: lines.filter((l) => /^\d{4}-\d{2}-\d{2}$/.test(l.date)).map((l) => ({
      acc: r.acc, cik: f.cik!, ticker: cleanTicker(f.symbol), company: f.company,
      who: f.others ? `${f.who} + ${f.others} more` : f.who!, role: f.role, group: f.group,
      side: l.side, date: l.date, filed: r.filed,
      shares: l.shares || null, price: l.price, value: l.value || null,
    })),
  }
}

async function runCompanies(store: Store, o: Required<Pick<Options, 'now' | 'fetch' | 'log' | 'env'>> & Options) {
  const today = easternDay(o.now)
  const from = minusDays(today, SEC_DAYS)
  const prev = (await store.readJson<CompanyFile>(COMPANIES)).data
  const seen = (await store.readJson<State>(STATE)).data?.seen ?? {}
  const known = new Set(Object.values(seen).flat())
  const ua = secUserAgent(o.env)
  let note: string | null = null
  let unread = 0
  let left = 0
  const fresh: { trades: CompanyTrade[]; amended: boolean }[] = []

  if (!ua.includes('@')) note = 'the SEC contact setting (SEC_CONTACT) is missing, so company reports are not collected yet'
  else {
    const pace = pacer(o.secGapMs ?? 130)
    const get = async (url: string) => {
      await pace()
      const res = await o.fetch(url, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(20_000) })
      if (res.status === 403 || res.status === 429) throw new Refused(`the SEC refused the job (${res.status})`)
      if (!res.ok) throw new Error(`SEC answered ${res.status}`)
      return res
    }
    const todo: Listed[] = []
    try {
      // newest day first, so a run that has to stop early has the news
      for (let d = today; d >= from; d = minusDays(d, 1)) {
        const wd = new Date(d).getUTCDay()
        if (wd === 0 || wd === 6) continue // the SEC takes no filings at weekends
        for (let at = 0, total = 1; at < total && at < 9900; at += 100) {
          const j = (await (await get(`${LIST}&startdt=${d}&enddt=${d}&from=${at}`)).json()) as { hits?: { total?: { value?: number }; hits?: Hit[] } }
          if (!Array.isArray(j.hits?.hits)) throw new Error('the SEC list had an unexpected shape')
          total = j.hits.total?.value ?? 0
          for (const h of j.hits.hits) {
            const l = listed(h)
            if (l && !known.has(l.acc)) {
              known.add(l.acc)
              todo.push(l)
            }
          }
        }
      }
    } catch (e) {
      note = `SEC list incomplete: ${message(e)}`
    }
    const batch = todo.slice(0, o.maxReads ?? MAX_READS)
    left = todo.length - batch.length
    let refused: string | null = null
    await pool(batch, 6, async (l) => {
      if (refused) return void left++
      try {
        fresh.push(tradesOf(await (await get(l.url)).text(), l))
        ;(seen[l.filed] ??= []).push(l.acc)
      } catch (e) {
        if (e instanceof Refused) refused = e.message
        unread++
      }
    })
    if (refused) note = `${refused}; it tries again next run`
    else if (left && !note) note = `still filling in older days: ${left} reports to go`
    o.log(`SEC: ${todo.length} new reports listed, ${fresh.length} read, ${unread} unreadable, ${left} left for later${note ? ` (${note})` : ''}`)
  }

  let start = from
  let trades = mergeCompany(prev?.trades ?? [], fresh, start)
  const make = (): CompanyFile => ({ built: o.now.toISOString(), source: 'SEC EDGAR Form 4', from: start, unread, note, trades })
  while (Buffer.byteLength(lines(make(), 'trades')) > (o.maxBytes ?? MAX_BYTES) && start < today) {
    start = minusDays(start, -1)
    trades = trades.filter((t) => t.filed >= start)
  }
  await save(store, COMPANIES, make(), 'trades', `insiders: ${trades.length} company trades`)
  const state: State = { built: o.now.toISOString(), seen: Object.fromEntries(Object.entries(seen).filter(([d]) => d >= from).sort().map(([d, a]) => [d, [...a].sort()])) }
  await save(store, STATE, state, null, 'insiders: reports read')
  return make()
}

/** A House report, slimmed to what the lists show. */
export function reportOf(f: Filing, a: Pick<PtrAnswer, 'trades' | 'scanned'>): PoliticianReport {
  return {
    doc: f.docId, year: filingYear(f.url)!, filed: f.filed, name: f.name, district: f.district, scanned: a.scanned,
    trades: a.trades.map((t) => {
      const crypto = t.assetType === 'CT' // a coin's code is not a stock's ticker
      const ticker = crypto ? null : cleanTicker(t.ticker)
      return {
        ticker,
        cik: ticker ? SEC_TICKERS[ticker] ?? SEC_TICKERS[ticker.replace(/-/g, '.')] ?? null : null,
        asset: t.asset?.slice(0, 90) || null, kind: t.assetType, type: t.type, date: t.date,
        min: t.amount?.min ?? null, max: t.amount?.max ?? null, owner: t.owner,
        note: t.assetType === 'OP' ? t.description?.slice(0, 160) || null : null, // which options, strike, expiry
        amended: /^amend/i.test(t.filingStatus ?? ''),
      }
    }),
  }
}

async function runPoliticians(store: Store, o: Required<Pick<Options, 'now' | 'fetch' | 'log'>> & Options) {
  const today = easternDay(o.now)
  let from = minusDays(today, HOUSE_DAYS)
  const prev = (await store.readJson<PoliticianFile>(POLITICIANS)).data
  const have = new Map((prev?.reports ?? []).map((r) => [r.doc, r]))
  const pace = pacer(o.houseGapMs ?? 200)
  let note: string | null = null
  let unread = 0
  const filings: Filing[] = []
  for (let y = Number(today.slice(0, 4)); y >= Number(from.slice(0, 4)); y--) {
    try {
      const res = await o.fetch(`${HOUSE_INDEX}${y}FD.zip`, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`answered ${res.status}`)
      filings.push(...parseHouseIndex(await unzipXml(new Uint8Array(await res.arrayBuffer()))))
    } catch (e) {
      note = `House list for ${y} unavailable: ${message(e)}`
    }
  }
  const todo = filings.filter((f) => f.filed >= from && !have.has(f.docId))
  await pool(todo, 3, async (f) => {
    try {
      await pace()
      const res = await handlePtr(new Request(`http://job${ptrPath(filingYear(f.url)!, f.docId)}`))
      const body: unknown = await res.json()
      if (!res.ok) throw new Error((body as { error?: string }).error ?? `reader ${res.status}`)
      have.set(f.docId, reportOf(f, readPtrAnswer(body)))
    } catch (e) {
      unread++
      o.log(`House ${f.docId}: ${message(e)}`)
    }
  })
  o.log(`House: ${todo.length} new reports, ${unread} unreadable${note ? ` (${note})` : ''}`)

  let reports = [...have.values()].filter((r) => r.filed >= from).sort((a, b) => (a.filed !== b.filed ? (a.filed < b.filed ? 1 : -1) : a.doc < b.doc ? 1 : -1))
  const make = (): PoliticianFile => ({ built: o.now.toISOString(), source: 'US House Clerk periodic transaction reports', from, unread, note, reports })
  while (Buffer.byteLength(lines(make(), 'reports')) > (o.maxBytes ?? MAX_BYTES) && from < today) {
    from = minusDays(from, -7)
    reports = reports.filter((r) => r.filed >= from)
  }
  await save(store, POLITICIANS, make(), 'reports', `insiders: ${reports.length} House reports`)
  return make()
}

/** JSON with one list item per line: small, and a day's change stays a small diff. */
function lines(file: object, list: string | null): string {
  if (!list) return JSON.stringify(file) + '\n'
  const { [list]: items, ...rest } = file as Record<string, unknown[]>
  const head = JSON.stringify(rest).slice(0, -1)
  return `${head},"${list}":[${items.length ? `\n${items.map((x) => JSON.stringify(x)).join(',\n')}\n` : ''}]}\n`
}
async function save(store: Store, path: string, file: object, list: string | null, why: string) {
  const problem = validate(path, file)
  if (problem) throw new Error(`Not saved: ${problem}`)
  await store.writeText(path, lines(file, list), why)
}

/** Both halves run even if one fails; the job still ends red so the failure is seen. */
export async function runInsiders(store: Store, options: Options = {}) {
  const o = { ...options, now: options.now ?? new Date(), fetch: options.fetch ?? fetch, env: options.env ?? process.env, log: options.log ?? ((s: string) => console.error(s)) }
  const [companies, politicians] = await Promise.allSettled([runCompanies(store, o), runPoliticians(store, o)])
  const failed = [companies, politicians].flatMap((r) => (r.status === 'rejected' ? [message(r.reason)] : []))
  if (failed.length) throw new Error(failed.join(' · '))
  return { companies: (companies as PromiseFulfilledResult<CompanyFile>).value, politicians: (politicians as PromiseFulfilledResult<PoliticianFile>).value }
}

/** Dry run: read and write a folder on this Mac instead of jarvis-data. */
export function folderStore(dir: string): Store {
  return {
    async readJson<T>(path: string) {
      try {
        return { data: JSON.parse(readFileSync(join(dir, path), 'utf8')) as T }
      } catch {
        return { data: null }
      }
    },
    async writeText(path, text) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), text)
    },
  }
}

// CLI
if (process.argv[1] && /insiders\.(m?js|ts)$/.test(process.argv[1])) {
  const out = process.env.INSIDERS_OUT
  const token = out ? null : readToken()
  if (!out && !token) {
    console.error(noTokenHelp())
    process.exit(1)
  }
  const store = out ? folderStore(out) : new DataClient({ token, repo: process.env.JARVIS_DATA_REPO })
  // reasons are looked up even when one of the lists failed: the other one (or the saved copy) is still there
  runInsiders(store)
    .finally(() => runReasons(store))
    .then((r) => {
      console.error(`saved: ${r.companies.trades.length} company trades, ${r.politicians.reports.length} House reports`)
      process.exit(0)
    })
    .catch((e) => {
      console.error(`insiders job failed: ${message(e)}`)
      process.exit(1)
    })
}
