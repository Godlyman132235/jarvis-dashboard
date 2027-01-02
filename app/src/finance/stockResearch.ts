// research/stocks.json: company numbers that change slowly (sector, EPS, dividend, analysts'
// target, next earnings date), fetched once a day by jobs/research.ts from Alpha Vantage's free
// tier and cached in jarvis-data so the app never spends the ~25 free calls a day itself.
// Plain code only. A value Alpha Vantage leaves blank ("None", "-", "0" where 0 is impossible)
// stays null: the page shows "no data", never a guess.

export const AV_SOURCE_OVERVIEW = 'Alpha Vantage company overview'
export const AV_SOURCE_EARNINGS = 'Alpha Vantage earnings calendar'
export const AV_SOURCE_HISTORY = 'Alpha Vantage earnings history'

export interface Overview {
  fetched: string
  source: string
  name: string | null
  sector: string | null
  industry: string | null
  currency: string | null
  marketCap: number | null
  eps: number | null
  peTrailing: number | null
  peForward: number | null
  peg: number | null
  beta: number | null
  dividendPerShare: number | null
  dividendYield: number | null
  exDividendDate: string | null
  /** the day the dividend is paid (files written before J17 have none) */
  dividendDate?: string | null
  targetPrice: number | null
  ratings: { strongBuy: number; buy: number; hold: number; sell: number; strongSell: number } | null
  profitMargin: number | null
  revenueGrowthYoY: number | null
  earningsGrowthYoY: number | null
  latestQuarter: string | null
}

export interface NextEarnings {
  fetched: string
  source: string
  reportDate: string
  fiscalDateEnding: string | null
  estimate: number | null
  currency: string | null
  /** when in the US day, if the calendar says (J17) */
  time?: 'before-open' | 'after-close' | null
}

/** One quarter already reported: profit per share against what analysts had expected. */
export interface PastQuarter {
  end: string
  reported: string | null
  eps: number
  estimate: number | null
}
export interface PastEarnings {
  fetched: string
  source: string
  /** the coming report date it was fetched ahead of: fetched once for each report */
  for: string
  /** newest first */
  quarters: PastQuarter[]
}

export interface ResearchName {
  overview?: Overview
  earnings?: NextEarnings | null
  /** only for names about to report (J19) */
  past?: PastEarnings
}

export interface ResearchFile {
  built: string
  /** Perth date Alpha Vantage was last called by this job (once a day) */
  avDate: string | null
  /** Alpha Vantage calls made on avDate */
  avCalls: number
  /** last problem, e.g. the free limit was reached */
  note: string | null
  names: Record<string, ResearchName>
}

/** Alpha Vantage writes missing numbers as "None", "-", "" or nothing. */
export function avNum(v: unknown, opts: { positive?: boolean } = {}): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && (!opts.positive || v > 0) ? v : null
  if (typeof v !== 'string') return null
  const s = v.trim()
  if (!s || s === 'None' || s === '-' || s === 'N/A') return null
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return opts.positive && n <= 0 ? null : n
}
const avStr = (v: unknown): string | null => (typeof v === 'string' && v.trim() && v.trim() !== 'None' && v.trim() !== '-' ? v.trim() : null)
const avDate = (v: unknown): string | null => {
  const s = avStr(v)
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null
}
const title = (s: string | null) => (s ? s.toLowerCase().replace(/(^|[\s\-/&(])([a-z])/g, (_, a: string, c: string) => a + c.toUpperCase()) : null)

/** Alpha Vantage answers an over-limit or bad request with 200 + a message instead of data. */
export function avRefusal(j: unknown): string | null {
  if (!j || typeof j !== 'object') return 'empty answer'
  const o = j as Record<string, unknown>
  for (const k of ['Information', 'Note', 'Error Message']) if (typeof o[k] === 'string') return String(o[k]).slice(0, 200)
  return null
}

export function parseOverview(j: Record<string, unknown>, fetched: string): Overview | null {
  if (avRefusal(j) || !avStr(j.Symbol)) return null
  const r = (k: string) => avNum(j[k])
  const counts = ['AnalystRatingStrongBuy', 'AnalystRatingBuy', 'AnalystRatingHold', 'AnalystRatingSell', 'AnalystRatingStrongSell'].map((k) => avNum(j[k]))
  return {
    fetched,
    source: AV_SOURCE_OVERVIEW,
    name: avStr(j.Name),
    sector: title(avStr(j.Sector)),
    industry: title(avStr(j.Industry)),
    currency: avStr(j.Currency),
    marketCap: avNum(j.MarketCapitalization, { positive: true }),
    eps: r('EPS'),
    peTrailing: avNum(j.TrailingPE, { positive: true }) ?? avNum(j.PERatio, { positive: true }),
    peForward: avNum(j.ForwardPE, { positive: true }),
    peg: r('PEGRatio'),
    beta: r('Beta'),
    dividendPerShare: avNum(j.DividendPerShare, { positive: true }),
    dividendYield: avNum(j.DividendYield, { positive: true }),
    exDividendDate: avDate(j.ExDividendDate),
    dividendDate: avDate(j.DividendDate) ?? undefined,
    targetPrice: avNum(j.AnalystTargetPrice, { positive: true }),
    ratings: counts.every((c) => c !== null) && counts.some((c) => c! > 0)
      ? { strongBuy: counts[0]!, buy: counts[1]!, hold: counts[2]!, sell: counts[3]!, strongSell: counts[4]! }
      : null,
    profitMargin: r('ProfitMargin'),
    revenueGrowthYoY: r('QuarterlyRevenueGrowthYOY'),
    earningsGrowthYoY: r('QuarterlyEarningsGrowthYOY'),
    latestQuarter: avDate(j.LatestQuarter),
  }
}

/** Split one CSV line, allowing "quoted, fields". */
function csvLine(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',') { out.push(cur); cur = '' } else cur += c
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

/**
 * EARNINGS_CALENDAR answers CSV: symbol,name,reportDate,fiscalDateEnding,estimate,currency,timeOfTheDay.
 * Keeps only our tickers and only dates from `today` on; the soonest date per ticker wins.
 * Returns null when the answer is not that CSV (an error page, an empty body), so the caller
 * keeps the dates it already had instead of wiping them.
 */
export function parseEarningsCsv(csv: string, tickers: Iterable<string>, today: string, fetched: string): Record<string, NextEarnings> | null {
  const lines = csv.replace(/\r/g, '').split('\n').filter((l) => l.trim())
  if (lines.length < 1) return null
  const head = csvLine(lines[0]).map((h) => h.toLowerCase())
  const col = (n: string) => head.indexOf(n.toLowerCase())
  const iSym = col('symbol'), iDate = col('reportDate'), iFy = col('fiscalDateEnding'), iEst = col('estimate'), iCur = col('currency'), iTime = col('timeOfTheDay')
  if (iSym < 0 || iDate < 0) return null
  const want = new Set([...tickers].map((t) => t.toUpperCase()))
  const out: Record<string, NextEarnings> = {}
  for (const l of lines.slice(1)) {
    const f = csvLine(l)
    const sym = (f[iSym] ?? '').toUpperCase()
    const date = avDate(f[iDate])
    if (!want.has(sym) || !date || date < today) continue
    if (out[sym] && out[sym].reportDate <= date) continue
    out[sym] = {
      fetched,
      source: AV_SOURCE_EARNINGS,
      reportDate: date,
      fiscalDateEnding: iFy >= 0 ? avDate(f[iFy]) : null,
      estimate: iEst >= 0 ? avNum(f[iEst]) : null,
      currency: iCur >= 0 ? avStr(f[iCur]) : null,
      ...(f[iTime] === 'pre-market' ? { time: 'before-open' as const } : f[iTime] === 'post-market' ? { time: 'after-close' as const } : {}),
    }
  }
  return out
}

export const PAST_QUARTERS = 8
/** How close a report has to be before its history is fetched, and how many names a day. */
export const PREVIEW_DAYS = 21
export const MAX_HISTORIES = 3

/** EARNINGS answers { quarterlyEarnings: [...] }, newest first. null when the answer is not that. */
export function parseEarningsHistory(j: Record<string, unknown>, fetched: string, forDate: string): PastEarnings | null {
  if (avRefusal(j) || !Array.isArray(j.quarterlyEarnings)) return null
  const quarters = (j.quarterlyEarnings as Record<string, unknown>[])
    .flatMap((q) => {
      const end = avDate(q?.fiscalDateEnding)
      const eps = avNum(q?.reportedEPS)
      return end && eps !== null ? [{ end, reported: avDate(q.reportedDate), eps, estimate: avNum(q.estimatedEPS) }] : []
    })
    .sort((a, b) => (a.end < b.end ? 1 : -1))
    .slice(0, PAST_QUARTERS)
  return { fetched, source: AV_SOURCE_HISTORY, for: forDate, quarters }
}

/** Names reporting within PREVIEW_DAYS whose history is not yet fetched for that report: held first, then soonest. */
export function pickHistoryTargets(tickers: string[], held: Set<string>, names: Record<string, ResearchName>, today: string, cap: number): string[] {
  const due = tickers.flatMap((t) => {
    const date = names[t]?.earnings?.reportDate
    if (!date || names[t]?.past?.for === date) return []
    const days = daysUntil(date, today)
    return days >= 0 && days <= PREVIEW_DAYS ? [{ t, date }] : []
  })
  return due.sort((a, b) => Number(held.has(b.t)) - Number(held.has(a.t)) || a.date.localeCompare(b.date) || a.t.localeCompare(b.t)).slice(0, Math.max(0, cap)).map((x) => x.t)
}

/** Alpha Vantage's free fundamentals cover US listings only (no .AX, .L, indexes or FX).
 *  .A/.B/.C is a US share class (BRK.B), not an exchange. */
export const isUSListing = (t: string) => /^[A-Z][A-Z.-]{0,5}$/.test(t) && !/\.(?![ABC]$)[A-Z]{1,3}$/.test(t)

/**
 * Which names get a fresh OVERVIEW today: held names first when their copy is over ~20 hours
 * old, then everyone else oldest first (never fetched = oldest). At most `cap`.
 */
export function pickOverviewTargets(tickers: string[], held: Set<string>, names: Record<string, ResearchName>, now: Date, cap: number): string[] {
  const age = (t: string) => {
    const f = names[t]?.overview?.fetched
    const at = f ? Date.parse(f) : NaN
    return Number.isFinite(at) ? now.getTime() - at : Infinity
  }
  const us = [...new Set(tickers.map((t) => t.toUpperCase()))].filter(isUSListing)
  const heldDue = us.filter((t) => held.has(t) && age(t) > 20 * 3600_000).sort((a, b) => age(b) - age(a))
  const rest = us.filter((t) => !heldDue.includes(t) && age(t) > 20 * 3600_000).sort((a, b) => age(b) - age(a) || a.localeCompare(b))
  return [...heldDue, ...rest].slice(0, Math.max(0, cap))
}

/** Drop names no longer held or watched, and earnings dates that have passed. */
export function prune(names: Record<string, ResearchName>, keep: Set<string>, today: string): Record<string, ResearchName> {
  const out: Record<string, ResearchName> = {}
  for (const [t, v] of Object.entries(names)) {
    if (!keep.has(t)) continue
    out[t] = { ...v, earnings: v.earnings && v.earnings.reportDate >= today ? v.earnings : v.earnings === undefined ? undefined : null }
    if (out[t].earnings === undefined) delete out[t].earnings
  }
  return out
}

/** Days from `today` to an ISO date (both Perth calendar dates). */
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000)
}
