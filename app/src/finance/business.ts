// Is it a good business? Plain sums for the "business" widgets (no storage, network or React): yearly accounts laid out
// year by year with gaps left as gaps, and a quality score whose every part and figure is shown.
//
// Years come from SEC EDGAR (US companies, as far back as its machine-readable filings go) or from Yahoo's free
// accounts (everyone else, four years). The score is Piotroski's F-score (Piotroski 2000): nine yes/no checks on the
// latest year against the one before. A part that can't be checked scores nothing and is counted apart, so the total
// is never scaled up to look like nine. Money is in single units of the reporting currency.
import { annual, instants, periods, REVENUE, type Company, type Period } from './fundamentals'
import type { Accounts } from './value'

export const FIELDS = ['sales', 'grossProfit', 'operatingProfit', 'netIncome', 'operatingCashFlow', 'capex', 'freeCashFlow', 'cash', 'currentAssets', 'totalAssets', 'currentLiabilities', 'longTermDebt', 'equity', 'shares'] as const
export type Field = (typeof FIELDS)[number]
export const FIELD_NAME: Record<Field, string> = {
  sales: 'Sales', grossProfit: 'Gross profit', operatingProfit: 'Operating profit', netIncome: 'Net profit', operatingCashFlow: 'Cash from operations',
  capex: 'Spent on equipment', freeCashFlow: 'Free cash flow', cash: 'Cash', currentAssets: 'Current assets', totalAssets: 'Total assets',
  currentLiabilities: 'Current liabilities', longTermDebt: 'Long-term debt', equity: 'Shareholders’ equity', shares: 'Shares',
}
/** One financial year. `end` is null for a year the source has nothing at all for. */
export type Year = { year: number; end: string | null } & { [K in Field]?: number }
export interface Business {
  currency: string | null
  /** oldest first, one for every year between the first and the last: a missing one is there, empty */
  years: Year[]
  source: string
  asOf: string
  /** years whose sales had to be added up from gross profit and cost of sales */
  salesAdded?: number[]
}

const DAY = 86400_000
/** The financial year an end date belongs to. Ten days are taken off so a year ending 2 January counts as the old one. */
export const yearOf = (end: string) => new Date(Date.parse(end) - 10 * DAY).getUTCFullYear()

function everyYear(found: Year[]): Year[] {
  if (!found.length) return []
  const by = new Map(found.map((y) => [y.year, y]))
  const first = Math.min(...by.keys())
  return Array.from({ length: Math.max(...by.keys()) - first + 1 }, (_, i) => by.get(first + i) ?? { year: first + i, end: null })
}

/** Only the figures that are really there, so a gap stays a gap. */
const only = (o: Partial<Record<Field, number | null | undefined>>) => Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))) as Partial<Record<Field, number>>
const less = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined ? undefined : a - b)

/** A company whose newest yearly accounts at the SEC are older than this has stopped filing them in a form we can read. */
const TOO_OLD = 550 * DAY

/** null = SEC has no usable yearly accounts for it (not a US-style filer, or it stopped): use the other source. */
export function fromSec(c: Company, today = Date.now()): Business | null {
  const of = (concepts: string[], unit = 'USD') => periods(c.facts, concepts, unit)
  const flows = {
    sales: of(REVENUE),
    grossProfit: of(['GrossProfit']),
    cost: of(['CostOfRevenue', 'CostOfGoodsAndServicesSold', 'CostOfGoodsSold']),
    operatingProfit: of(['OperatingIncomeLoss']),
    netIncome: of(['NetIncomeLoss']),
    operatingCashFlow: of(['NetCashProvidedByUsedInOperatingActivities']),
    capex: of(['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets']),
    shares: of(['WeightedAverageNumberOfDilutedSharesOutstanding'], 'shares'),
  }
  const held = {
    cash: of(['CashAndCashEquivalentsAtCarryingValue']),
    currentAssets: of(['AssetsCurrent']),
    totalAssets: of(['Assets']),
    currentLiabilities: of(['LiabilitiesCurrent']),
    longTermDebt: of(['LongTermDebtNoncurrent', 'LongTermDebt', 'LongTermDebtAndCapitalLeaseObligations']),
    equity: of(['StockholdersEquity']),
  }
  // the years are the ones annual reports give a sales or profit figure for (not a "last 12 months" from a quarterly one)
  const ends = new Map<number, string>()
  for (const p of [...annual(flows.sales), ...annual(flows.netIncome)]) {
    if (!/^(10-K|20-F|40-F)/.test(p.form)) continue
    const y = yearOf(p.end)
    if (!ends.has(y) || p.end > ends.get(y)!) ends.set(y, p.end)
  }
  const flowsByYear = Object.fromEntries(Object.entries(flows).map(([k, ps]) => [k, annual(ps)])) as Record<keyof typeof flows, Period[]>
  const heldByYear = Object.fromEntries(Object.entries(held).map(([k, ps]) => [k, instants(ps)])) as Record<keyof typeof held, Period[]>
  const at = (ps: Period[], end: string) => ps.find((p) => Math.abs(Date.parse(p.end) - Date.parse(end)) <= 7 * DAY)?.val
  const salesAdded: number[] = []
  const found = [...ends].map(([year, end]): Year => {
    const f = (k: keyof typeof flows) => at(flowsByYear[k], end)
    const h = (k: keyof typeof held) => at(heldByYear[k], end)
    // older reports sometimes name sales in ways that can't all be trusted; gross profit plus cost of sales is the same figure
    const [gross, cost] = [f('grossProfit'), f('cost')]
    const sum = f('sales') === undefined && gross !== undefined && cost !== undefined ? gross + cost : undefined
    if (sum !== undefined) salesAdded.push(year)
    const sales = f('sales') ?? sum
    return {
      year,
      end,
      ...only({
        sales, grossProfit: gross ?? less(sales, cost), operatingProfit: f('operatingProfit'), netIncome: f('netIncome'),
        operatingCashFlow: f('operatingCashFlow'), capex: f('capex'), freeCashFlow: less(f('operatingCashFlow'), f('capex')), shares: f('shares'),
        cash: h('cash'), currentAssets: h('currentAssets'), totalAssets: h('totalAssets'), currentLiabilities: h('currentLiabilities'), longTermDebt: h('longTermDebt'), equity: h('equity'),
      }),
    }
  })
  const years = everyYear(found)
  const last = years.at(-1)?.end
  if (!last || today - Date.parse(last) > TOO_OLD) return null
  return { currency: 'USD', years, source: 'SEC EDGAR', asOf: c.asOf, salesAdded: salesAdded.sort() }
}

/** Yahoo's yearly accounts (/api/accounts). Equipment spending comes as a negative figure there. */
export function fromYahoo(a: Accounts): Business {
  const found = a.years.map((y): Year => ({
    year: yearOf(y.year),
    end: y.year,
    ...only({
      sales: y.sales, grossProfit: less(y.sales, y.cogs), operatingProfit: y.ebit, netIncome: y.netIncome,
      // worked out from free cash flow when Yahoo leaves it out, as the assistant's calculator does
      operatingCashFlow: y.operatingCashFlow ?? less(y.freeCashFlow, y.capex), capex: y.capex === undefined ? undefined : -y.capex, freeCashFlow: y.freeCashFlow,
      cash: y.cash, currentAssets: y.currentAssets, totalAssets: y.totalAssets, currentLiabilities: y.currentLiabilities, longTermDebt: y.longTermDebt, equity: y.equity, shares: y.shares,
    }),
  }))
  return { currency: a.currency, years: everyYear(found), source: 'Yahoo Finance yearly accounts', asOf: a.asOf }
}

/** The years that have something in them. */
export const yearsWithData = (b: Business) => b.years.filter((y) => y.end !== null)

// ---------- the score ----------

/** One raw figure that went into a part, so it can be added up by hand. */
export interface Used {
  field: Field
  /** null = there is no such year in the accounts */
  year: number | null
  value: number | undefined
}
export interface Part {
  id: 'profit' | 'cash' | 'returns' | 'backed' | 'debt' | 'liquidity' | 'shares' | 'margin' | 'turnover'
  name: string
  /** what earns the point */
  rule: string
  /** null = it couldn't be checked */
  pass: boolean | null
  /** the figure this year, and the one it is held against; null = no data */
  now: number | null
  before: number | null
  unit: 'money' | 'percent' | 'times' | 'shares'
  used: Used[]
}
export interface Score {
  year: number
  parts: Part[]
  points: number
  /** how many of the nine could be checked */
  checked: number
  /** why this score doesn't suit the company, or null */
  refused: string | null
}

const over = (a: number | undefined, b: number | undefined) => (a === undefined || b === undefined || b <= 0 ? null : a / b)
const both = (now: number | null, before: number | null, test: (n: number, b: number) => boolean) => (now === null || before === null ? null : test(now, before))

export function qualityScore(b: Business): Score {
  const i = b.years.length - 1
  const at = (back: number): Year | undefined => b.years[i - back]
  const use = (field: Field, back: number): Used => ({ field, year: at(back)?.year ?? null, value: at(back)?.[field] })
  const v = (field: Field, back: number) => at(back)?.[field]
  const mean = (x: number | undefined, y: number | undefined) => (x === undefined || y === undefined ? undefined : (x + y) / 2)

  // as in the paper: returns and turnover are on the assets each year started with, debt on the average of start and end
  const returns = (back: number) => over(v('netIncome', back), v('totalAssets', back + 1))
  const debt = (back: number) => over(v('longTermDebt', back), mean(v('totalAssets', back), v('totalAssets', back + 1)))
  const liquid = (back: number) => over(v('currentAssets', back), v('currentLiabilities', back))
  const margin = (back: number) => over(v('grossProfit', back), v('sales', back))
  const turnover = (back: number) => over(v('sales', back), v('totalAssets', back + 1))
  const num = (x: number | undefined) => x ?? null

  const rose = (n: number, was: number) => n > was
  const parts: Part[] = [
    { id: 'profit', name: 'Made a profit', rule: 'Net profit is above zero', unit: 'money', now: num(v('netIncome', 0)), before: null, pass: v('netIncome', 0) === undefined ? null : v('netIncome', 0)! > 0, used: [use('netIncome', 0)] },
    { id: 'cash', name: 'Made cash', rule: 'Cash from operations is above zero', unit: 'money', now: num(v('operatingCashFlow', 0)), before: null, pass: v('operatingCashFlow', 0) === undefined ? null : v('operatingCashFlow', 0)! > 0, used: [use('operatingCashFlow', 0)] },
    { id: 'returns', name: 'Better return on assets', rule: 'Profit ÷ assets at the start of the year rose', unit: 'percent', now: returns(0), before: returns(1), pass: both(returns(0), returns(1), rose), used: [use('netIncome', 0), use('totalAssets', 1), use('netIncome', 1), use('totalAssets', 2)] },
    { id: 'backed', name: 'Profit backed by cash', rule: 'Cash from operations is more than net profit', unit: 'money', now: num(v('operatingCashFlow', 0)), before: num(v('netIncome', 0)), pass: both(num(v('operatingCashFlow', 0)), num(v('netIncome', 0)), rose), used: [use('operatingCashFlow', 0), use('netIncome', 0)] },
    { id: 'debt', name: 'Less long-term debt', rule: 'Long-term debt ÷ average assets fell (or there is none either year)', unit: 'percent', now: debt(0), before: debt(1), pass: both(debt(0), debt(1), (n, was) => n < was || (n === 0 && was === 0)), used: [use('longTermDebt', 0), use('totalAssets', 0), use('totalAssets', 1), use('longTermDebt', 1), use('totalAssets', 2)] },
    { id: 'liquidity', name: 'Easier to pay its bills', rule: 'Current assets ÷ current liabilities rose', unit: 'times', now: liquid(0), before: liquid(1), pass: both(liquid(0), liquid(1), rose), used: [use('currentAssets', 0), use('currentLiabilities', 0), use('currentAssets', 1), use('currentLiabilities', 1)] },
    { id: 'shares', name: 'No extra shares', rule: 'The share count did not rise', unit: 'shares', now: num(v('shares', 0)), before: num(v('shares', 1)), pass: both(num(v('shares', 0)), num(v('shares', 1)), (n, was) => n <= was), used: [use('shares', 0), use('shares', 1)] },
    { id: 'margin', name: 'Better gross margin', rule: 'Gross profit ÷ sales rose', unit: 'percent', now: margin(0), before: margin(1), pass: both(margin(0), margin(1), rose), used: [use('grossProfit', 0), use('sales', 0), use('grossProfit', 1), use('sales', 1)] },
    { id: 'turnover', name: 'More sales from its assets', rule: 'Sales ÷ assets at the start of the year rose', unit: 'times', now: turnover(0), before: turnover(1), pass: both(turnover(0), turnover(1), rose), used: [use('sales', 0), use('totalAssets', 1), use('sales', 1), use('totalAssets', 2)] },
  ]
  // the assistant's rule: no current assets and bills split out means a bank, insurer or trust
  const refused = v('currentAssets', 0) === undefined || v('currentLiabilities', 0) === undefined
    ? 'Its accounts don’t split out short-term assets and bills, as with a bank, insurer or property trust. This score doesn’t suit it.'
    : null
  return { year: at(0)?.year ?? 0, parts, points: parts.filter((p) => p.pass).length, checked: parts.filter((p) => p.pass !== null).length, refused }
}

export function scoreWords(s: Score): string {
  if (!s.checked) return 'nothing could be checked'
  return s.checked === s.parts.length ? `${s.points} of ${s.checked}` : `${s.points} of ${s.checked} that could be checked`
}

// ---------- writing figures ----------

/** In millions: "9,833", "4.2", "−120". */
export function millions(x: number): string {
  const m = x / 1e6
  return m.toLocaleString('en-AU', { maximumFractionDigits: Math.abs(m) >= 100 ? 0 : Math.abs(m) >= 1 ? 1 : 3 }).replace('-', '−')
}
export function writePart(x: number, unit: Part['unit']): string {
  if (unit === 'money') return millions(x)
  if (unit === 'shares') return `${(x / 1e6).toLocaleString('en-AU', { maximumFractionDigits: 3 })}m`
  if (unit === 'times') return `${x.toFixed(3).replace('-', '−')}×`
  return `${(x * 100).toFixed(2).replace('-', '−')}%`
}

/** A part's figures, short enough to stack in a narrow column: ["9.04%", "was 8.81%"] */
export function partLines(p: Part): string[] {
  const write = (x: number | null) => (x === null ? 'no data' : writePart(x, p.unit))
  if (p.id === 'backed') return [`cash ${write(p.now)}`, `profit ${write(p.before)}`]
  if (p.id === 'profit' || p.id === 'cash' || (p.now === null && p.before === null)) return [write(p.now)]
  // a rise in shares too small to show in millions is still a fail, so say how many
  const up = p.id === 'shares' && p.pass === false ? [`up ${Math.round(p.now! - p.before!).toLocaleString('en-AU')}`] : []
  return [write(p.now), `was ${write(p.before)}`, ...up]
}
/** "9.04% (was 8.81%)" */
export function partFigures(p: Part): string {
  const [first, ...rest] = partLines(p)
  return !rest.length ? first : p.id === 'backed' ? `${first}, ${rest[0]}` : `${first} (${rest.join(', ')})`
}

/** [2007, 2008, 2009, 2015] → "2007 to 2009, 2015" */
export function yearRanges(years: number[]): string {
  const runs: number[][] = []
  for (const y of years) {
    const run = runs.at(-1)
    if (run && y === run[1] + 1) run[1] = y
    else runs.push([y, y])
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`)).join(', ')
}

/** For side by side: figures that aren't part of the score. */
export function extras(b: Business): { netMargin: number | null; growth: { rate: number; years: number } | null } {
  const last = b.years.at(-1)
  // sales growth a year over up to five years, from the oldest of them that has a figure
  const first = b.years.slice(-6).find((y) => y.sales !== undefined)
  const span = first && last ? last.year - first.year : 0
  return {
    netMargin: over(last?.netIncome, last?.sales),
    growth: span > 0 && first!.sales! > 0 && (last!.sales ?? 0) > 0 ? { rate: (last!.sales! / first!.sales!) ** (1 / span) - 1, years: span } : null,
  }
}
