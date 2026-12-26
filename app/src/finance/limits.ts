// His own limits and aims (Settings → Holdings, portfolio/limits.json), all in % of everything he has invested, and how
// much of it is in each country. A country's line = his ETFs by where they INVEST (not where they are listed) plus single
// shares by where they are listed. Mutual funds are in no country's line: they only have their own aim. Crypto is in
// neither. All of it counts in the total. Every number is empty until he fills it in.
import { shortName } from './headlines'

/** Where he says a holding invests, when no free source does: a country, or MANY = no single country (gold, cash, a mix). */
export const MANY = 'MANY'
export interface CountryPick {
  /** null = taken back */
  country: string | null
  updated: string
}
export interface Limits {
  /** the most in one company; null = not set (every number here) */
  company: number | null
  /** the most in the US */
  us: number | null
  /** what he aims for in the US */
  usAim?: number | null
  /** the most in any other country */
  other?: number | null
  /** what he aims for in all mutual funds, and in all ETFs, together */
  funds?: number | null
  etfs?: number | null
  /** ticker → his pick */
  countries?: Record<string, CountryPick>
  updated: string
}
/** The numbers he can set (the fields after `us` came with J101: an older file doesn't have them). */
export type LimitName = 'company' | 'us' | 'usAim' | 'other' | 'funds' | 'etfs'
export const NO_LIMITS: Limits = { company: null, us: null, updated: new Date(0).toISOString() }

const pctOk = (x: unknown) => x === null || (typeof x === 'number' && x > 0 && x <= 100)
const pickOk = (x: unknown) => {
  const p = x as CountryPick | null
  return !!p && typeof p === 'object' && (p.country === null || p.country === MANY || /^[A-Z]{2}$/.test(p.country)) && Number.isFinite(Date.parse(p.updated))
}
export const limitsOk = (x: unknown): x is Limits => {
  const l = x as Limits | null
  if (!l || typeof l !== 'object' || !pctOk(l.company) || !pctOk(l.us) || !Number.isFinite(Date.parse(l.updated))) return false
  if (![l.usAim, l.other, l.funds, l.etfs].every((v) => v === undefined || pctOk(v))) return false
  return l.countries === undefined || (!!l.countries && typeof l.countries === 'object' && !Array.isArray(l.countries) && Object.values(l.countries).every(pickOk))
}
/** The numbers: newest file wins. The picks: newest wins fund by fund. A device that never set anything makes no file. */
export function mergeLimits(local: Limits, remote: Limits | null): Limits | null {
  if (!remote) return Date.parse(local.updated) > 0 || Object.keys(local.countries ?? {}).length ? local : null
  const [base, rest] = Date.parse(remote.updated) > Date.parse(local.updated) ? [remote, local] : [local, remote]
  const newer = Object.entries(rest.countries ?? {}).filter(([t, p]) => !base.countries?.[t] || Date.parse(p.updated) > Date.parse(base.countries[t].updated))
  return newer.length ? { ...base, countries: { ...base.countries, ...Object.fromEntries(newer) } } : base
}

/** A fund's own published country figures (/api/fund/countries). `rest` = the % its company leaves unnamed: cash, "Other". */
export interface Split {
  countries: { code: string; pct: number }[]
  rest: number
  date: string
  source: string
  url: string
}
export type Lookup = { split: Split } | { why: string } | { loading: true }

export interface Position {
  ticker: string
  name: string | null
  /** Yahoo's kind of holding: EQUITY, ETF, MUTUALFUND, CRYPTOCURRENCY, … */
  type: string | null
  currency: string
  /** null = no price or exchange rate */
  valueAud: number | null
}

/**
 * Yahoo calls some ASX funds plain shares (VTS.AX, VEU.AX, GOLD.AX), which would count them where they are listed. The name
 * only says WHAT it is (a fund), never where it invests: that still comes from the fund company or from him.
 */
export const kindOf = (type: string | null, name: string | null) => (type === 'EQUITY' && /\b(ETF|ETC|ETP|ETN|Structured)\b/i.test(name ?? '') ? 'ETF' : type)

const names = new Intl.DisplayNames('en', { type: 'region', style: 'short' })
export const countryName = (code: string) => (code === 'US' ? 'United States' : code === 'GB' ? 'United Kingdom' : names.of(code) ?? code)
/** "2026-12-24" → "24 Dec 2026" */
export const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const share = (p: { type: string | null }) => p.type === 'EQUITY'

export type Place =
  | { parts: { code: string; pct: number }[]; rest: number; from: 'published' | 'picked' | 'listed'; split?: Split }
  | { many: true }
  | { unknown: string; loading?: boolean }
/** Where one ETF or share counts: the fund's own figures, else his pick, else (a share only) where it is listed. Never its name. */
export function placeOf(p: { ticker: string; type: string | null; currency: string }, limits: Limits, look: Lookup | undefined): Place {
  const all = (code: string, from: 'picked' | 'listed'): Place => ({ parts: [{ code, pct: 100 }], rest: 0, from })
  if (p.type === 'ETF' && look && 'split' in look) return { parts: look.split.countries, rest: look.split.rest, from: 'published', split: look.split }
  const pick = limits.countries?.[p.ticker.toUpperCase()]?.country
  if (pick) return pick === MANY ? { many: true } : all(pick, 'picked')
  if (share(p)) return /\.AX$/i.test(p.ticker) ? all('AU', 'listed') : p.currency === 'USD' ? all('US', 'listed') : { unknown: p.currency ? 'not listed in the US or Australia' : 'the price service doesn’t say where it is listed' }
  return look && 'why' in look ? { unknown: look.why } : { unknown: 'still checking', loading: true }
}

export interface CountryLine {
  code: string
  name: string
  /** % of everything he holds, and the parts of it that come from ETFs and from single shares */
  pct: number
  etfs: number
  shares: number
  limit: number | null
  aim: number | null
  over: boolean
}
export interface Spread {
  /** biggest first */
  lines: CountryLine[]
  /** ETFs and shares in no line yet, because nobody has said where they invest */
  unknown: { ticker: string; name: string | null; pct: number; why: string; loading: boolean }[]
  /** ones he marked as having no single country */
  many: { ticker: string; pct: number }[]
  /** % his funds leave unnamed (cash, "Other"), % in all ETFs, all mutual funds, all single shares, and the rest (crypto) */
  unnamed: number
  etfs: number
  funds: number
  shares: number
  other: number
  /** the published figures used, one per fund */
  sources: { ticker: string; split: Split }[]
  why?: undefined
}

const round = (x: number) => Math.round(x * 10) / 10
/** The one thing that stops every percentage: nothing held, or a holding with no price or kind. */
function noTotal(positions: Position[]): string | null {
  if (!positions.length) return 'no holdings yet'
  const gap = positions.find((p) => p.valueAud === null) ?? positions.find((p) => !p.type)
  if (gap) return `${gap.valueAud === null ? 'no price or exchange rate' : 'no word on whether it is a share or a fund'} for ${gap.ticker}, so the percentages would be wrong`
  return positions.reduce((s, p) => s + p.valueAud!, 0) > 0 ? null : 'the holdings add up to nothing'
}
const limitFor = (code: string, l: Limits) => (code === 'US' ? l.us : l.other ?? null)
const lineOf = (code: string, etfs: number, shares: number, l: Limits): CountryLine => {
  const pct = round(etfs + shares)
  const limit = limitFor(code, l)
  return { code, name: countryName(code), pct, etfs: round(etfs), shares: round(shares), limit, aim: code === 'US' ? l.usAim ?? null : null, over: limit !== null && pct > limit }
}

/** Everything he holds, by country. The lines and what is in none of them always add up to the whole. */
export function spreadOf(positions: Position[], limits: Limits, looks: Record<string, Lookup | undefined>): Spread | { why: string } {
  const why = noTotal(positions)
  if (why) return { why }
  const total = positions.reduce((s, p) => s + p.valueAud!, 0)
  const sum = (ps: Position[]) => (ps.reduce((s, p) => s + p.valueAud!, 0) / total) * 100
  const held = new Map<string, Position[]>()
  for (const p of positions) held.set(p.ticker.toUpperCase(), [...(held.get(p.ticker.toUpperCase()) ?? []), p])
  const by = new Map<string, { etfs: number; shares: number }>()
  const out = { unknown: [] as Spread['unknown'], many: [] as Spread['many'], sources: [] as Spread['sources'], unnamed: 0 }
  for (const [ticker, lots] of held) {
    const p = lots[0]
    if (p.type !== 'ETF' && !share(p)) continue
    const pct = sum(lots)
    const place = placeOf(p, limits, looks[ticker])
    if ('unknown' in place) out.unknown.push({ ticker, name: p.name, pct: round(pct), why: place.unknown, loading: !!place.loading })
    else if ('many' in place) out.many.push({ ticker, pct: round(pct) })
    else {
      if (place.split) out.sources.push({ ticker, split: place.split })
      out.unnamed += (pct * place.rest) / 100
      for (const c of place.parts) {
        const at = by.get(c.code) ?? { etfs: 0, shares: 0 }
        at[share(p) ? 'shares' : 'etfs'] += (pct * c.pct) / 100
        by.set(c.code, at)
      }
    }
  }
  const kind = (t: string) => sum(positions.filter((p) => p.type === t))
  const [etfs, funds, shares] = [kind('ETF'), kind('MUTUALFUND'), kind('EQUITY')]
  return {
    ...out,
    lines: [...by].map(([code, v]) => lineOf(code, v.etfs, v.shares, limits)).sort((a, b) => b.pct - a.pct || (a.name < b.name ? -1 : 1)),
    unnamed: round(out.unnamed),
    etfs: round(etfs),
    funds: round(funds),
    shares: round(shares),
    other: round(Math.max(0, 100 - etfs - funds - shares)),
  }
}

export interface Check {
  label: string
  /** % of everything held */
  pct: number
  limit: number
  aim?: number | null
  over: boolean
}
export type LimitCheck = { checks: Check[]; notes: string[]; /** its country has to be picked by him */ pick?: boolean; why?: undefined } | { checks?: undefined; notes?: undefined; pick?: undefined; why: string }

/** One company even when he holds two listings or share classes of it (GOOG and GOOGL, BHP and BHP.AX). */
const companyKey = (p: { ticker: string; name: string | null }) => (p.name ? shortName(p.name).toLowerCase() : p.ticker.toUpperCase())
/** A fund over many countries: its biggest ones, and any that is over. */
const MOST_LINES = 3

/**
 * The limits for the stock or fund on screen: a share gets its company's line and its country's, a fund only its countries'.
 * Until its quote says what it is, nothing is said about it: `noQuote` = why the quote can't be had, null = still on its way.
 */
export function checkLimits(o: { symbol: string; name: string | null; type: string | null; currency: string; noQuote?: string | null; positions: Position[]; limits: Limits; looks: Record<string, Lookup | undefined> }): LimitCheck {
  const { positions, limits } = o
  if (limits.company === null && limits.us === null && (limits.other ?? null) === null) return { why: 'your limits are not filled in yet: Settings → Holdings → Your limits' }
  const spread = spreadOf(positions, limits, o.looks)
  if (spread.why !== undefined) return { why: spread.why }
  const total = positions.reduce((s, p) => s + p.valueAud!, 0)
  const symbol = o.symbol.toUpperCase()
  const held = positions.find((p) => p.ticker.toUpperCase() === symbol)
  const [type, name, currency] = [o.type ?? held?.type ?? null, o.name ?? held?.name ?? null, o.currency || held?.currency || '']
  if (!type) return o.noQuote ? { why: `no quote for ${symbol} (${o.noQuote}), so what it is and its country can’t be checked` } : { checks: [], notes: ['Waiting for its quote before checking it against your limits…'] }
  const checks: Check[] = []
  const notes: string[] = []
  if (type === 'EQUITY') {
    if (limits.company !== null) {
      const key = companyKey({ ticker: symbol, name })
      const mine = positions.filter((x) => share(x) && (x.ticker.toUpperCase() === symbol || companyKey(x) === key))
      const p = round((mine.reduce((s, x) => s + x.valueAud!, 0) / total) * 100)
      checks.push({ label: 'This company', pct: p, limit: limits.company, over: p > limits.company })
    } else notes.push('No limit set for one company.')
  } else if (type !== 'ETF') return { checks, notes: [type === 'MUTUALFUND' ? 'Mutual funds are not counted in any country’s limit.' : 'This isn’t a share or an ETF, so none of your limits is about it.'] }

  const place = placeOf({ ticker: symbol, type, currency }, limits, o.looks[symbol])
  if ('unknown' in place) return { checks, notes: [...notes, place.loading ? 'Checking which countries it invests in…' : `Its country isn’t known: ${place.unknown}. Until you pick one it is in no country’s line.`], pick: !place.loading }
  if ('many' in place) return { checks, notes: [...notes, 'You marked it as having no single country, so it is in no country’s line.'], pick: true }
  const lines = place.parts.map(({ code }) => spread.lines.find((l) => l.code === code) ?? lineOf(code, 0, 0, limits))
  const shown = lines.filter((l, i) => i < MOST_LINES || l.over)
  for (const l of shown) {
    if (l.limit !== null) checks.push({ label: `${l.name}, ETFs and shares together`, pct: l.pct, limit: l.limit, aim: l.aim, over: l.over })
    else notes.push(`No limit set for ${l.code === 'US' ? 'the United States' : l.name}.`)
  }
  if (lines.length > shown.length) notes.push(`It covers ${lines.length} countries: its ${shown.length} that matter most here are shown.`)
  if (place.split) notes.push(`Countries: ${place.split.source}, ${dayLabel(place.split.date)}.`)
  if (place.from === 'picked') notes.push('You picked this country.')
  if (spread.unknown.length) notes.push(`Not in any line yet, country not known: ${spread.unknown.map((u) => u.ticker).join(', ')}.`)
  return { checks, notes, pick: place.from === 'picked' }
}
