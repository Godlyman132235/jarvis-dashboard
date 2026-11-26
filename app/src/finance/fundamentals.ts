// Company numbers from SEC EDGAR XBRL facts (skill company-research). Plain arithmetic on
// reported figures; every derived number says what it was derived from. A filing's fy/fp tag
// describes the filing, not the period, so periods are classified by their own start/end dates.

export interface FactRow {
  start: string | null
  end: string
  val: number
  fy: number
  fp: string
  form: string
  filed: string
  accn: string
}
export interface Fact {
  unit: string
  rows: FactRow[]
}
export type Facts = Record<string, Fact>

export interface Company {
  ticker: string
  cik: string
  name: string
  sic: string | null
  fiscalYearEnd: string | null
  facts: Facts
  filings: Filing[]
  asOf: string
  source: string
}
export interface Filing {
  form: string
  date: string
  report: string | null
  desc: string | null
  url: string
}

export interface Period {
  start: string | null
  end: string
  val: number
  filed: string
  form: string
}

const DAY = 86400000
const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY

/** All distinct periods of one or more concepts (first concept wins on a clash), latest filing wins. */
export function periods(facts: Facts, concepts: string[], unit?: string): Period[] {
  const byKey = new Map<string, Period & { rank: number }>()
  concepts.forEach((c, rank) => {
    const f = facts[c]
    if (!f || (unit && f.unit !== unit)) return
    for (const r of f.rows) {
      const key = `${r.start ?? ''}|${r.end}`
      const cur = byKey.get(key)
      const better = !cur || rank < cur.rank || (rank === cur.rank && r.filed > cur.filed)
      if (better) byKey.set(key, { start: r.start, end: r.end, val: r.val, filed: r.filed, form: r.form, rank })
    }
  })
  return [...byKey.values()].map(({ rank: _r, ...p }) => p).sort((a, b) => (a.end < b.end ? -1 : a.end > b.end ? 1 : 0))
}

const isYear = (p: Period) => !!p.start && days(p.start, p.end) > 340 && days(p.start, p.end) < 380
const isQuarter = (p: Period) => !!p.start && days(p.start, p.end) > 80 && days(p.start, p.end) < 100

/** Full fiscal years, oldest first. */
export function annual(ps: Period[]): Period[] {
  return ps.filter(isYear)
}

/** Balance-sheet values (instants), oldest first. */
export function instants(ps: Period[]): Period[] {
  return ps.filter((p) => !p.start)
}

/**
 * Discrete quarters, oldest first. Q1–Q3 are reported as 3-month periods; the 4th quarter is
 * not, so it is the full year minus the three quarters inside it (marked `derived`).
 */
export function quarters(ps: Period[]): (Period & { derived?: boolean })[] {
  const q: (Period & { derived?: boolean })[] = ps.filter(isQuarter)
  for (const y of annual(ps)) {
    if (q.some((x) => x.end === y.end)) continue
    const inside = q.filter((x) => x.start! >= y.start! && x.end < y.end)
    if (inside.length === 3) {
      const last = inside.reduce((a, b) => (a.end > b.end ? a : b))
      const start = new Date(Date.parse(last.end) + DAY).toISOString().slice(0, 10)
      q.push({ start, end: y.end, val: y.val - inside.reduce((s, x) => s + x.val, 0), filed: y.filed, form: y.form, derived: true })
    }
  }
  return q.sort((a, b) => (a.end < b.end ? -1 : 1))
}

/** Trailing twelve months ending at each quarter end: sum of 4 consecutive quarters. */
export function ttmSeries(ps: Period[]): { end: string; val: number; filed: string }[] {
  const q = quarters(ps)
  const out: { end: string; val: number; filed: string }[] = []
  for (let i = 3; i < q.length; i++) {
    const four = q.slice(i - 3, i + 1)
    // consecutive: each quarter starts within a week of the previous one ending
    const ok = four.every((x, j) => j === 0 || Math.abs(days(four[j - 1].end, x.start!)) <= 7)
    if (ok) out.push({ end: q[i].end, val: four.reduce((s, x) => s + x.val, 0), filed: four.reduce((m, x) => (x.filed > m ? x.filed : m), '') })
  }
  return out
}

export const latest = <T extends { end: string }>(xs: T[]): T | null => (xs.length ? xs[xs.length - 1] : null)

export const REVENUE = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet']

export interface Stats {
  marketCap: { val: number; shares: number; sharesAsOf: string } | null
  ttmEps: { val: number; end: string } | null
  pe: number | null
  peNote: string | null
  ttmRevenue: { val: number; end: string } | null
  ps: number | null
  current: { val: number; end: string } | null
  quick: { val: number; end: string } | null
  cash: { val: number; end: string } | null
  debtToEquity: { val: number; end: string } | null
  netMargin: { val: number; end: string } | null
}

/**
 * Shares outstanding from the latest cover page. Companies with several share classes (Alphabet,
 * Berkshire) list one row per class on the same date: those are added. A count more than
 * 400 days old is refused (some filers stopped tagging it years ago).
 */
export function sharesOutstanding(facts: Facts, today: string): { val: number; end: string } | null {
  const rows = facts.EntityCommonStockSharesOutstanding?.rows ?? []
  if (!rows.length) return null
  const lastFiled = rows.reduce((m, r) => (r.filed > m ? r.filed : m), '')
  const inLatest = rows.filter((r) => r.filed === lastFiled)
  const end = inLatest.reduce((m, r) => (r.end > m ? r.end : m), '')
  if (days(end, today) > 400) return null
  const seen = new Set<number>()
  let val = 0
  for (const r of inLatest.filter((x) => x.end === end)) {
    if (seen.has(r.val)) continue // the same class repeated
    seen.add(r.val)
    val += r.val
  }
  return { val, end }
}

/** Valuation and liquidity ratios at today's price. Only USD filers get USD ratios. */
export function stats(facts: Facts, price: number | null, today = new Date().toISOString().slice(0, 10)): Stats {
  const usd = (c: string[]) => periods(facts, c, 'USD')
  const eps = latest(ttmSeries(periods(facts, ['EarningsPerShareDiluted'], 'USD/shares')))
  const rev = latest(ttmSeries(usd(REVENUE)))
  const ni = latest(ttmSeries(usd(['NetIncomeLoss'])))
  const shares = sharesOutstanding(facts, today)
  const ca = instants(usd(['AssetsCurrent']))
  const cl = instants(usd(['LiabilitiesCurrent']))
  const inv = instants(usd(['InventoryNet']))
  const cash = instants(usd(['CashAndCashEquivalentsAtCarryingValue']))
  const debt = instants(usd(['LongTermDebtNoncurrent', 'LongTermDebt']))
  const eq = instants(usd(['StockholdersEquity']))
  const at = (xs: Period[], end: string) => xs.find((x) => x.end === end)
  const lastCl = latest(cl)
  const lastCa = lastCl ? at(ca, lastCl.end) : undefined
  const lastInv = lastCl ? at(inv, lastCl.end) : undefined
  const lastCash = lastCl ? at(cash, lastCl.end) : undefined
  const lastEq = latest(eq)
  const lastDebt = lastEq ? at(debt, lastEq.end) : undefined
  const marketCap = price && shares ? { val: price * shares.val, shares: shares.val, sharesAsOf: shares.end } : null
  let pe: number | null = null
  let peNote: string | null = null
  if (price && eps) {
    if (eps.val > 0) pe = price / eps.val
    else peNote = 'n/m: earnings over the last 12 months were negative'
  }
  return {
    marketCap,
    ttmEps: eps ? { val: eps.val, end: eps.end } : null,
    pe,
    peNote,
    ttmRevenue: rev ? { val: rev.val, end: rev.end } : null,
    ps: marketCap && rev && rev.val > 0 ? marketCap.val / rev.val : null,
    current: lastCl && lastCa && lastCl.val > 0 ? { val: lastCa.val / lastCl.val, end: lastCl.end } : null,
    quick: lastCl && lastCa && lastInv && lastCl.val > 0 ? { val: (lastCa.val - lastInv.val) / lastCl.val, end: lastCl.end } : null,
    cash: lastCl && lastCash && lastCl.val > 0 ? { val: lastCash.val / lastCl.val, end: lastCl.end } : null,
    debtToEquity: lastEq && lastDebt && lastEq.val > 0 ? { val: lastDebt.val / lastEq.val, end: lastEq.end } : null,
    netMargin: ni && rev && rev.end === ni.end && rev.val > 0 ? { val: (ni.val / rev.val) * 100, end: rev.end } : null,
  }
}

/** P/E at each quarter end: the closing price on or before that date ÷ TTM diluted EPS then. */
export function peHistory(facts: Facts, closes: { t: number; c: number }[]): { end: string; pe: number | null; price: number; eps: number }[] {
  const eps = ttmSeries(periods(facts, ['EarningsPerShareDiluted'], 'USD/shares'))
  const out: { end: string; pe: number | null; price: number; eps: number }[] = []
  for (const e of eps) {
    const endT = Date.parse(e.end) / 1000 + 86400
    let px: number | null = null
    for (const p of closes) if (p.t <= endT) px = p.c
    if (px === null || closes.length === 0 || closes[0].t > endT) continue
    out.push({ end: e.end, pe: e.val > 0 ? px / e.val : null, price: px, eps: e.val })
  }
  return out
}

/** Current and quick ratio at every balance-sheet date (liquidity over time). */
export function liquidityHistory(facts: Facts): { end: string; current: number | null; quick: number | null; cash: number | null }[] {
  const ca = instants(periods(facts, ['AssetsCurrent'], 'USD'))
  const cl = instants(periods(facts, ['LiabilitiesCurrent'], 'USD'))
  const inv = new Map(instants(periods(facts, ['InventoryNet'], 'USD')).map((x) => [x.end, x.val]))
  const cash = new Map(instants(periods(facts, ['CashAndCashEquivalentsAtCarryingValue'], 'USD')).map((x) => [x.end, x.val]))
  const caBy = new Map(ca.map((x) => [x.end, x.val]))
  return cl
    .filter((l) => caBy.has(l.end) && l.val > 0)
    .map((l) => {
      const a = caBy.get(l.end)!
      const i = inv.get(l.end)
      const c = cash.get(l.end)
      return { end: l.end, current: a / l.val, quick: i === undefined ? null : (a - i) / l.val, cash: c === undefined ? null : c / l.val }
    })
}

export interface StatementRow {
  label: string
  concepts: string[]
  unit: 'USD' | 'USD/shares'
  kind: 'flow' | 'instant' | 'derived'
}
export const STATEMENT: { section: string; rows: StatementRow[] }[] = [
  {
    section: 'Income',
    rows: [
      { label: 'Revenue', concepts: REVENUE, unit: 'USD', kind: 'flow' },
      { label: 'Gross profit', concepts: ['GrossProfit'], unit: 'USD', kind: 'flow' },
      { label: 'Operating income', concepts: ['OperatingIncomeLoss'], unit: 'USD', kind: 'flow' },
      { label: 'Net income', concepts: ['NetIncomeLoss'], unit: 'USD', kind: 'flow' },
      { label: 'Diluted EPS', concepts: ['EarningsPerShareDiluted'], unit: 'USD/shares', kind: 'flow' },
    ],
  },
  {
    section: 'Balance sheet',
    rows: [
      { label: 'Cash', concepts: ['CashAndCashEquivalentsAtCarryingValue'], unit: 'USD', kind: 'instant' },
      { label: 'Current assets', concepts: ['AssetsCurrent'], unit: 'USD', kind: 'instant' },
      { label: 'Total assets', concepts: ['Assets'], unit: 'USD', kind: 'instant' },
      { label: 'Current liabilities', concepts: ['LiabilitiesCurrent'], unit: 'USD', kind: 'instant' },
      { label: 'Total liabilities', concepts: ['Liabilities'], unit: 'USD', kind: 'instant' },
      { label: 'Long-term debt', concepts: ['LongTermDebtNoncurrent', 'LongTermDebt'], unit: 'USD', kind: 'instant' },
      { label: 'Shareholders’ equity', concepts: ['StockholdersEquity'], unit: 'USD', kind: 'instant' },
    ],
  },
  {
    section: 'Cash flow',
    rows: [
      { label: 'Operating cash flow', concepts: ['NetCashProvidedByUsedInOperatingActivities'], unit: 'USD', kind: 'flow' },
      { label: 'Capital spending', concepts: ['PaymentsToAcquirePropertyPlantAndEquipment'], unit: 'USD', kind: 'flow' },
    ],
  },
]

/** Last `n` fiscal years: column = fiscal year end, value per row (null = not reported). */
export function statementTable(facts: Facts, n = 5): { years: { end: string; filed: string }[]; values: Record<string, (number | null)[]> } {
  const rev = annual(periods(facts, REVENUE, 'USD'))
  const ni = annual(periods(facts, ['NetIncomeLoss'], 'USD'))
  const spine = (rev.length >= ni.length ? rev : ni).slice(-n)
  const years = spine.map((p) => ({ end: p.end, filed: p.filed }))
  const values: Record<string, (number | null)[]> = {}
  for (const s of STATEMENT)
    for (const r of s.rows) {
      const ps = periods(facts, r.concepts, r.unit)
      const pick = r.kind === 'instant' ? instants(ps) : annual(ps)
      values[r.label] = years.map((y) => pick.find((p) => Math.abs(days(p.end, y.end)) <= 7)?.val ?? null)
    }
  const ocf = values['Operating cash flow']
  const capex = values['Capital spending']
  values['Free cash flow'] = years.map((_, i) => (ocf[i] !== null && capex[i] !== null ? ocf[i]! - capex[i]! : null))
  return { years, values }
}
