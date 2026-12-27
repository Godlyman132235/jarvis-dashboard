// What a share might be worth, as plain functions (no storage, network or React): the "value" widgets.
//   cash-flow value   what its future cash is worth today, low / middle / high, with a grid of what-ifs
//   price assumes     the yearly growth today's price needs
//   margin of safety  how far the price sits under those values
//   multiples         price against profit, EBITDA, net assets and sales: now, its own past year ends, and rivals
//
// Settings, sums and refusals are the assistant's (Roamies, sahaj-finance-accounts.mjs `value`, sahaj-finance-calc.mjs `dcf`
// and `reverse_dcf`, stock-valuation skill), so the same share and settings give the same value. value.test.ts holds
// both to that with saved BHP and AAPL accounts. Fractions inside (0.05 = 5%); settings are in %.
import { displayTicker } from '../lib/market'
import { inputsFor, USUAL, type SettingsOf, type ValueInput } from './widgets/core'

/** One year as /api/accounts sends it (api/_lib/proxy.js). Money in single units of the reporting currency. */
export interface AccountYear {
  year: string // the day it ends
  sales?: number
  cogs?: number
  ebit?: number
  netIncome?: number
  currentAssets?: number
  equity?: number
  totalDebt?: number
  cash?: number
  depreciation?: number
  freeCashFlow?: number
  shares?: number
  totalAssets?: number
  currentLiabilities?: number
  longTermDebt?: number
  /** negative: money going out */
  capex?: number
  operatingCashFlow?: number
  /** profit and EBITDA without one-offs, as Yahoo works them out */
  steadyProfit?: number
  steadyEbitda?: number
  /** Yahoo's own price ÷ net assets and price ÷ sales for that year end */
  yahooPb?: number
  yahooPs?: number
  /** the share price that day, and what one unit of the reporting currency was worth in the price's */
  close: number | null
  fx: number | null
}
export interface Accounts {
  symbol: string
  currency: string | null
  years: AccountYear[]
  /** share splits after the last accounts */
  splits: { date: string; ratio: number }[]
  source: string
  asOf: string
}
export interface Live {
  price: number
  currency: string | null
}
type Settings = SettingsOf['value']

// ---------- the sums (the assistant's, line for line) ----------

export interface CashFlow {
  /** in millions, already in the share price's currency */
  fcf: number
  netDebt: number
  shares: number
  /** fractions */
  terminal: number
  discount: number
}

/** Value per share: yearly cash growing at `growth`, then at `terminal` for ever, each worth less the further away it is. */
export function dcfValue({ fcf, growth, terminal, discount, netDebt, shares }: CashFlow & { growth: number[] }): { perShare: number; lateShare: number | null } {
  let cash = fcf
  let factor = 1
  let pvSum = 0
  for (const g of growth) {
    cash *= 1 + g
    factor /= 1 + discount
    pvSum += cash * factor
  }
  const pvTerminal = ((cash * (1 + terminal)) / (discount - terminal)) * factor
  const whole = pvSum + pvTerminal
  return { perShare: (whole - netDebt) / shares, lateShare: whole > 0 ? pvTerminal / whole : null }
}

/** The steady yearly growth (fraction) that gives `price`, or null when none between −50% and 100% does. */
export function reverseDcf({ price, years, ...base }: CashFlow & { price: number; years: number }): number | null {
  if (!(base.fcf > 0)) return null
  const gap = (g: number) => dcfValue({ ...base, growth: Array<number>(years).fill(g) }).perShare - price
  let [low, high] = [-0.5, 1]
  if (gap(low) > 0 || gap(high) < 0) return null
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2
    if (gap(mid) < 0) low = mid
    else high = mid
  }
  return (low + high) / 2
}

/** The middle figure; null for none. */
export function median(xs: number[]): number | null {
  const s = [...xs].sort((a, b) => a - b)
  const k = s.length >> 1
  return s.length ? (s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2) : null
}

// ---------- the inputs ----------

export interface Input {
  key: ValueInput
  /** what the sums use now */
  value: number
  /** the usual or live figure, if there is one; the same as `value` unless he typed his own */
  usual: number | null
  mine: boolean
}
const M = 1e6
const WHOLE_CURRENCY = /^[A-Z]{3}$/
/** Banks, insurers and many trusts don't report these two. */
export const bankish = (y: AccountYear) => y.currentAssets === undefined || y.cogs === undefined
export const ebitdaOf = (y: AccountYear) => (bankish(y) ? undefined : y.steadyEbitda ?? (y.ebit !== undefined && y.depreciation !== undefined ? y.ebit + y.depreciation : undefined))

/** Yearly sales growth from the first to the last of its accounts (fraction); null when it can't be worked out. */
export function pastGrowth(years: AccountYear[]): number | null {
  const [a, b] = [years[0], years.at(-1)!]
  const span = Number(b.year.slice(0, 4)) - Number(a.year.slice(0, 4))
  return span > 0 && (a.sales ?? 0) > 0 && (b.sales ?? 0) > 0 ? (b.sales! / a.sales!) ** (1 / span) - 1 : null
}

/** Why a cash-flow value would mislead for this company, and what to use instead; null = it suits. */
export function refusal(a: Accounts): string | null {
  const name = displayTicker(a.symbol)
  const last = a.years.at(-1)!
  const cash = a.years.slice(-3).map((y) => y.freeCashFlow).filter((x): x is number => Number.isFinite(x))
  if (bankish(last)) return `${name} looks like a bank, insurer or trust, so a cash-flow value doesn’t suit it. Better: price to book beside return on equity, and the dividend yield. The multiples widget shows all three.`
  if (cash.length < 3) return `${name} has fewer than three years of free cash flow, so there is no fair value to work out. Better: its multiples against rivals.`
  if (!((last.shares ?? 0) > 0) || last.totalDebt === undefined || last.cash === undefined) return `${name}’s share count, debt or cash is missing from the accounts, so there is no fair value to work out.`
  if (cash.at(-1)! <= 0) return `${name} spent more cash than it made in its latest year (often a big building project), so a cash-flow value would mislead. Better: its multiples against its own past and rivals, and when that spending should end.`
  if (cash.reduce((s, x) => s + x, 0) / 3 <= 0) return `${name} used up cash on average over three years, so a cash-flow value makes no sense. Better: price to sales against rivals, and how long its cash lasts.`
  return null
}

/** Every figure the widget uses, his own ones first. `fx` = the price's currency for one unit of the reporting one. */
export function inputsOf(s: Settings, a: Accounts, live: Live, fx: number | null): Input[] {
  const last = a.years.at(-1)!
  const million = (x: number | undefined) => (x === undefined ? null : x / M)
  const cash = a.years.slice(-3).map((y) => y.freeCashFlow)
  const past = pastGrowth(a.years)
  const usual: Record<ValueInput, number | null> = {
    discount: USUAL.discount,
    terminal: USUAL.terminal,
    growth: Math.min(10, Math.max(0, past === null ? 3 : past * 100)),
    spread: USUAL.spread,
    years: s.measure === 'assumes' ? USUAL.yearsAssumed : USUAL.years,
    freeCashFlow: cash.length === 3 && cash.every((x) => x !== undefined) ? cash.reduce<number>((t, x) => t + x!, 0) / 3 / M : null,
    profit: million(last.netIncome),
    ebitda: million(ebitdaOf(last)),
    sales: million(last.sales),
    equity: million(last.equity),
    netDebt: last.totalDebt !== undefined && last.cash !== undefined ? (last.totalDebt - last.cash) / M : null,
    shares: million(last.shares),
    price: live.price,
    fx,
  }
  return inputsFor(s.measure)
    // only what the sums use: no rate within one currency, and debt says nothing about a bank's multiples
    .filter((k) => (k !== 'fx' || a.currency !== live.currency) && !(s.measure === 'multiples' && bankish(last) && (k === 'netDebt' || k === 'ebitda')))
    .flatMap((key) => {
      const own = s[key]
      const value = own ?? usual[key]
      return value === null || value === undefined ? [] : [{ key, value, usual: usual[key], mine: own !== undefined }]
    })
}
const read = (inputs: Input[]) => (k: ValueInput) => inputs.find((i) => i.key === k)?.value

/** The cash-flow sum's inputs, turned into the share price's currency. */
function cashFlowOf(inputs: Input[]): CashFlow & { price: number; years: number } {
  const get = read(inputs)
  const fx = get('fx') ?? 1
  return { fcf: get('freeCashFlow')! * fx, netDebt: get('netDebt')! * fx, shares: get('shares')!, terminal: get('terminal')! / 100, discount: get('discount')! / 100, price: get('price')!, years: get('years')! }
}

// ---------- cash-flow value and margin of safety ----------

export interface Case {
  name: 'Low' | 'Middle' | 'High'
  /** % a year */
  growth: number
  perShare: number
  /** the value against the price: 0.25 = 25% above it */
  gap: number
  /** how far the price is under the value, as a part of the value; null when the value is zero or less */
  margin: number | null
  /** the part of the value that comes after the forecast years */
  lateShare: number | null
}
export interface Grid {
  /** % */
  discounts: number[]
  terminals: number[]
  /** [discount][long-run growth]; null = the two are too close for a sum */
  cells: (number | null)[][]
}
const tidy = (x: number) => Math.round(x * M) / M

export function cashFlowValue(inputs: Input[]): { cases: [Case, Case, Case]; grid: Grid } {
  const { price, years, ...base } = cashFlowOf(inputs)
  const get = read(inputs)
  const [middle, spread] = [get('growth')!, get('spread')!]
  const grow = (g: number) => Array<number>(years).fill(g / 100)
  const one = (name: Case['name'], growth: number): Case => {
    const v = dcfValue({ ...base, growth: grow(growth) })
    return { name, growth, perShare: v.perShare, gap: v.perShare / price - 1, margin: v.perShare > 0 ? 1 - price / v.perShare : null, lateShare: v.lateShare }
  }
  const discounts = [-1, 0, 1].map((d) => tidy(base.discount * 100 + d))
  const terminals = [-0.5, 0, 0.5].map((t) => tidy(base.terminal * 100 + t))
  return {
    cases: [one('Low', middle - spread), one('Middle', middle), one('High', middle + spread)],
    grid: { discounts, terminals, cells: discounts.map((d) => terminals.map((t) => (d <= t || d <= 0 ? null : dcfValue({ ...base, growth: grow(middle), discount: d / 100, terminal: t / 100 }).perShare))) },
  }
}

/** What a margin means (stock-valuation skill: under 10% is noise, 25% or more is meaningful). */
export function marginMeans(m: number | null): string {
  if (m === null) return 'At these settings its debts are bigger than the business is worth, so there is no margin.'
  if (Math.abs(m) < 0.1) return 'Too close to call: a gap under 10% is noise.'
  if (m < 0) return 'No margin of safety: the price is above the middle value.'
  return m >= 0.25 ? 'A gap of 25% or more is meaningful, if the inputs below hold.' : 'Some gap, but under the 25% that counts as meaningful.'
}

// ---------- what the price assumes ----------

export interface Assumed {
  years: number
  /** with a discount rate 1 point lower, as set, and 1 point higher; growth is a fraction, null = none fits */
  rows: { discount: number; growth: number | null }[]
}
export function priceAssumes(inputs: Input[]): Assumed {
  const base = cashFlowOf(inputs)
  return {
    years: base.years,
    rows: [-1, 0, 1].map((d) => {
      const discount = tidy(base.discount * 100 + d)
      return { discount, growth: discount / 100 > base.terminal ? reverseDcf({ ...base, discount: d ? discount / 100 : base.discount }) : null }
    }),
  }
}

// ---------- multiples ----------

export const MULTIPLES = {
  pe: { label: 'P/E', means: 'price ÷ yearly profit' },
  ev: { label: 'EV/EBITDA', means: 'price with debt ÷ profit before interest, tax and wear' },
  pb: { label: 'Price / book', means: 'price ÷ net assets' },
  ps: { label: 'Price / sales', means: 'price ÷ yearly sales' },
} as const
export type Multiple = keyof typeof MULTIPLES
export const MULTIPLE_IDS = Object.keys(MULTIPLES) as Multiple[]
/** A figure, or why there is none. */
export type Maybe = { value: number; why?: undefined } | { value: null; why: string }
const no = (why: string): Maybe => ({ value: null, why })

interface Parts {
  price: number
  fx: number
  shares?: number
  profit?: number
  ebitda?: number
  sales?: number
  equity?: number
  netDebt?: number
  bank: boolean
}
function ratios(p: Parts): Record<Multiple, Maybe> {
  if (!((p.shares ?? 0) > 0)) return { pe: no('no share count'), ev: no('no share count'), pb: no('no share count'), ps: no('no share count') }
  const cap = (p.price / p.fx) * p.shares! // in the currency the accounts are in
  const over = (top: number | undefined, x: number | undefined, below: string): Maybe => (top === undefined || x === undefined ? no('not in its accounts') : x > 0 ? { value: top / x } : no(below))
  return {
    pe: over(cap, p.profit, 'it made a loss'),
    ev: p.bank ? no('doesn’t suit a bank, insurer or trust') : p.netDebt !== undefined && cap + p.netDebt <= 0 ? no('it holds more cash than its shares cost') : over(p.netDebt === undefined ? undefined : cap + p.netDebt, p.ebitda, 'EBITDA below zero'),
    pb: over(cap, p.equity, 'it owes more than it owns'),
    ps: over(cap, p.sales, 'no sales'),
  }
}
const partsOf = (y: AccountYear, price: number, fx: number): Parts => ({
  price, fx, shares: y.shares, profit: y.netIncome, ebitda: ebitdaOf(y), sales: y.sales, equity: y.equity,
  netDebt: y.totalDebt !== undefined && y.cash !== undefined ? y.totalDebt - y.cash : undefined, bank: bankish(y),
})

/** Is a cheaper multiple a bargain, or a worse business? The figures to look at beside it (fractions; debt in years of EBITDA). */
export interface Business {
  growth: number | null
  margin: number | null
  roe: number | null
  debt: number | null
  yield: number | null
}
export interface Compared {
  symbol: string
  now: Record<Multiple, Maybe>
  business: Business
  /** the last day of the accounts it uses */
  to: string
}
const part = (a: number | undefined, b: number | undefined) => (a !== undefined && b !== undefined && b > 0 ? a / b : null)

/** One company today, on its last full year of accounts. `inputs` = his own figures for it. */
export function companyNow(a: Accounts, live: Live, fx: number, dividends: number | null, inputs?: Input[]): Compared {
  const y = a.years.at(-1)!
  const p = partsOf(y, live.price, fx)
  if (inputs) {
    const get = read(inputs)
    const units = (k: ValueInput) => { const v = get(k); return v === undefined ? undefined : v * M }
    Object.assign(p, { price: get('price'), fx: get('fx') ?? 1, shares: units('shares'), profit: units('profit'), ebitda: units('ebitda'), sales: units('sales'), equity: units('equity'), netDebt: units('netDebt') })
  }
  return {
    symbol: a.symbol,
    now: ratios(p),
    business: { growth: pastGrowth(a.years), margin: part(p.profit, p.sales), roe: part(p.profit, p.equity), debt: p.bank ? null : part(p.netDebt, p.ebitda), yield: dividends === null ? null : dividends / p.price },
    to: y.year,
  }
}

export interface Past {
  /** how many year ends had a figure */
  n: number
  low: number
  middle: number
  high: number
}
/** The same multiple at each of its own year ends: that day's price and rate, that year's accounts. */
export function ownPast(a: Accounts): Record<Multiple, Past | null> {
  const each = a.years.flatMap((y) => (y.close && y.fx ? [ratios(partsOf(y, y.close, y.fx))] : []))
  return Object.fromEntries(
    MULTIPLE_IDS.map((k) => {
      const xs = each.flatMap((r) => (r[k].value === null ? [] : [r[k].value]))
      return [k, xs.length > 1 ? { n: xs.length, low: Math.min(...xs), middle: median(xs)!, high: Math.max(...xs) } : null]
    }),
  ) as Record<Multiple, Past | null>
}

/** Rivals' middle for each multiple, and how many had one. */
export function rivalsMiddle(rivals: Compared[]): Record<Multiple, { n: number; middle: number } | null> {
  return Object.fromEntries(
    MULTIPLE_IDS.map((k) => {
      const xs = rivals.flatMap((r) => (r.now[k].value === null ? [] : [r.now[k].value]))
      return [k, xs.length ? { n: xs.length, middle: median(xs)! } : null]
    }),
  ) as Record<Multiple, { n: number; middle: number } | null>
}

/**
 * Does the share count belong to this price? One TSM share on the US market is five real ones, ten RMD.AX are one, and
 * Berkshire's accounts count its A shares: price × shares is then many times out. Yahoo's own multiples at the year ends
 * give it away. (Middle of the years, by net assets first: Yahoo's sales are sometimes in another currency.)
 */
export function shareCheck(a: Accounts): string | null {
  const off = (theirs: 'yahooPb' | 'yahooPs', per: 'equity' | 'sales') =>
    median(a.years.flatMap((y) => (y.close && y.fx && y.shares && (y[per] ?? 0) > 0 && (y[theirs] ?? 0) > 0 ? [((y.close / y.fx) * y.shares) / y[per]! / y[theirs]!] : [])))
  const ratio = off('yahooPb', 'equity') ?? off('yahooPs', 'sales')
  const name = displayTicker(a.symbol)
  if (ratio === null) return `nothing shows whether ${a.symbol}’s share count fits its price (common for a US listing of a foreign company). Try its home listing, like BHP.AX for BHP`
  return ratio > 0.6 && ratio < 1.6 ? null : `one ${name} share at this price isn’t one share in its accounts (a foreign listing or a second kind of share), so any value would be far out. Try its main listing, like RMD for RMD.AX`
}

/** Can this price and these accounts be put together at all? */
export function mismatch(a: Accounts, live: Live): string | null {
  const name = displayTicker(a.symbol)
  // pence, cents and so on would need another step: only whole currencies are handled, as in the assistant's calculator
  if (!WHOLE_CURRENCY.test(live.currency ?? '')) return `${name} is priced in ${live.currency ?? 'an unknown currency'}, which this can’t convert`
  return a.currency ? shareCheck(a) : `${name}’s accounts don’t say which currency they are in`
}
