// Insider trades: one shape for everyone, so the Portfolio page, the home card and each stock page show
// the same trades. Two shared files, written by jobs/insiders.ts and never filtered by anyone's holdings:
//   market/insiders/companies.json    company insiders' open-market buys and sales, whole US market (SEC Form 4)
//   market/insiders/politicians.json  US House members' trades, read from each report's PDF (House Clerk)
// Pure code: no fetching here (useInsiders.ts), nothing invented. Missing = null; politicians report
// amount ranges, and a range is never turned into one dollar figure.
import { amountLabel, KIND_LABEL, OWNER_LABEL, type TradeKind, type TradeOwner } from './houseTrades'

export type Group = 'politician' | 'ceo' | 'exec' | 'director' | 'owner' | 'other'
export type Side = 'buy' | 'sell' | 'other'

/** One person's buys (or sales) of one stock on one day, from one SEC report. */
export interface CompanyTrade {
  /** SEC accession number, e.g. "0001696841-26-000022" */
  acc: string
  /** the company's SEC number */
  cik: number
  ticker: string | null
  company: string | null
  who: string
  role: string | null
  group: Exclude<Group, 'politician'>
  side: 'buy' | 'sell'
  date: string
  filed: string
  shares: number | null
  /** average price per share, US$ */
  price: number | null
  /** US$, only when every line of the trade had shares and a price */
  value: number | null
}

export interface CompanyFile {
  built: string
  source: string
  /** first filing day covered */
  from: string
  /** reports SEC listed that could not be read (tried again next run) */
  unread: number
  /** last problem, in plain words */
  note: string | null
  trades: CompanyTrade[]
}

export interface PoliticianTrade {
  ticker: string | null
  cik: number | null
  asset: string | null
  /** House asset code: ST stock, OP option... */
  kind: string | null
  type: TradeKind | null
  date: string | null
  min: number | null
  max: number | null
  owner: TradeOwner | null
  note: string | null
  /** true = this line corrects one in an earlier report */
  amended: boolean
}

export interface PoliticianReport {
  doc: string
  year: number
  filed: string
  name: string
  district: string
  /** true = a paper report: a picture with no text to read */
  scanned: boolean
  trades: PoliticianTrade[]
}

export interface PoliticianFile {
  built: string
  source: string
  from: string
  unread: number
  note: string | null
  reports: PoliticianReport[]
}

/** A live Form 4 line from /api/sec/insiders (all codes, not only buys and sales). */
export interface LiveRow {
  owner: string | null
  role: string | null
  group?: Exclude<Group, 'politician'>
  date: string | null
  code: string | null
  acquired: boolean
  shares: number | null
  price: number | null
  after: number | null
  filed: string
  url: string
}

/** What every list shows. */
export interface Row {
  key: string
  group: Group
  who: string | null
  role: string | null
  ticker: string | null
  cik: number | null
  company: string | null
  side: Side
  /** "Buy", "Sell (partial)", "Award / grant"... */
  what: string
  date: string | null
  filed: string
  shares: number | null
  price: number | null
  /** exact US$ value (company insiders only) */
  value: number | null
  /** reported range (politicians only) */
  amount: string | null
  /** for sorting only: the value, or the bottom of the range */
  size: number
  after: number | null
  note: string | null
  url: string
}

export const GROUPS: { id: Group; label: string; one: string }[] = [
  { id: 'politician', label: 'Politicians', one: 'Politician' },
  { id: 'ceo', label: 'CEOs', one: 'CEO' },
  { id: 'exec', label: 'Other executives', one: 'Executive' },
  { id: 'director', label: 'Directors', one: 'Director' },
  { id: 'owner', label: 'Big shareholders', one: 'Owns 10%+' },
  { id: 'other', label: 'Other', one: 'Other' },
]
export const groupOne = (g: Group) => GROUPS.find((x) => x.id === g)!.one

export const CODE: Record<string, string> = { P: 'Buy', S: 'Sale', A: 'Award / grant', M: 'Option exercise', F: 'Tax withholding', G: 'Gift', D: 'Returned to company', C: 'Conversion', X: 'Option exercise' }

/** One spelling for a US ticker: "NYSE: BRK.B" → "BRK-B", "GOOG, GOOGL" → "GOOG", "NONE" → null. */
export function cleanTicker(raw: string | null | undefined): string | null {
  const first = (raw ?? '').toUpperCase().replace(/^[\s("'[]*(?:NYSE|NASDAQ|AMEX|OTC|CBOE)[A-Z ]*:\s*/, '').replace(/^[\s("'[]+/, '').split(/[\s,;&)\]"']+/)[0] ?? ''
  const t = first.replace(/[./]/g, '-').replace(/-+$/, '')
  return /^[A-Z][A-Z0-9]{0,5}(?:-[A-Z0-9]{1,3})?$/.test(t) && !['NONE', 'N-A', 'NA', 'NULL', 'NIL', 'TBD', 'NYSE', 'NASDAQ', 'AMEX'].includes(t) ? t : null
}

/** "SMITH JANE A" and "Smith Jane A" are the same person. */
const personKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Lines of one side and day become one trade: total shares, average price, total value. */
export function groupLines(rows: Pick<LiveRow, 'date' | 'code' | 'shares' | 'price'>[]): Pick<CompanyTrade, 'side' | 'date' | 'shares' | 'price' | 'value'>[] {
  const m = new Map<string, { side: 'buy' | 'sell'; date: string; lines: { shares: number | null; price: number | null }[] }>()
  for (const r of rows) {
    if ((r.code !== 'P' && r.code !== 'S') || !r.date) continue
    const side = r.code === 'P' ? 'buy' : 'sell'
    const k = `${side}|${r.date}`
    const g = m.get(k) ?? { side, date: r.date, lines: [] }
    g.lines.push(r)
    m.set(k, g)
  }
  return [...m.values()].map(({ side, date, lines }) => {
    const allShares = lines.every((l) => l.shares !== null)
    const shares = allShares ? lines.reduce((s, l) => s + l.shares!, 0) : null
    // a price of 0 on an open-market trade means "see the footnote", not free shares
    const priced = allShares && lines.every((l) => l.price !== null && l.price > 0)
    const value = priced ? lines.reduce((s, l) => s + l.shares! * l.price!, 0) : null
    return {
      side, date,
      shares: shares === null ? null : Math.round(shares * 1000) / 1000,
      price: value !== null && shares ? Math.round((value / shares) * 10000) / 10000 : null,
      value: value === null ? null : Math.round(value),
    }
  })
}

const tradeKey = (t: CompanyTrade) => `${t.cik}|${personKey(t.who)}|${t.side}|${t.date}`

/**
 * Add freshly read reports. A report read twice replaces itself; a correction (Form 4/A) replaces the
 * same person's same-day trade it corrects (the latest correction wins, whatever order they were read in).
 * Two ordinary reports for the same day both stay.
 */
export function mergeCompany(old: CompanyTrade[], fresh: { trades: CompanyTrade[]; amended: boolean }[], from: string): CompanyTrade[] {
  let all = old
  const order = (f: (typeof fresh)[number]) => `${Number(f.amended)}|${f.trades[0]?.filed ?? ''}|${f.trades[0]?.acc ?? ''}`
  for (const f of [...fresh].sort((a, b) => (order(a) < order(b) ? -1 : 1))) {
    if (!f.trades.length) continue
    const acc = new Set(f.trades.map((t) => t.acc))
    const fixes = f.amended ? new Set(f.trades.map(tradeKey)) : null
    all = [...all.filter((t) => !acc.has(t.acc) && !fixes?.has(tradeKey(t))), ...f.trades]
  }
  return all.filter((t) => t.filed >= from).sort((a, b) => (a.filed !== b.filed ? (a.filed < b.filed ? 1 : -1) : (b.value ?? 0) - (a.value ?? 0) || (a.acc < b.acc ? -1 : 1)))
}

export const secUrl = (cik: number, acc: string) => `https://www.sec.gov/Archives/edgar/data/${cik}/${acc.replace(/-/g, '')}/${acc}-index.htm`
export const housePdf = (year: number, doc: string) => `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${year}/${doc}.pdf`

export function companyRows(file: Pick<CompanyFile, 'trades'> | null): Row[] {
  return (file?.trades ?? []).map((t) => ({
    key: `${t.acc}|${t.side}|${t.date}`, group: t.group, who: t.who, role: t.role, ticker: t.ticker, cik: t.cik, company: t.company,
    side: t.side, what: t.side === 'buy' ? CODE.P : CODE.S, date: t.date, filed: t.filed, shares: t.shares, price: t.price, value: t.value,
    amount: null, size: t.value ?? 0, after: null, note: null, url: secUrl(t.cik, t.acc),
  }))
}

const lineKey = (r: PoliticianReport, t: PoliticianTrade) => `${personKey(r.name)}|${t.ticker ?? t.asset}|${t.type}|${t.date}|${t.owner}`

/** A corrected line replaces the same trade in that member's earlier reports, so it isn't listed twice. */
export function politicianRows(file: Pick<PoliticianFile, 'reports'> | null): Row[] {
  const fixed = new Map<string, string>()
  for (const r of file?.reports ?? []) for (const t of r.trades) if (t.amended && r.filed > (fixed.get(lineKey(r, t)) ?? '')) fixed.set(lineKey(r, t), r.filed)
  const replaced = (r: PoliticianReport, t: PoliticianTrade) => r.filed < (fixed.get(lineKey(r, t)) ?? '')
  return (file?.reports ?? []).flatMap((r) =>
    r.trades.flatMap((t, i): Row[] => replaced(r, t) ? [] : [{
      key: `${r.doc}|${i}`, group: 'politician', who: r.name.replace(/^Hon\.\s*/, ''),
      role: [`US House ${r.district}`, t.owner && t.owner !== 'self' ? OWNER_LABEL[t.owner].toLowerCase() : null].filter(Boolean).join(' · '),
      ticker: t.ticker, cik: t.cik, company: t.asset,
      side: t.type === 'buy' ? 'buy' : t.type === 'sell' || t.type === 'partial_sell' ? 'sell' : 'other',
      what: `${t.type ? KIND_LABEL[t.type].word : 'Type unreadable'}${t.kind === 'OP' ? ' (options)' : ''}${t.amended ? ' (corrected)' : ''}`,
      date: t.date, filed: r.filed, shares: null, price: null, value: null,
      amount: t.min === null ? null : amountLabel({ min: t.min, max: t.max }), size: t.min ?? 0, after: null, note: t.note, url: housePdf(r.year, r.doc),
    }]),
  )
}

/** "US$500,001 – US$1,000,000" → "$500K–$1M", for one-line rows (the full range is in the tooltip). */
export const shortAmount = (amount: string): string =>
  amount.replace(/US\$([\d,]+)/g, (_, n: string) => {
    const v = Number(n.replace(/,/g, ''))
    return v >= 1e6 ? `$${+(v / 1e6).toFixed(1)}M` : v >= 1000 ? `$${Math.round(v / 1000)}K` : `$${v}`
  }).replace(' – ', '–')

/** "…/000169684126000022/x.xml" → "0001696841-26-000022" */
export function accOf(url: string): string | null {
  const m = /\/(\d{10})(\d{2})(\d{6})\//.exec(url)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

export function liveRows(rows: LiveRow[], ticker: string, cik: number | null): Row[] {
  return rows.map((r, i) => {
    const value = r.shares !== null && r.price !== null && r.price > 0 ? r.shares * r.price : null
    return {
      key: `live|${r.url}|${i}`, group: r.group ?? 'other', who: r.owner, role: r.role, ticker, cik, company: null,
      side: r.code === 'P' ? 'buy' : r.code === 'S' ? 'sell' : 'other', what: CODE[r.code ?? ''] ?? (r.code ? `Code ${r.code}` : 'Type unreadable'),
      date: r.date, filed: r.filed, shares: r.shares, price: r.price, value, amount: null, size: value ?? 0, after: r.after, note: null, url: r.url,
    }
  })
}

/** Newest report first; same day = largest first. */
export const newestFirst = (a: Row, b: Row) => (a.filed !== b.filed ? (a.filed < b.filed ? 1 : -1) : b.size - a.size || ((a.date ?? '') < (b.date ?? '') ? 1 : -1))

/** Is this row about this stock? Same SEC company number counts too (GOOG and GOOGL, BRK.A and BRK.B). */
export const isStock = (r: Pick<Row, 'ticker' | 'cik'>, ticker: string, cik: number | null) => (cik !== null && r.cik === cik) || (r.ticker !== null && r.ticker === cleanTicker(ticker))

/** Everything known about one stock: politicians + the live SEC list + saved SEC trades the live list hasn't got. */
export function stockRows(o: { ticker: string; cik: number | null; live: LiveRow[]; company: Row[]; politicians: Row[] }): Row[] {
  const have = new Set(o.live.map((r) => accOf(r.url)))
  return [
    ...liveRows(o.live, o.ticker, o.cik),
    ...o.company.filter((r) => isStock(r, o.ticker, o.cik) && !have.has(r.key.split('|')[0])),
    ...o.politicians.filter((r) => isStock(r, o.ticker, o.cik)),
  ].sort(newestFirst)
}

export interface Filter {
  group: Group | 'all'
  side: 'all' | 'buy' | 'sell'
  q: string
  /** only these tickers (cleaned); null = every stock */
  only: Set<string> | null
}

export function filterRows(rows: Row[], f: Filter): Row[] {
  const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((r) => {
    if (f.group !== 'all' && r.group !== f.group) return false
    if (f.side !== 'all' && r.side !== f.side) return false
    if (f.only && !(r.ticker && f.only.has(r.ticker))) return false
    if (!words.length) return true
    const text = `${r.ticker ?? ''} ${r.who ?? ''} ${r.role ?? ''} ${r.company ?? ''}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

export function groupCounts(rows: Row[]): Record<Group | 'all', number> {
  const n = { all: rows.length, politician: 0, ceo: 0, exec: 0, director: 0, owner: 0, other: 0 }
  for (const r of rows) n[r.group]++
  return n
}
