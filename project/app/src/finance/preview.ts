// Earnings preview (J19): what is expected before a company reports, three things to watch, how the last results went
// and the usual move. Plain functions, no model, no advice words. Every figure carries a source and a date; one we
// don't have says why instead. US: SEC filings + Alpha Vantage (research/stocks.json). ASX: Yahoo yearly accounts +
// jobs/asx-results.json, copied by hand from the companies' own reports.
import saved from '../../../jobs/asx-results.json'
import { addDays } from '../lib/dates'
import { compact, num } from '../lib/market'
import type { Force } from './drivers'
import { periods, quarters, REVENUE, type Facts, type Period } from './fundamentals'
import type { Day } from './maths'
import { daysUntil, type ResearchName } from './stockResearch'
import { resultsMoves, type Report, type Results, type ResultsDay } from './trend'
import type { Accounts } from './value'

export interface Figure {
  label: string
  /** null = we don't have it: `why` says why */
  value: string | null
  why?: string
  /** a comparison in words, from the same source */
  note?: string
  source: string
  /** ISO day the source is from (filed, published or fetched) */
  date: string
  url?: string
}
export interface Watch {
  title: string
  text: string
  source: string
  date: string
}
export interface PastRow {
  period: string
  cells: (string | null)[]
  source: string
  date: string
  url?: string
}
export interface Preview {
  market: 'us' | 'asx'
  due: Figure
  expected: Figure[]
  compare: { title: string; figures: Figure[]; why: string | null }
  watch: Watch[]
  past: { columns: string[]; rows: PastRow[]; why: string | null }
  move: { figures: Figure[]; days: ResultsDay[]; why: string | null }
}

export interface Halves {
  end: string
  published: string
  url: string
  currency: string
  salesName: string
  /** millions: [that half, the same half a year before] */
  sales: number[]
  profit: number[]
  /** cents a share */
  eps: number[]
  note?: string
}
export interface SavedCompany {
  next?: { date: string; published: string; url: string }
  results: { date: string; url: string }[]
  halves: Halves[]
}
export const ASX_SAVED = saved as unknown as { checked: string; companies: Record<string, SavedCompany> }

/** ASX: a half-year report, and the preliminary full-year one, are due two months after the period ends. */
const ASX_RULE = {
  source: 'ASX Listing Rules 4.2A and 4.3B (ASX’s course on periodic reporting): due two months after the period ends',
  date: '2026-12-27',
  url: 'https://www.asx.com.au/content/dam/asx/listings-compliance/asx-listing-rules-compliance-course/module-2-periodic-reporting.pdf',
}

// ---------- words ----------
const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const sign = (code: string | null) => (code === 'AUD' ? 'A$' : code === 'USD' || !code ? 'US$' : `${code} `)
const money = (code: string | null, v: number) => `${sign(code)}${compact(v)}`
const perShare = (code: string | null, v: number) => `${v < 0 ? '−' : ''}${sign(code)}${num(Math.abs(v))}`
const cents = (code: string, v: number) => `${num(v, 1)} ${code === 'AUD' ? 'Australian' : code === 'USD' ? 'US' : code} cents`
const signed = (fraction: number) => `${fraction > 0 ? '+' : fraction < 0 ? '−' : ''}${Math.abs(fraction * 100).toFixed(1)}%`
const plusMinus = (fraction: number) => `±${(fraction * 100).toFixed(1)}%`
/** "up 11%" against an earlier figure; a percentage against a loss would mislead, so it is put in words. */
export function change(now: number, before: number): string | null {
  if (before > 0) {
    if (now < 0) return 'turned into a loss'
    const g = now / before - 1
    return Math.abs(g) < 0.0005 ? 'flat' : `${g > 0 ? 'up' : 'down'} ${Math.abs(g * 100).toFixed(1)}%`
  }
  return before < 0 ? (now >= 0 ? 'was a loss before' : now > before ? 'a smaller loss than before' : 'a bigger loss than before') : null
}
const growthCell = (now?: number, before?: number) => (now === undefined || before === undefined ? null : change(now, before))
const gap = (label: string, why: string): Figure => ({ label, value: null, why, source: '', date: '' })
const near = <T extends { end: string }>(rows: T[], end: string, days = 20) => rows.find((r) => Math.abs(daysUntil(r.end, end)) <= days)
const yearBefore = (end: string) => `${Number(end.slice(0, 4)) - 1}${end.slice(4)}`
/** The last day of a month; `month` is 1-12 and may run over either end of the year. */
export const monthEnd = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)

// ---------- the usual move ----------
function moveBlock(days: Day[], reports: Report[], pricesTo: string | null, source: string, noReports: string): Preview['move'] {
  if (!days.length || !pricesTo) return { figures: [], days: [], why: 'no daily price history' }
  // a usual day over the last year, so the block still says something without past results dates
  const year = days.slice(-253)
  const daily = year.slice(1).map((d, i) => Math.abs(d.price / year[i].price - 1)).sort((a, b) => a - b)
  const usualDay: Figure | null = daily.length >= 20
    ? { label: 'Middle size of a day’s move, last 12 months', value: plusMinus((daily[Math.floor((daily.length - 1) / 2)] + daily[Math.ceil((daily.length - 1) / 2)]) / 2), source: 'Yahoo Finance daily closes', date: pricesTo }
    : null
  const only = (why: string) => ({ figures: usualDay ? [usualDay] : [], days: [], why })
  if (!reports.length) return only(noReports)
  const r: Results | { why: string } = resultsMoves(days, reports)
  if ('why' in r) return only(r.why)
  return {
    why: null,
    days: r.days,
    figures: [
      { label: `Usual move on results day (middle size of the last ${r.days.length}, up or down)`, value: plusMinus(r.typical), source, date: pricesTo },
      { label: 'Usual move on any day over the same stretch', value: plusMinus(r.usual), source: 'Yahoo Finance daily closes', date: pricesTo },
    ],
  }
}

/** The price since the close after the last results: how much is already in the price is for him to judge. */
function sinceResults(days: Day[], move: Preview['move'], pricesTo: string | null): Watch | null {
  const last = move.days[0]
  const now = days.at(-1)
  if (!last || !now || !pricesTo || now.date <= last.to.date) return null
  return { title: 'The run-up', text: `The share price has moved ${signed(now.price / last.to.price - 1)} since the close after the last results (${day(last.to.date)}).`, source: 'Yahoo Finance daily closes', date: pricesTo }
}
const outsideWatch = (f: Force | undefined): Watch | null => (f ? { title: f.label, text: f.text, source: f.source, date: f.asOf.slice(0, 10) } : null)
const three = (all: (Watch | null)[]) => all.filter((w) => w !== null).slice(0, 3)

// ---------- US ----------
export interface UsInput {
  today: string
  research: ResearchName | undefined
  /** why the research file has nothing for this name */
  researchWhy: string
  facts: Facts | null
  factsWhy: string
  reports: Report[]
  reportsWhy: string
  days: Day[]
  pricesTo: string | null
  outside: Force[]
}

const TIMES = { 'before-open': 'before the US market opens', 'after-close': 'after the US market closes' }

export function usPreview(o: UsInput): Preview {
  const e = o.research?.earnings
  const coming = e && e.reportDate >= o.today ? e : null
  const d = coming ? daysUntil(coming.reportDate, o.today) : 0
  const due: Figure = coming
    ? { label: 'Next results', value: `${day(coming.reportDate)}${coming.time ? `, ${TIMES[coming.time]}` : ''} (${d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`}, expected)`, source: coming.source, date: coming.fetched.slice(0, 10) }
    : gap('Next results', e === null ? 'Alpha Vantage lists none in the next 3 months' : o.researchWhy)

  const q = (concepts: string[], unit: string) => (o.facts ? quarters(periods(o.facts, concepts, unit)) : [])
  const sales = q(REVENUE, 'USD')
  const profit = q(['NetIncomeLoss'], 'USD')
  const eps = q(['EarningsPerShareDiluted'], 'USD/shares')
  const latest = [sales, profit, eps].map((s) => s.at(-1)?.end ?? '').sort().at(-1) || null
  // the quarter being reported: the calendar's, else the one after the latest filed
  const target = coming?.fiscalDateEnding ?? (latest ? addDays(latest, 91) : null)
  const same = target ? addDays(target, -365) : null
  type Q = Period & { derived?: boolean }
  const sec = (p: Q) => ({ source: `SEC ${p.form}${p.derived ? ' (worked out as the full year less three quarters)' : ''}, filed`, date: p.filed })
  const lastYear = (s: Q[]) => (same ? near(s, same) : undefined)
  const fig = (label: string, s: Q[], write: (v: number) => string): Figure => {
    const p = lastYear(s)
    return p ? { label, value: write(p.val), ...sec(p) } : gap(label, o.facts ? 'not reported for that quarter in its SEC filings' : o.factsWhy)
  }
  const margin = (end: string): { v: number; p: Q } | null => {
    const [s, n] = [near(sales, end), near(profit, end)]
    return s && n && s.val > 0 ? { v: n.val / s.val, p: n } : null
  }
  const thenMargin = same ? margin(same) : null

  const expected: Figure[] = [
    coming && coming.estimate !== null
      ? { label: 'Profit per share analysts expect (EPS, the average guess)', value: perShare(coming.currency, coming.estimate), source: coming.source, date: coming.fetched.slice(0, 10) }
      : gap('Profit per share analysts expect (EPS)', coming ? 'no estimate published: compare with the same quarter last year' : 'no coming report date to have an estimate for'),
    gap('Sales analysts expect', 'no free source gives a sales estimate: compare with the same quarter last year'),
  ]

  const compare: Preview['compare'] = {
    title: same ? `Same quarter last year (to about ${day(same)})` : 'Same quarter last year',
    figures: [
      fig('Sales', sales, (v) => money('USD', v)),
      fig('Net profit', profit, (v) => money('USD', v)),
      fig('Profit per share (as reported)', eps, (v) => perShare('USD', v)),
      thenMargin ? { label: 'Profit kept from each dollar of sales', value: `${num(thenMargin.v * 100, 1)}¢`, ...sec(thenMargin.p) } : gap('Profit kept from each dollar of sales', o.facts ? 'sales or profit not reported for that quarter' : o.factsWhy),
    ],
    why: null,
  }

  // past quarters, newest first, against a year before and (when fetched) against what was expected
  const history = o.research?.past
  const ends = [...new Set([...sales, ...eps].map((p) => p.end))].sort().reverse().slice(0, 4)
  const rows = ends.map((end): PastRow => {
    const [s, p] = [near(sales, end, 3), near(eps, end, 3)]
    const [s0, p0] = [near(sales, yearBefore(end)), near(eps, yearBefore(end))]
    const vs = history ? near(history.quarters, end) : undefined
    const src = (p ?? s)!
    return {
      period: `Quarter to ${day(end)}`,
      cells: [
        s ? money('USD', s.val) : null,
        growthCell(s?.val, s0?.val),
        p ? perShare('USD', p.val) : null,
        growthCell(p?.val, p0?.val),
        vs && vs.estimate !== null ? `${perShare(e?.currency ?? null, vs.eps)} vs ${perShare(e?.currency ?? null, vs.estimate)} expected` : null,
      ],
      source: `${vs && vs.estimate !== null ? `Expected: ${history!.source}, fetched ${day(history!.fetched)}. Results: ` : ''}SEC ${src.form}, filed`,
      date: src.filed,
    }
  })

  const move = moveBlock(o.days, o.reports, o.pricesTo, 'SEC 8-K report times + Yahoo Finance daily closes', o.reportsWhy)

  const lastEps = eps.at(-1)
  const thenEps = lastYear(eps)
  const lastSales = sales.at(-1)
  const salesBefore = lastSales ? near(sales, yearBefore(lastSales.end)) : undefined
  const thenSales = lastYear(sales)
  const nowMargin = lastSales ? margin(lastSales.end) : null
  const beforeMargin = lastSales ? margin(yearBefore(lastSales.end)) : null
  const est = coming?.estimate ?? null

  const watch = three([
    est !== null
      ? { title: 'Profit per share against the guess', text: `Analysts expect ${perShare(coming!.currency, est)}.${thenEps ? ` The same quarter last year was ${perShare('USD', thenEps.val)} as reported (analysts often leave out one-off items, so the two may not be like for like).` : ''}`, source: coming!.source, date: coming!.fetched.slice(0, 10) }
      : thenEps ? { title: 'Profit per share', text: `No estimate, so the bar is the same quarter last year: ${perShare('USD', thenEps.val)}.${lastEps ? ` Last quarter was ${perShare('USD', lastEps.val)}.` : ''}`, ...sec(thenEps) } : null,
    lastSales && salesBefore
      ? { title: 'Sales growth', text: `Sales last quarter were ${change(lastSales.val, salesBefore.val)} on a year earlier.${thenSales ? ` This time the figure to beat is ${money('USD', thenSales.val)}.` : ''}`, ...sec(lastSales) }
      : null,
    outsideWatch(o.outside[0]),
    nowMargin && beforeMargin
      ? { title: 'Profit margin', text: `It kept ${num(nowMargin.v * 100, 1)}¢ of each dollar of sales last quarter, against ${num(beforeMargin.v * 100, 1)}¢ a year before.`, ...sec(nowMargin.p) }
      : null,
    sinceResults(o.days, move, o.pricesTo),
  ])

  return {
    market: 'us',
    due,
    expected,
    compare,
    watch,
    past: { columns: ['Sales', 'vs a year before', 'Profit per share', 'vs a year before', 'Against expectations'], rows, why: rows.length ? null : o.facts ? 'no quarterly figures in its SEC filings (companies based outside the US often file another form)' : o.factsWhy },
    move,
  }
}

// ---------- ASX ----------
export interface AsxInput {
  today: string
  company: SavedCompany | undefined
  accounts: Accounts | null
  accountsWhy: string
  days: Day[]
  pricesTo: string | null
  outside: Force[]
}

/**
 * The next period to be reported: every six months from the year end, the first whose two-month deadline has not passed
 * and which is not already in what we hold.
 */
export function nextPeriod(today: string, yearEnd: string, reported: string | null): { end: string; half: boolean; due: string } {
  const month = Number(yearEnd.slice(5, 7))
  const halfMonth = month > 6 ? month - 6 : month + 6
  const year = Number(today.slice(0, 4))
  const all = [year - 1, year, year + 1]
    .flatMap((y) => [{ end: monthEnd(y, month), half: false, due: monthEnd(y, month + 2) }, { end: monthEnd(y, halfMonth), half: true, due: monthEnd(y, halfMonth + 2) }])
    .sort((a, b) => a.end.localeCompare(b.end))
  return all.find((p) => p.due >= today && (!reported || p.end > reported))!
}

export function asxPreview(o: AsxInput): Preview {
  const c = o.company
  const a = o.accounts
  const years = a?.years ?? []
  const halves = [...(c?.halves ?? [])].sort((x, y) => y.end.localeCompare(x.end))
  const lastYear = years.at(-1)
  const yearSource = (end: string) => ({ source: `Yahoo Finance yearly accounts, year to ${day(end)}, fetched`, date: a!.asOf.slice(0, 10) })
  const accountsGap = a ? 'Yahoo’s yearly accounts don’t have it' : o.accountsWhy
  // without Yahoo's accounts the year end is unknown, so the half and the full year can't be told apart
  const next = lastYear ? nextPeriod(o.today, lastYear.year, lastYear.year) : null
  const label = next ? (next.half ? `Half year to ${day(next.end)}` : `Full year to ${day(next.end)}`) : ''
  const own = next && c?.next && c.next.date >= o.today && c.next.date <= next.due ? c.next : null
  const due: Figure = own
    ? { label: 'Next results', value: `${label}: ${day(own.date)} (${daysUntil(own.date, o.today)} days), the company’s own date`, source: 'Company’s results report, financial calendar, published', date: own.published, url: own.url }
    : next
      ? { label: 'Next results', value: `${label}: due by ${day(next.due)}. No exact day from a free source.`, source: ASX_RULE.source, date: ASX_RULE.date, url: ASX_RULE.url }
      : gap('Next results', `its year end is needed to say which report is next: ${o.accountsWhy}`)

  const expected: Figure[] = [gap('What analysts expect', `no free estimate for ASX companies: compare with the same ${next && !next.half ? 'full year' : 'half'} last year`)]

  const halfFigures = (h: Halves): Figure[] => {
    const from = { source: 'Company’s own half-year report, published', date: h.published, url: h.url }
    const one = (label: string, [now, before]: number[], write: (v: number) => string): Figure => {
      const g = change(now, before)
      return { label, value: write(now), note: g ? `${g} on the half a year before (${write(before)})` : undefined, ...from }
    }
    return [
      one(h.salesName, h.sales, (v) => money(h.currency, v * 1e6)),
      one('Net profit', h.profit, (v) => money(h.currency, v * 1e6)),
      one('Profit per share', h.eps, (v) => cents(h.currency, v)),
    ]
  }
  const yearFigures = (end: string): Figure[] => {
    const i = years.findIndex((y) => Math.abs(daysUntil(y.year, end)) <= 20)
    const [y, b] = [years[i], years[i - 1]]
    const one = (name: string, now?: number, before?: number): Figure => {
      if (!y || now === undefined) return gap(name, accountsGap)
      const g = before === undefined ? null : change(now, before)
      return { label: name, value: money(a!.currency, now), note: g ? `${g} on the year before` : undefined, ...yearSource(y.year) }
    }
    return [one('Sales', y?.sales, b?.sales), one('Net profit', y?.netIncome, b?.netIncome)]
  }

  let compare: Preview['compare'] = { title: 'Same period last year', figures: [], why: o.accountsWhy }
  if (next) {
    const end = yearBefore(next.end)
    if (next.half) {
      const h = near(halves, end)
      compare = {
        title: `Same half last year (to ${day(monthEnd(Number(end.slice(0, 4)), Number(end.slice(5, 7))))})`,
        figures: h ? halfFigures(h) : [],
        why: h ? null : 'free data carries only full years for ASX companies, and this half has not been copied from its report yet',
      }
    } else compare = { title: `The full year before (to ${day(end)})`, figures: yearFigures(end), why: null }
  }

  const rows: PastRow[] = [
    ...halves.map((h): PastRow => ({
      period: `Half to ${day(h.end)}`,
      cells: [money(h.currency, h.sales[0] * 1e6), change(h.sales[0], h.sales[1]), money(h.currency, h.profit[0] * 1e6), change(h.profit[0], h.profit[1])],
      source: `Company’s own half-year report, published${h.note ? `. ${h.note}` : ''}`,
      date: h.published,
      url: h.url,
    })),
    ...years.slice(-3).reverse().map((y): PastRow => {
      const b = years[years.indexOf(y) - 1]
      return {
        period: `Year to ${day(y.year)}`,
        cells: [y.sales === undefined ? null : money(a!.currency, y.sales), growthCell(y.sales, b?.sales), y.netIncome === undefined ? null : money(a!.currency, y.netIncome), growthCell(y.netIncome, b?.netIncome)],
        source: 'Yahoo Finance yearly accounts, fetched',
        date: a!.asOf.slice(0, 10),
      }
    }),
  ]

  // released before the market opens: the move is from the close before to that day's close
  const move = moveBlock(o.days, (c?.results ?? []).map((r) => ({ date: r.date, time: '09:00' })), o.pricesTo,
    `Results days from the companies’ own releases (saved ${day(ASX_SAVED.checked)}) + Yahoo Finance daily closes`,
    'no free list of past ASX results dates, and none saved for this company yet')

  // a saved half older than the latest full year's own first half is old news: the yearly accounts say more
  const h = halves.find((x) => !lastYear || x.end > yearBefore(lastYear.year))
  const hFrom = h ? { source: 'Company’s own half-year report, published', date: h.published } : null
  const prevYear = years.at(-2)
  const yearWatch = (title: string, noun: string, now?: number, before?: number): Watch | null =>
    lastYear && now !== undefined
      ? { title, text: `${noun} in the year to ${day(lastYear.year)}: ${money(a!.currency, now)}${before === undefined ? '' : `, ${change(now, before)} on the year before`}.`, ...yearSource(lastYear.year) }
      : null
  const margin = (x?: number, s?: number) => (x !== undefined && s !== undefined && s > 0 ? (x / s) * 100 : null)
  const [m0, m1] = h ? [margin(h.profit[0], h.sales[0]), margin(h.profit[1], h.sales[1])] : [margin(lastYear?.netIncome, lastYear?.sales), margin(prevYear?.netIncome, prevYear?.sales)]

  const watch = three([
    h ? { title: 'Profit', text: `Net profit in the half to ${day(h.end)} was ${money(h.currency, h.profit[0] * 1e6)}, ${change(h.profit[0], h.profit[1])} on a year earlier.`, ...hFrom! } : yearWatch('Profit', 'Net profit', lastYear?.netIncome, prevYear?.netIncome),
    h ? { title: h.salesName, text: `${h.salesName} in that half was ${money(h.currency, h.sales[0] * 1e6)}, ${change(h.sales[0], h.sales[1])} on a year earlier.`, ...hFrom! } : yearWatch('Sales', 'Sales', lastYear?.sales, prevYear?.sales),
    outsideWatch(o.outside[0]),
    m0 !== null && m1 !== null
      ? { title: 'Profit margin', text: `It kept ${num(m0, 1)}¢ of each dollar of ${h ? 'that half’s' : 'that year’s'} sales, against ${num(m1, 1)}¢ a year before.`, ...(h ? hFrom! : yearSource(lastYear!.year)) }
      : null,
    sinceResults(o.days, move, o.pricesTo),
  ])

  return { market: 'asx', due, expected, compare, watch, past: { columns: ['Sales or income', 'vs a year before', 'Net profit', 'vs a year before'], rows, why: rows.length ? null : o.accountsWhy }, move }
}
