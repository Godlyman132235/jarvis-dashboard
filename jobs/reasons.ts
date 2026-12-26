// Possible reasons behind insider and politician trades → market/insiders/reasons.json. Plain code, no model,
// free official sources, run by the insiders job (jobs/insiders.ts) after the trade lists are saved:
//   the report's own notes   Form 4: a trading plan (Rule 10b5-1), tax, a stated purpose; House PDF: any note on the line
//   the company              results and announcements filed before the trade (SEC submissions, 8-K)
//   the member               a House committee seat whose work covers the company's industry (House Clerk)
//   the news feed            a headline from before the trade, if stories.json still has one. It holds about 48 hours, so
//                            for most trades news is NOT checked: the screen never says it was (noneFound, footer)
// Not every trade: companies he holds or watches first, then the largest others, a limited number per run.
// A trade gets an entry only when every source for it answered, so "no public reason found" is never said of
// a trade that wasn't checked. The log never names a ticker (it would say what he holds).
import { secUserAgent } from '../api/_lib/form4.js'
import { handlePtr } from '../api/_lib/ptr.js'
import SEC_TICKERS from '../api/_lib/sec-tickers.js'
import { cleanTicker, companyRows, newestFirst, politicianRows, secUrl, type CompanyFile, type PoliticianFile, type Row, type Side } from '../app/src/finance/insiders'
import { ptrPath, readPtrAnswer, type PtrAnswer, type PtrTrade } from '../app/src/finance/houseTrades'
import { MAX_REASONS, REASONS, type Reason, type ReasonsFile } from '../app/src/finance/reasons'
import type { Lot } from '../app/src/lib/market'
import type { WatchItem } from '../app/src/lib/watchlist'
import type { Outlet, Story } from '../app/src/news/core'
import { validate } from '../mcp/src/validate'
import type { Store } from './insiders'

const COMPANIES = 'market/insiders/companies.json'
const POLITICIANS = 'market/insiders/politicians.json'
const MEMBERS = 'https://clerk.house.gov/xml/lists/MemberData.xml'
/** Trades picked: in his names (newest first), then the largest company and House trades elsewhere. */
const MAX_MINE = 500
const TOP_COMPANY = 60
const TOP_HOUSE = 40
/** New SEC requests in one run; the rest wait for the next one. */
const MAX_COMPANIES = 150
const MAX_FILINGS = 200
const MAX_REPORTS = 100
/** Days before a trade in which a public fact still counts. */
const RESULTS_DAYS = 30
const NEWS_DAYS = 14

export interface ReasonOptions {
  now?: Date
  fetch?: typeof fetch
  env?: Record<string, string | undefined>
  log?: (s: string) => void
  secGapMs?: number
  maxCompanies?: number
  maxFilings?: number
  houseGapMs?: number
  /** one House report's trade lines, read from its PDF */
  readReport?: (year: number, doc: string) => Promise<PtrAnswer>
}

/** The same reader as the stock page's "Show trades" (a report read earlier in this run is not downloaded again). */
async function readHouseReport(year: number, doc: string): Promise<PtrAnswer> {
  const res = await handlePtr(new Request(`http://job${ptrPath(year, doc)}`))
  const body: unknown = await res.json()
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `House report reader answered ${res.status}`)
  return readPtrAnswer(body)
}

const minusDays = (day: string, n: number) => new Date(Date.parse(day) - n * 86_400_000).toISOString().slice(0, 10)
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const eastern = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)

// ---------- which trades ----------

export interface Mine { tickers: Set<string>; ciks: Set<number> }

/** Only buys and sales with a company behind them can be looked up. */
export function pickTrades(company: Row[], house: Row[], mine: Mine): Row[] {
  const can = (r: Row) => r.side !== 'other' && r.cik !== null && r.date !== null
  const held = (r: Row) => (r.ticker !== null && mine.tickers.has(r.ticker)) || (r.cik !== null && mine.ciks.has(r.cik))
  const largest = (rows: Row[], n: number) => rows.filter((r) => can(r) && !held(r)).sort((a, b) => b.size - a.size || newestFirst(a, b)).slice(0, n)
  return [
    ...[...company, ...house].filter((r) => can(r) && held(r)).sort(newestFirst).slice(0, MAX_MINE),
    ...largest(company, TOP_COMPANY),
    ...largest(house, TOP_HOUSE),
  ]
}

// ---------- the report's own notes ----------

const PLAN = /10b5\s*[-‐‑–]\s*1/i
const NOT_PLAN = /\bnot\b[^.]{0,60}10b5/i
const TAX = /\b(?:cover|satisfy|pay|fund)\w*\b[^.]{0,80}\btax|\btax\w*[- ](?:withholding|loss)/i
/** a purpose the filer wrote down themselves (Form 4 footnotes are otherwise mostly about prices and ownership) */
const PURPOSE = /diversif|estate[- ]planning|charitab|personal (?:financial|liquidity)|liquidity (?:purposes|needs)|\bto fund\b/i
const HOUSE_PLAN = /10b5\s*[-‐‑–]\s*1|\bpre-?(?:arranged|planned|scheduled)\b|\b(?:trading|selling|sales?) plan\b/i
const NOT_HOUSE_PLAN = /\b(?:not|no)\b[^.]{0,60}(?:10b5|pre-?(?:arranged|planned|scheduled)|(?:trading|selling|sales?) plan)/i
const ADVISER = /advis[eo]r|\bdiscretionary\b|\bmanaged account\b|\bblind trust\b|\bmoney manager\b/i
const DIVIDEND = /dividend re-?invest/i
const quote = (s: string) => `“${s.length > 200 ? `${s.slice(0, 199)}…` : s}”`
const value = (src: string, name: string) => new RegExp(`<${name}(?:\\s[^>]*)?>\\s*(?:<value>)?\\s*([^<]*?)\\s*<`, 'i').exec(src)?.[1] ?? null

/** What one Form 4 says itself about the lines of this side and day. */
export function filingReasons(xml: string, side: Side, date: string, at: { url: string; date: string }): Reason[] {
  if (!/<ownershipDocument[\s>]/i.test(xml)) throw new Error('not a Form 4')
  const notes = new Map([...xml.matchAll(/<footnote\s+id="([^"]+)"\s*>([\s\S]*?)<\/footnote>/gi)].map((m) => [m[1], m[2].replace(/\s+/g, ' ').trim()]))
  const all = xml.match(/<nonDerivativeTransaction>[\s\S]*?<\/nonDerivativeTransaction>/gi) ?? []
  const isPlan = (n: string) => PLAN.test(n) && !NOT_PLAN.test(n)
  const notesOf = (line: string) => [...line.matchAll(/<footnoteId\s+id="([^"]+)"/gi)].map((m) => notes.get(m[1]) ?? '')
  const mine = all.filter((l) => value(l, 'transactionDate')?.slice(0, 10) === date && value(l, 'transactionCode') === (side === 'buy' ? 'P' : 'S')).flatMap(notesOf)
  const word = side === 'buy' ? 'Planned buy' : 'Planned sale'
  const out: Reason[] = []

  const own = mine.find(isPlan)
  // the tick box covers the whole report: it counts here unless the notes tie the plan to other lines only
  const ticked = /^(1|true)$/i.test(value(xml, 'aff10b5One') ?? '') && !all.flatMap(notesOf).some(isPlan)
  if (own) {
    const adopted = /\b(?:adopted|entered into)\b[^.]{0,40}?((?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4})/i.exec(own)?.[1]
    out.push({ ...at, text: `${word}: the report says it was made under a trading plan set up in advance (Rule 10b5-1)${adopted ? `, adopted ${adopted}` : ''}` })
  } else if (ticked) out.push({ ...at, text: `${word}: the report is ticked as made under a trading plan set up in advance (Rule 10b5-1)` })
  if (side === 'sell' && mine.some((n) => TAX.test(n))) out.push({ ...at, text: 'Tax: the report’s note says shares were sold to pay tax' })
  const purpose = mine.find((n) => PURPOSE.test(n) && !isPlan(n) && !TAX.test(n))
  if (purpose) out.push({ ...at, text: `The report’s own note: ${quote(purpose)}` })
  return out
}

/**
 * What a House report says about one of its lines. Any note is quoted word for word (so a line with a note is never
 * "nothing found"); the word in front only says what kind it is. Options: the description is the contract itself,
 * already on the trade's row, so it only counts when it says one of those kinds.
 */
export function houseNoteReasons(t: Pick<PtrTrade, 'description' | 'comments' | 'assetType'>, side: Side, at: { url: string; date: string }): Reason[] {
  const all = [t.description, t.comments].filter(Boolean).join(' · ')
  const kind = HOUSE_PLAN.test(all) && !NOT_HOUSE_PLAN.test(all) ? (side === 'buy' ? 'Planned buy' : 'Planned sale')
    : TAX.test(all) ? 'Tax'
    : ADVISER.test(all) ? 'Adviser or managed account'
    : DIVIDEND.test(all) ? 'Dividend reinvestment'
    : null
  const note = kind || t.assetType !== 'OP' ? all : t.comments
  return note ? [{ ...at, text: `${kind ? `${kind}: the` : 'The'} report’s own note says ${quote(note)}` }] : []
}

// ---------- the company's own filings ----------

export interface Submissions {
  sic?: string
  sicDescription?: string
  filings?: { recent?: { form?: string[]; filingDate?: string[]; accessionNumber?: string[]; items?: string[] } }
}

const EVENTS: Record<string, string> = {
  '1.01': 'signed a major agreement',
  '1.05': 'reported a cyber incident',
  '2.01': 'completed buying or selling a business',
  '2.05': 'announced restructuring costs',
  '5.02': 'announced a change of directors or top managers',
}

/**
 * Results and announcements filed before the trade (never the same day: it may have come after the trade).
 * whole = false: the SEC's "recent" list does not reach back far enough to say there was nothing.
 */
export function companyReasons(sub: Submissions, cik: number, date: string): { results: Reason | null; event: Reason | null; whole: boolean } {
  const r = sub.filings?.recent
  if (!r?.form || !r.filingDate || !r.accessionNumber) throw new Error('the SEC company list had an unexpected shape')
  const from = minusDays(date, RESULTS_DAYS)
  const before = r.form
    .map((form, i) => ({ form, date: r.filingDate![i], acc: r.accessionNumber![i], items: (r.items?.[i] ?? '').split(',') }))
    .filter((f) => f.date < date && f.date >= from && /^\d{10}-\d{2}-\d{6}$/.test(f.acc))
    .sort((a, b) => b.date.localeCompare(a.date))
  const at = (f: (typeof before)[number], text: string): Reason => ({ text, url: secUrl(cik, f.acc), date: f.date })
  const announced = before.find((f) => f.form === '8-K' && f.items.includes('2.02'))
  const report = announced ?? before.find((f) => f.form === '10-Q' || f.form === '10-K')
  const eventFrom = minusDays(date, NEWS_DAYS)
  const event = before.find((f) => f.form === '8-K' && f.date >= eventFrom && f.items.some((x) => EVENTS[x]))
  const oldest = r.filingDate.reduce((a, b) => (b < a ? b : a), date)
  return {
    results: report ? at(report, announced ? 'Recent results: the company announced results shortly before this trade' : 'Recent results: the company filed its financial report shortly before this trade') : null,
    event: event ? at(event, `Company news: it ${EVENTS[event.items.find((x) => EVENTS[x])!]}`) : null,
    whole: oldest <= from,
  }
}

// ---------- committee seats ----------

/** Committee → the SEC industry numbers (SIC) its work plainly covers. Broad committees (tax, budget, oversight) are left out. */
const COVERS: Record<string, [number, number][]> = {
  AG00: [[100, 999], [2000, 2099], [2870, 2879], [3523, 3523]],
  AS00: [[3480, 3489], [3720, 3739], [3760, 3769], [3795, 3795], [3812, 3812]],
  BA00: [[6000, 6499]],
  ED00: [[8200, 8299]],
  IF00: [[1300, 1389], [2833, 2836], [2911, 2911], [3841, 3845], [4800, 4999], [6324, 6324], [8000, 8099]],
  II00: [[1000, 1499], [2400, 2499]],
  PW00: [[1600, 1629], [4000, 4789]],
  SY00: [[3760, 3769]],
}

export interface Members {
  date: string
  /** first day of the Congress this list is for */
  since: string
  names: Map<string, string>
  seats: Map<string, { last: string; id: string; committees: string[] }>
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function parseMembers(xml: string): Members {
  const d = /<MemberData[^>]*publish-date="([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{4})"/.exec(xml)
  const congress = Number(/<congress-num>(\d+)</.exec(xml)?.[1])
  const month = d ? MONTHS.indexOf(d[1]) + 1 : 0
  const names = new Map([...xml.matchAll(/<committee\s[^>]*comcode="(\w+)"[^>]*>\s*<committee-fullname>([^<]+)</g)].map((m) => [m[1], decode(m[2])]))
  const seats: Members['seats'] = new Map()
  for (const [m] of xml.matchAll(/<member>[\s\S]*?<\/member>/g)) {
    const district = /<statedistrict>(\w+)</.exec(m)?.[1]
    const id = /<bioguideID>([A-Z]\d{6})</.exec(m)?.[1]
    const last = /<lastname>([^<]+)</.exec(m)?.[1]
    if (district && id && last) seats.set(district, { last: plain(decode(last)), id, committees: [...m.matchAll(/<committee\s+comcode="(\w+)"/g)].map((x) => x[1]) })
  }
  if (!month || !congress || !seats.size || !names.size) throw new Error('the House member list had an unexpected shape')
  return { date: `${d![3]}-${String(month).padStart(2, '0')}-${d![2].padStart(2, '0')}`, since: `${1789 + (congress - 1) * 2}-01-03`, names, seats }
}

type Who = { district: string; name: string; date: string }

/** The member's seats, when this list can speak for them: a district can change hands, and seats change with each new Congress. */
export function seatOf(m: Members, who: Who) {
  const seat = m.seats.get(who.district)
  return seat && who.date >= m.since && ` ${plain(who.name)} `.includes(` ${seat.last} `) ? seat : null
}

export function committeeReason(m: Members, who: Who, sub: Pick<Submissions, 'sic' | 'sicDescription'>): Reason | null {
  const seat = seatOf(m, who)
  const sic = Number(sub.sic)
  if (!seat || !sic) return null
  const code = seat.committees.find((c) => m.names.has(c) && COVERS[c]?.some(([a, b]) => sic >= a && sic <= b))
  if (!code) return null
  return { text: `Committee seat (as listed on the date shown): sits on the House ${m.names.get(code)}, whose work covers this company’s industry${sub.sicDescription ? ` (${sub.sicDescription})` : ''}`, url: `https://clerk.house.gov/members/${seat.id}`, date: m.date }
}

// ---------- news ----------

/** The biggest story tagged with this ticker that was out before the trade. */
export function newsReason(stories: Story[], outlets: Map<string, string>, ticker: string, date: string): Reason | null {
  const from = minusDays(date, NEWS_DAYS)
  const found = stories
    .filter((s) => s.tickers.some((t) => cleanTicker(t) === ticker))
    .flatMap((s) => {
      const a = [...s.articles]
        .filter((x) => /^https:\/\//.test(x.url) && Number.isFinite(Date.parse(x.time)))
        .map((x) => ({ x, day: eastern(new Date(x.time)) }))
        .filter((y) => y.day < date && y.day >= from)
        .sort((p, q) => p.x.time.localeCompare(q.x.time))[0]
      return a ? [{ ...a, size: s.articles.length }] : []
    })
    .sort((a, b) => b.size - a.size || b.day.localeCompare(a.day))[0]
  return found ? { text: `In the news: “${found.x.headline}” (${outlets.get(found.x.outlet) ?? found.x.outlet})`, url: found.x.url, date: found.day } : null
}

// ---------- the run ----------

class Refused extends Error {}

async function mineOf(store: Store): Promise<Mine> {
  const lots = (await store.readJson<Lot[]>('holdings/lots.json')).data ?? []
  const watch = (await store.readJson<WatchItem[]>('watchlist.json')).data ?? []
  const tickers = new Set([...lots.map((l) => l.ticker), ...watch.map((w) => w.ticker)].flatMap((t) => (t && !/\.AX$/i.test(t) ? cleanTicker(t) ?? [] : [])))
  const ciks = new Set([...tickers].flatMap((t) => SEC_TICKERS[t] ?? SEC_TICKERS[t.replace(/-/g, '.')] ?? []))
  return { tickers, ciks }
}

export async function runReasons(store: Store, o: ReasonOptions = {}): Promise<ReasonsFile> {
  const log = o.log ?? ((s: string) => console.error(s))
  const f = o.fetch ?? fetch
  const now = o.now ?? new Date()
  const ua = secUserAgent(o.env ?? process.env)
  const company = companyRows((await store.readJson<CompanyFile>(COMPANIES)).data)
  const houseFile = (await store.readJson<PoliticianFile>(POLITICIANS)).data
  const house = politicianRows(houseFile)
  const before = (await store.readJson<ReasonsFile>(REASONS)).data?.trades ?? {}
  // entries for trades that have left the lists go too
  const trades: ReasonsFile['trades'] = {}
  for (const r of [...company, ...house]) if (before[r.key]) trades[r.key] = before[r.key]
  const mine = await mineOf(store)
  const todo = pickTrades(company, house, mine).filter((r) => !trades[r.key])

  let note: string | null = null
  let found = 0
  const save = async () => {
    const file: ReasonsFile = { built: now.toISOString(), note, trades }
    const problem = validate(REASONS, file)
    if (problem) throw new Error(`Not saved: ${problem}`)
    await store.writeText(REASONS, JSON.stringify(file) + '\n', `insiders: possible reasons for ${Object.keys(trades).length} trades`)
    return file
  }
  if (!ua.includes('@')) {
    note = 'the SEC contact setting (SEC_CONTACT) is missing, so reasons are not looked up'
    return save()
  }
  if (!todo.length) return save()

  let next = 0
  let refused: string | null = null
  const get = async (url: string) => {
    if (refused) throw new Refused(refused)
    const wait = next - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    next = Date.now() + (o.secGapMs ?? 130)
    const res = await f(url, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(20_000) })
    if (res.status === 403 || res.status === 429) {
      refused = `the SEC refused the job (${res.status})`
      throw new Refused(refused)
    }
    if (!res.ok) throw new Error(`SEC answered ${res.status}`)
    return res
  }
  /** One answer per address and run, failures included; past the limit = null (next run). */
  const once = <T>(max: number, load: (key: string) => Promise<T>) => {
    const asked = new Map<string, Promise<T | null>>()
    return (key: string): Promise<T | null> => {
      let a = asked.get(key)
      if (!a) {
        if (asked.size >= max) return Promise.resolve(null)
        a = load(key).catch((e) => ((note = `some reasons could not be looked up: ${message(e)}`), null))
        asked.set(key, a)
      }
      return a
    }
  }
  const submissions = once(o.maxCompanies ?? MAX_COMPANIES, async (cik) => (await (await get(`https://data.sec.gov/submissions/CIK${cik.padStart(10, '0')}.json`)).json()) as Submissions)
  const filing = once(o.maxFilings ?? MAX_FILINGS, async (path) => (await get(`https://www.sec.gov/Archives/edgar/data/${path}.txt`)).text())
  // the House is not the SEC: no contact address goes there
  const members = once(1, async () => {
    const res = await f(MEMBERS, { signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(`the House member list answered ${res.status}`)
    return parseMembers(await res.text())
  })

  const stories = (await store.readJson<Story[]>('news/stories.json')).data ?? []
  const outlets = new Map(((await store.readJson<Outlet[]>('news/outlets.json')).data ?? []).map((x) => [x.id, x.name]))
  const reports = new Map((houseFile?.reports ?? []).map((r) => [r.doc, r]))
  let nextReport = 0
  const report = once(MAX_REPORTS, async (doc) => {
    const wait = nextReport - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    nextReport = Date.now() + (o.houseGapMs ?? 200)
    return (o.readReport ?? readHouseReport)(reports.get(doc)!.year, doc)
  })

  for (const r of todo) {
    try {
      const sub = await submissions(String(r.cik))
      if (!sub) continue
      const date = r.date!
      const own: Reason[] = []
      let committee: Reason | null = null
      let seatChecked = true
      if (r.group === 'politician') {
        const [doc, line] = r.key.split('|')
        const list = await members('list')
        const pdf = list && (await report(doc))
        if (!list || !pdf) continue
        const t = pdf.trades[Number(line)]
        if (!t || t.date !== r.date) throw new Error('a House report no longer matches its saved lines')
        own.push(...houseNoteReasons(t, r.side, { url: r.url, date: r.filed }))
        const who = { district: reports.get(doc)!.district, name: r.who ?? '', date }
        committee = committeeReason(list, who, sub)
        seatChecked = !!Number(sub.sic) && !!seatOf(list, who)
      } else {
        const acc = r.key.split('|')[0]
        const xml = await filing(`${r.cik}/${acc.replace(/-/g, '')}/${acc}`)
        if (xml === null) continue
        own.push(...filingReasons(xml, r.side, date, { url: r.url, date: r.filed }))
      }
      const c = companyReasons(sub, r.cik!, date)
      const news = r.ticker ? newsReason(stories, outlets, r.ticker, date) : null
      const list = [...own, c.results, c.event, committee, news].filter((x): x is Reason => !!x).slice(0, MAX_REASONS)
      if (!list.length && (!c.whole || !seatChecked)) continue
      trades[r.key] = list
      found++
    } catch (e) {
      note = `some reasons could not be looked up: ${message(e)}`
    }
  }
  if (refused) note = `${refused}; it tries again next run`
  log(`reasons: ${todo.length} trades to look up, ${found} done${note ? ` (${note})` : ''}`)
  return save()
}
