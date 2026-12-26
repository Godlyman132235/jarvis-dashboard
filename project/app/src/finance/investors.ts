// "What big investors think" (J10): who really holds a share, from their own 13F reports to the SEC, and what
// they have said about it, word for word, with a link. Shapes and rules only: jobs/investors.ts gathers it into
// research/investors.json once a day and BigInvestors.tsx shows it. Plain code, no model.
//
// Picked per share, never from a fixed list of people: every manager that filed is looked at, and only those who
// really hold it can be shown. KNOWN below only puts a style label on names people know. A quote is copied from a
// page that was opened, with its exact words, or it isn't there.

export type Kind = 'value' | 'growth' | 'hedge' | 'australian' | 'other'
export const KIND_LABEL: Record<Kind, string> = {
  value: 'Long-term value investor',
  growth: 'Growth and tech investor',
  hedge: 'Big hedge fund',
  australian: 'Australian fund manager',
  other: 'Fund manager that picks its shares',
}

export interface Holder {
  cik: string
  name: string
  kind: Kind
  /** shares and US$ value on the report's date */
  shares: number
  value: number
  /** % of everything on that manager's report */
  weight: number
  /** how many different holdings are on the report */
  companies: number
  /** against the quarter before; null = no report to compare with, or a share split got in the way */
  change: { kind: 'new' | 'added' | 'cut' | 'same'; pct: number | null } | null
  /** the day it was filed; the holdings are as they were on `period` */
  filed: string
  url: string
}
export interface InvestorQuote {
  text: string
  who: string
  role: string
  /** where it was said */
  source: string
  url: string
  /** YYYY-MM-DD, or YYYY-MM when the page gives only the month */
  published: string
}
export interface InvestorName {
  holders: Holder[]
  /** why there are no holders */
  why: string | null
  quotes: InvestorQuote[]
}
export interface InvestorFile {
  built: string
  /** the SEC file the holdings came from, and the day they describe */
  set: string | null
  period: string | null
  /** last problem, e.g. the SEC refused */
  note: string | null
  /** articles already opened (address → day), so each is asked for once */
  read: Record<string, string>
  names: Record<string, InvestorName>
}

/** Style labels for well-known managers, by the start of the name on their report. Ours, not the SEC's. */
const KNOWN: [Kind, RegExp][] = [
  ['value', /^(berkshire hathaway|baupost|himalaya capital|dodge & cox|harris associates|first eagle|markel|akre capital|gardner russo|ruane,? cunniff|tweedy,? browne|southeastern asset|ariel investments|pzena|yacktman|fairfax financial|oakmark|fundsmith|bill & melinda gates foundation|gates foundation)/i],
  ['growth', /^(ark investment|baillie gifford|tiger global|coatue|lone pine|whale rock|sands capital|jennison|polen capital|dragoneer|altimeter|light street|d1 capital|durable capital|wcm investment|edgewood management|winslow capital)/i],
  ['hedge', /^(pershing square|third point|appaloosa|duquesne|greenlight|viking global|tci fund|elliott investment|elliott management|valueact|soros fund|scion asset|egerton|maverick capital|starboard value|trian|icahn|farallon|hound partners|abrams capital|glenview)/i],
]
/** SEC code for an address in Australia. */
const AUSTRALIA = 'C3'
export function kindOf(name: string, state: string | null): Kind {
  return KNOWN.find(([, re]) => re.test(name.trim()))?.[0] ?? (state === AUSTRALIA ? 'australian' : 'other')
}

/** "BERKSHIRE HATHAWAY INC" → "Berkshire Hathaway Inc"; mixed-case names stay as filed. */
export function tidyName(name: string): string {
  const n = name.replace(/\s+/g, ' ').trim()
  if (/[a-z]/.test(n)) return n
  return n.toLowerCase().replace(/(^|[\s\-&/(.])([a-z])/g, (_, a: string, c: string) => a + c.toUpperCase()).replace(/\b(Llc|Lp|Llp|Plc|Tci|Uk|Us|Usa|Ii|Iii)\b/g, (x) => x.toUpperCase())
}

/** One manager that holds the share, before choosing. */
export interface Candidate extends Omit<Holder, 'kind' | 'weight' | 'name'> {
  name: string
  state: string | null
  /** US$ value of everything on its report */
  total: number
}
const PER_KIND = 2
const MOST = 8
/** Order on the page: he invests for the long term, so those investors come first. */
const ORDER: Kind[] = ['value', 'growth', 'hedge', 'australian', 'other']

/**
 * Who to show for one share. Up to two of each named kind that hold it, then the biggest positions of other
 * managers that pick their shares. Left out: index funds and trading firms (hundreds of holdings), owners whose
 * report is mostly this one company, and specks.
 */
export function pickHolders(all: Candidate[]): Holder[] {
  const rows = all
    .filter((c) => c.shares > 0 && c.value > 0 && c.total >= c.value)
    .map(({ state, total, ...c }) => ({ ...c, total, name: tidyName(c.name), kind: kindOf(c.name, state), weight: (c.value / total) * 100 }))
    .sort((a, b) => b.value - a.value)
  const picks = rows.filter((r) => r.companies >= 5 && r.weight <= 60 && (
    r.kind === 'other' ? r.companies <= 150 && r.weight >= 1 && r.total >= 1e9 : r.kind === 'australian' ? r.companies <= 400 && r.weight >= 0.1 : r.companies <= 1000 && r.weight >= 0.1))
  const named = (['value', 'growth', 'hedge', 'australian'] as const).flatMap((k) => picks.filter((r) => r.kind === k).slice(0, PER_KIND))
  const others = picks.filter((r) => r.kind === 'other').slice(0, Math.max(0, MOST - named.length))
  return [...named, ...others]
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.value - a.value)
    .map(({ total: _, ...r }) => ({ ...r, weight: Math.round(r.weight * 100) / 100 }))
}

/** Against the quarter before. `ratio` = the middle change in share count of everyone who held it both times: far from 1 means a split. */
export function changeOf(now: number, before: number | null, reportedBefore: boolean, ratio: number | null): Holder['change'] {
  if (!reportedBefore) return null
  if (!before) return { kind: 'new', pct: null }
  if (ratio !== null && (ratio > 1.4 || ratio < 0.7)) return null
  const pct = Math.round((now / before - 1) * 1000) / 10
  return Math.abs(pct) < 0.5 ? { kind: 'same', pct: 0 } : { kind: pct > 0 ? 'added' : 'cut', pct }
}

/** What the four kinds he picked are missing for this share, in words; null when none is. */
export function kindGap(holders: Holder[]): string | null {
  const missing = (['value', 'growth', 'hedge'] as const).filter((k) => !holders.some((h) => h.kind === k)).map((k) => ({ value: 'long-term value', growth: 'growth and tech', hedge: 'big hedge fund' })[k])
  const parts = missing.length ? [`No ${missing.join(', ')} investor we can label reported a real position in it.`] : []
  if (!holders.some((h) => h.kind === 'australian')) parts.push('No Australian fund manager reported one either: only those with over US$100 million of US-listed shares have to file, so this is a gap, not proof that none hold it.')
  return parts.length ? parts.join(' ') : null
}

// ---------- quotes in news articles ----------

const NAME = String.raw`(?:\p{Lu}[\p{L}'’.-]*\s+){1,3}\p{Lu}[\p{L}'’-]+`
const SAID = String.raw`(?:said|says|wrote|added|noted|told\s[^,.“”"]{2,30})`
/** Only people who put money into shares for a living; analysts and company bosses are not "big investors". */
const INVESTOR = /\b(portfolio manager|fund manager|money manager|hedge fund manager|chief investment officer|investment manager|head of (?:[\w-]+ ){0,3}(?:equities|investments?))\b/i
const NOT_INVESTOR = /\b(former|ex-|analyst|spokes\w+)\b/i
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Word-for-word quotes about `company` by investors, out of one article. Strict on purpose: the company is named
 * inside the quote, and the person, their job and "said" are in the same sentence. Anything unclear is skipped.
 */
export function quotesIn(text: string, company: string, at: Pick<InvestorQuote, 'source' | 'url' | 'published'>): InvestorQuote[] {
  if (company.length < 3) return []
  // any case after a capital ("NVIDIA", "Nvidia"), so a travel visa is not Visa
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${esc(company)}(?![\\p{L}\\p{N}])`, 'giu')
  const named = (q: string) => [...q.matchAll(re)].some((m) => /^[\p{Lu}\p{N}]/u.test(m[0]))
  const after = new RegExp(String.raw`^\s*(?:${SAID}\s+(${NAME}),\s+(?:an?\s+|the\s+)?([^.;“”"]{6,140}?)|(${NAME}),\s+(?:an?\s+|the\s+)?([^.;“”"]{6,140}?),\s*${SAID}\b[^.“”"]{0,60})(?=[.;]|,\s|$)`, 'u')
  const out: InvestorQuote[] = []
  for (const m of text.matchAll(/(?:^|[\s(—–])[“"]([^\s“”"][^“”"]{38,318}[,.?!])[”"]/gu)) {
    const quote = m[1].replace(/,$/, '')
    if (!named(quote) || quote.includes('[…]')) continue
    const a = after.exec(text.slice(m.index + m[0].length, m.index + m[0].length + 260))
    const who = a?.[1] ?? a?.[3]
    const role = (a?.[2] ?? a?.[4])?.trim()
    if (!who || !role || !INVESTOR.test(role) || NOT_INVESTOR.test(role)) continue
    out.push({ text: quote, who: who.trim(), role, ...at })
  }
  return out
}

const KEEP_QUOTES = 6
const NEWS_DAYS = 365
/** Newest first, no repeats, a year of news quotes. Letters (`always`) stay however old: their date is on them. */
export function mergeQuotes(always: InvestorQuote[], news: InvestorQuote[], today: string): InvestorQuote[] {
  const from = new Date(Date.parse(today) - NEWS_DAYS * 86400_000).toISOString().slice(0, 10)
  const seen = new Set<string>()
  return [...always, ...news.filter((q) => q.published >= from)]
    .filter((q) => !seen.has(q.text) && seen.add(q.text))
    .sort((a, b) => b.published.localeCompare(a.published))
    .slice(0, KEEP_QUOTES)
}
