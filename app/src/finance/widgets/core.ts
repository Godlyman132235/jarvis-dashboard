// Pinned widgets (portfolio/widgets.json): record shapes, checks, edits, history and merging. Plain functions
// only (no storage, network or React), shared by the app and jarvis-mcp, so both follow the same rules.
//
// A widget is a short settings record: which kind, which tickers, which figures. It never holds a price; the
// app draws it from live data (the one exception: a figure he types over in a "value" widget, marked as his). Only the kinds listed here can be drawn, and nothing in a record is ever run.
//
// A record has three parts, each with its own time stamp, so a move on the phone, a change by the assistant
// on the Mac and a removal never undo each other when two devices are joined:
//   content  title, settings       `updated`
//   place    size, order           `placed`
//   shown    removed               `removedAt`
// Removing only hides a record, so it can always be put back. Every edit adds one line to `history` with the old
// value of each field it altered, and only those (a resize keeps the old size, not the order), so taking back an
// older line leaves later changes to other fields alone. A line whose field was changed again later waits until that
// later change is undone. An undo is itself a line in the history.
// The same rules are in schemas/portfolio.widgets.schema.json; tests/fixtures/widgets.json is tried on both.
import { stampAfter } from '../../chat/core'

export const KINDS = ['note', 'research', 'line', 'columns', 'table', 'figure', 'risk', 'value', 'business', 'trend'] as const
export type Kind = (typeof KINDS)[number]
export const SIZES = ['s', 'm', 'l'] as const
export type Size = (typeof SIZES)[number]
export const WIDGET_RANGES = ['1D', '5D', '1M', '6M', '1Y', '5Y'] as const
export type WidgetRange = (typeof WIDGET_RANGES)[number]

/** Stands for all his holdings together, in a "figure" widget. */
export const PORTFOLIO = 'PORTFOLIO'
/** The "risk" widgets (finance/risk.ts has the sums). `together` compares his holdings, so it is portfolio-only. */
export const MEASURES = ['volatility', 'drawdown', 'var', 'stress', 'together'] as const
export type Measure = (typeof MEASURES)[number]

/** The "value" widgets (finance/value.ts has the sums): one share, never the portfolio. */
export const VALUES = ['cashflow', 'assumes', 'multiples', 'margin'] as const
export type ValueMeasure = (typeof VALUES)[number]
const CASH: ValueMeasure[] = ['cashflow', 'assumes', 'margin']
const RANGE: ValueMeasure[] = ['cashflow', 'margin']
const MULT: ValueMeasure[] = ['multiples']
/** The "business" widgets (finance/business.ts has the sums): one company, never the portfolio. */
export const BUSINESS = ['statements', 'score', 'buying', 'rivals'] as const
export type BusinessMeasure = (typeof BUSINESS)[number]
/** The "short term" widgets (finance/trend.ts has the sums): one share, never the portfolio. */
export const TRENDS = ['averages', 'rsi', 'results'] as const
export type TrendMeasure = (typeof TRENDS)[number]

/**
 * Every figure that goes into a value widget. Left out of the record = the usual one (the assistant's calculator's
 * setting, or the live figure); in the record = his own. Company amounts are in millions of the currency it reports in.
 */
export const VALUE_INPUTS = {
  discount: { label: 'Discount rate', unit: '%', min: 1, max: 50, in: CASH },
  terminal: { label: 'Long-run growth', unit: '%', min: -10, max: 10, in: CASH },
  growth: { label: 'Growth, middle', unit: '%', min: -30, max: 50, in: RANGE },
  spread: { label: 'Low and high are ±', unit: 'points', min: 0.5, max: 10, in: RANGE },
  years: { label: 'Years of forecast', unit: 'years', min: 3, max: 10, in: CASH },
  freeCashFlow: { label: 'Free cash flow', unit: 'reported', min: 0.001, max: 1e8, in: CASH },
  profit: { label: 'Profit', unit: 'reported', min: -1e8, max: 1e8, in: MULT },
  ebitda: { label: 'EBITDA', unit: 'reported', min: -1e8, max: 1e8, in: MULT },
  sales: { label: 'Sales', unit: 'reported', min: 0.001, max: 1e8, in: MULT },
  equity: { label: 'Net assets', unit: 'reported', min: -1e8, max: 1e8, in: MULT },
  netDebt: { label: 'Net debt', unit: 'reported', min: -1e8, max: 1e8, in: [...CASH, ...MULT] },
  shares: { label: 'Shares', unit: 'million', min: 0.001, max: 1e7, in: [...CASH, ...MULT] },
  price: { label: 'Price', unit: 'price', min: 0.0001, max: 1e7, in: [...CASH, ...MULT] },
  fx: { label: 'Exchange rate', unit: 'fx', min: 0.000001, max: 1e6, in: [...CASH, ...MULT] },
} as const satisfies Record<string, { label: string; unit: string; min: number; max: number; in: ValueMeasure[] }>
export type ValueInput = keyof typeof VALUE_INPUTS
export const VALUE_INPUT_IDS = Object.keys(VALUE_INPUTS) as ValueInput[]
/** The assistant's calculator uses these every time (Roamies, sahaj-finance-accounts.mjs, stock-valuation skill). */
export const USUAL = { discount: 9, terminal: 2.5, spread: 3, years: 5, yearsAssumed: 10 } as const
export const MAX_RIVALS = 5
export const inputsFor = (m: ValueMeasure): ValueInput[] => VALUE_INPUT_IDS.filter((k) => (VALUE_INPUTS[k].in as readonly ValueMeasure[]).includes(m))

/** Instead of a list of tickers: whatever he holds at the time. */
export const HOLDINGS = 'holdings'

/** Every live figure a widget can show. `unit` says how it is written; `us` = from SEC filings, US companies only. */
export const METRICS = {
  price: { label: 'Price', unit: 'price' },
  day: { label: 'Today', unit: 'move' },
  move1m: { label: '1 month', unit: 'move' },
  move6m: { label: '6 months', unit: 'move' },
  move1y: { label: '1 year', unit: 'move' },
  move5y: { label: '5 years', unit: 'move' },
  high52: { label: '52-week high', unit: 'price' },
  low52: { label: '52-week low', unit: 'price' },
  fromHigh: { label: 'From 52-week high', unit: 'move' },
  volume: { label: 'Volume today', unit: 'count' },
  marketCap: { label: 'Market cap', unit: 'usd', us: true },
  pe: { label: 'P/E', unit: 'ratio', us: true },
  ps: { label: 'Price / sales', unit: 'ratio', us: true },
  netMargin: { label: 'Net margin', unit: 'percent', us: true },
  debtToEquity: { label: 'Debt / equity', unit: 'ratio', us: true },
  currentRatio: { label: 'Current ratio', unit: 'ratio', us: true },
  weight: { label: 'Part of my portfolio', unit: 'percent' },
  gain: { label: 'Since bought', unit: 'move' },
  value: { label: 'Value (AUD)', unit: 'aud' },
} as const satisfies Record<string, { label: string; unit: string; us?: boolean }>
export type Metric = keyof typeof METRICS
export const METRIC_IDS = Object.keys(METRICS) as Metric[]
/** What can be worked out for the whole portfolio. */
export const PORTFOLIO_METRICS: Metric[] = ['day', 'gain', 'value']
/** Not in columns: A$ and US$ prices on one scale would mislead. */
export const NOT_IN_COLUMNS: Metric[] = ['price', 'high52', 'low52']

export interface WidgetSource {
  name: string
  url: string
  /** the day it was read, YYYY-MM-DD */
  accessed: string
}
export interface SettingsOf {
  note: { text: string }
  research: { text: string; sources: WidgetSource[] }
  line: { symbols: string[]; range: WidgetRange; show: 'percent' | 'price' }
  columns: { symbols: string[] | typeof HOLDINGS; metric: Metric }
  table: { symbols: string[] | typeof HOLDINGS; metrics: Metric[] }
  figure: { symbol: string; metric: Metric }
  risk: { measure: Measure; symbol: string }
  value: { measure: ValueMeasure; symbol: string; rivals?: string[] } & { [K in ValueInput]?: number }
  business: { measure: BusinessMeasure; symbol: string; rivals?: string[] }
  trend: { measure: TrendMeasure; symbol: string }
}
export type By = 'app' | 'jarvis'

interface Base {
  id: string
  /** null = the Portfolio page; a ticker = that stock's page */
  ticker: string | null
  title: string
  size: Size
  order: number
  by: By
  created: string
  updated: string
  placed: string
  removed?: boolean
  removedAt?: string
}
export type Widget = { [K in Kind]: Base & { kind: K; settings: SettingsOf[K] } }[Kind]
/** What is really in the file: usually a Widget, but maybe damaged or from a newer version of the app. */
export type AnyWidget = { id: string } & Record<string, unknown>

export type Part = 'content' | 'place' | 'shown'
export type Action = 'add' | 'change' | 'move' | 'resize' | 'remove' | 'undo'
export interface Change {
  id: string
  /** the widget's id */
  widget: string
  at: string
  by: By
  action: Action
  part: Part
  /** the old value of every field this change altered, and no others; `settings` holds only the altered settings */
  before: Record<string, unknown>
  /** altered fields that didn't exist before: "title", "settings.range" */
  unset?: string[]
  /** for an undo: the id of the change it took back */
  undoes?: string
}
export interface WidgetFile {
  v: 1
  widgets: AnyWidget[]
  history: Change[]
}

export const EMPTY: WidgetFile = { v: 1, widgets: [], history: [] }
export const MAX_SYMBOLS = 12
export const MAX_LINES = 5
const MAX_LIVE = 40
const KEEP_REMOVED = 100
const KEEP_HISTORY = 300

const PARTS: Record<Part, { stamp: string; keys: string[] }> = {
  content: { stamp: 'updated', keys: ['title', 'settings'] },
  place: { stamp: 'placed', keys: ['size', 'order'] },
  shown: { stamp: 'removedAt', keys: ['removed'] },
}

// ---------- checks ----------

const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const words = (x: unknown, max: number): x is string => typeof x === 'string' && x.trim() !== '' && x.length <= max
const ID = /^[A-Za-z0-9-]{3,40}$/
const TICKER = /^[A-Z0-9.^=-]{1,12}$/
export const isTicker = (x: unknown): x is string => typeof x === 'string' && TICKER.test(x)
const isTime = (x: unknown) => typeof x === 'string' && /^\d{4}-\d\d-\d\dT/.test(x) && !Number.isNaN(Date.parse(x))
const isDay = (x: unknown) => typeof x === 'string' && /^\d{4}-\d\d-\d\d$/.test(x) && !Number.isNaN(Date.parse(x))
const isMetric = (x: unknown): x is Metric => typeof x === 'string' && Object.hasOwn(METRICS, x)
const extra = (o: Record<string, unknown>, allowed: string[]) => Object.keys(o).find((k) => !allowed.includes(k))

function badSymbols(x: unknown, max: number, holdings: boolean): string | null {
  if (holdings && x === HOLDINGS) return null
  if (!Array.isArray(x) || !x.length) return `it needs a list of tickers${holdings ? `, or "${HOLDINGS}"` : ''}`
  if (x.length > max) return `it has ${x.length} tickers; the most is ${max}`
  const bad = x.find((s) => !isTicker(s) || s === PORTFOLIO)
  if (bad !== undefined) return `"${String(bad).slice(0, 30)}" isn't a ticker (ASX tickers end in .AX, indexes start with ^)`
  return new Set(x).size === x.length ? null : 'a ticker is in the list twice'
}
const badMetric = (x: unknown) => (isMetric(x) ? null : `"${String(x).slice(0, 30)}" isn't a figure this app has (${METRIC_IDS.join(', ')})`)

const SETTINGS: Record<Kind, { keys: string[]; check: (s: Record<string, unknown>) => string | null }> = {
  note: { keys: ['text'], check: (s) => (words(s.text, 2000) ? null : 'it needs text, up to 2,000 characters') },
  research: {
    keys: ['text', 'sources'],
    check: (s) => {
      if (!words(s.text, 8000)) return 'it needs text, up to 8,000 characters'
      if (!Array.isArray(s.sources) || !s.sources.length || s.sources.length > 20) return 'it needs 1 to 20 sources'
      const ok = s.sources.every((x) => obj(x) && !extra(x, ['name', 'url', 'accessed']) && words(x.name, 200) && typeof x.url === 'string' && /^https?:\/\/[^\s]+$/.test(x.url) && x.url.length <= 2000 && isDay(x.accessed))
      return ok ? null : 'every source needs a name, a web address (http or https) and the day it was read (YYYY-MM-DD)'
    },
  },
  line: {
    keys: ['symbols', 'range', 'show'],
    check: (s) => {
      const bad = badSymbols(s.symbols, MAX_LINES, false)
      if (bad) return bad
      if (!WIDGET_RANGES.includes(s.range as WidgetRange)) return `its range must be one of ${WIDGET_RANGES.join(', ')}`
      if (s.show !== 'percent' && s.show !== 'price') return 'show must be "percent" or "price"'
      return s.show === 'price' && (s.symbols as string[]).length > 1 ? 'prices can be drawn for one ticker only; use percent to compare several' : null
    },
  },
  columns: {
    keys: ['symbols', 'metric'],
    check: (s) =>
      badSymbols(s.symbols, MAX_SYMBOLS, true) ??
      badMetric(s.metric) ??
      (NOT_IN_COLUMNS.includes(s.metric as Metric) ? 'prices in different currencies can’t share one scale; use a move (day, move1y) or a table' : null),
  },
  table: {
    keys: ['symbols', 'metrics'],
    check: (s) => {
      const bad = badSymbols(s.symbols, MAX_SYMBOLS, true)
      if (bad) return bad
      if (!Array.isArray(s.metrics) || !s.metrics.length || s.metrics.length > 8) return 'it needs 1 to 8 figures (metrics)'
      if (new Set(s.metrics).size !== s.metrics.length) return 'a figure is in the list twice'
      return s.metrics.map(badMetric).find((x) => x) ?? null
    },
  },
  figure: {
    keys: ['symbol', 'metric'],
    check: (s) => {
      if (!isTicker(s.symbol)) return 'it needs one ticker (symbol)'
      const bad = badMetric(s.metric)
      if (bad) return bad
      return s.symbol === PORTFOLIO && !PORTFOLIO_METRICS.includes(s.metric as Metric) ? `for the whole portfolio the figure must be one of ${PORTFOLIO_METRICS.join(', ')}` : null
    },
  },
  risk: {
    keys: ['measure', 'symbol'],
    check: (s) => {
      if (!MEASURES.includes(s.measure as Measure)) return `its measure must be one of ${MEASURES.join(', ')}`
      if (!isTicker(s.symbol)) return 'it needs one ticker (symbol), or PORTFOLIO'
      return s.measure === 'together' && s.symbol !== PORTFOLIO ? 'together compares his holdings, so its symbol must be PORTFOLIO' : null
    },
  },
  value: {
    keys: ['measure', 'symbol', 'rivals', ...VALUE_INPUT_IDS],
    check: (s) => {
      const m = s.measure as ValueMeasure
      if (!VALUES.includes(m)) return `its measure must be one of ${VALUES.join(', ')}`
      if (!isTicker(s.symbol) || s.symbol === PORTFOLIO) return 'it needs one ticker (symbol): a value is for one share'
      if (s.rivals !== undefined) {
        if (m !== 'multiples') return 'only multiples compares with rivals'
        const bad = badSymbols(s.rivals, MAX_RIVALS, false)
        if (bad) return `rivals: ${bad}`
        if ((s.rivals as string[]).includes(s.symbol)) return 'a share can’t be its own rival'
      }
      for (const k of VALUE_INPUT_IDS) {
        const v = s[k]
        if (v === undefined) continue
        const i = VALUE_INPUTS[k]
        if (!inputsFor(m).includes(k)) return `"${k}" isn’t used in ${m} (it uses ${inputsFor(m).join(', ')})`
        if (typeof v !== 'number' || !Number.isFinite(v) || v < i.min || v > i.max || (k === 'years' && !Number.isInteger(v))) return `${i.label.toLowerCase()} must be a ${k === 'years' ? 'whole ' : ''}number from ${i.min.toLocaleString('en-AU', { maximumFractionDigits: 6 })} to ${i.max.toLocaleString('en-AU')}`
      }
      // money growing faster for ever than it is discounted would be worth an endless amount
      return m !== 'multiples' && ((s.discount as number) ?? USUAL.discount) <= ((s.terminal as number) ?? USUAL.terminal) ? 'the discount rate must be higher than the long-run growth' : null
    },
  },
  business: {
    keys: ['measure', 'symbol', 'rivals'],
    check: (s) => {
      if (!BUSINESS.includes(s.measure as BusinessMeasure)) return `its measure must be one of ${BUSINESS.join(', ')}`
      if (!isTicker(s.symbol) || s.symbol === PORTFOLIO) return 'it needs one ticker (symbol): it is about one company'
      if (s.rivals === undefined) return null
      if (s.measure !== 'rivals') return 'only rivals compares companies side by side'
      const bad = badSymbols(s.rivals, MAX_RIVALS, false)
      if (bad) return `rivals: ${bad}`
      return (s.rivals as string[]).includes(s.symbol) ? 'a share can’t be its own rival' : null
    },
  },
  trend: {
    keys: ['measure', 'symbol'],
    check: (s) => {
      if (!TRENDS.includes(s.measure as TrendMeasure)) return `its measure must be one of ${TRENDS.join(', ')}`
      return isTicker(s.symbol) && s.symbol !== PORTFOLIO ? null : 'it needs one ticker (symbol): it is about one share'
    },
  },
}
const FIELDS = ['id', 'ticker', 'kind', 'title', 'settings', 'size', 'order', 'by', 'created', 'updated', 'placed', 'removed', 'removedAt']

/** Why this record can't be drawn, in plain words, or null when it is a proper widget. */
export function problem(w: unknown): string | null {
  if (!obj(w)) return 'it isn’t a widget record'
  if (!KINDS.includes(w.kind as Kind)) return `this app has no "${String(w.kind).slice(0, 30)}" widget (it has ${KINDS.join(', ')})`
  if (typeof w.id !== 'string' || !ID.test(w.id)) return 'its id is wrong'
  if (w.ticker !== null && (!isTicker(w.ticker) || w.ticker === PORTFOLIO)) return 'its page is wrong: ticker must be a ticker, or null for the Portfolio page'
  if (!words(w.title, 80)) return 'it needs a title, up to 80 characters'
  if (!obj(w.settings)) return 'its settings are missing'
  const rule = SETTINGS[w.kind as Kind]
  const more = extra(w.settings, rule.keys)
  if (more) return `a ${w.kind} widget has no "${more.slice(0, 30)}" setting (it has ${rule.keys.join(', ')})`
  const bad = rule.check(w.settings)
  if (bad) return bad
  if (!SIZES.includes(w.size as Size)) return 'its size must be s, m or l'
  if (typeof w.order !== 'number' || !Number.isFinite(w.order)) return 'its place in the order is missing'
  if (w.by !== 'app' && w.by !== 'jarvis') return 'it doesn’t say who added it'
  if (![w.created, w.updated, w.placed].every(isTime) || (w.removedAt !== undefined && !isTime(w.removedAt))) return 'its times are wrong'
  if (w.removed !== undefined && typeof w.removed !== 'boolean') return 'removed must be true or false'
  const field = extra(w, FIELDS)
  return field ? `it has an unknown "${field.slice(0, 30)}" field` : null
}

export const okWidget = (w: unknown): w is Widget => problem(w) === null

/** A file this app can work with. Single records inside may still be wrong: each is shown as a small error. */
export function fileOk(x: unknown): x is WidgetFile {
  return obj(x) && (x.v === undefined || x.v === 1) && (x.widgets === undefined || Array.isArray(x.widgets)) && (x.history === undefined || Array.isArray(x.history))
}

// ---------- tidy and merge ----------

const time = (x: unknown) => (typeof x === 'string' && Date.parse(x)) || 0
const text = (x: unknown) => JSON.stringify(x) ?? ''
const bigger = <T>(a: T, b: T): T => (text(a) >= text(b) ? a : b)

/** A short id made from what is in the record, so every device gives a damaged one the same id. */
function idFor(x: unknown): string {
  let h = 5381
  for (const ch of text(x)) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0
  return `bad-${h.toString(36)}`
}
const withId = (x: unknown): AnyWidget => (obj(x) ? (typeof x.id === 'string' && ID.test(x.id) ? (x as AnyWidget) : { ...x, id: idFor(x) }) : { id: idFor(x), raw: x })

/** The newer version of each part. The answer is the same whichever way round they are given. */
function mergeWidget(a: AnyWidget, b: AnyWidget): AnyWidget {
  if (text(a) === text(b)) return a
  const newer = (stamp: string, only?: string[]) => {
    const [x, y] = [time(a[stamp]), time(b[stamp])]
    if (x !== y) return x > y ? a : b
    const pick = (w: AnyWidget) => (only ? only.map((k) => w[k]) : w)
    const [p, q] = [text(pick(a)), text(pick(b))]
    return p === q ? null : p > q ? a : b
  }
  const base = newer('updated') ?? bigger(a, b)
  const out: AnyWidget = { ...base }
  for (const part of ['place', 'shown'] as const) {
    const { stamp, keys } = PARTS[part]
    const from = newer(stamp, keys) ?? base
    for (const k of [...keys, stamp]) if (from[k] === undefined) delete out[k]; else out[k] = from[k]
  }
  return out
}

const byTime = (a: { id: string }, b: { id: string }, key: string) => time((a as Record<string, unknown>)[key]) - time((b as Record<string, unknown>)[key]) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const changeLike = (c: unknown): c is Change => obj(c) && typeof c.id === 'string' && typeof c.widget === 'string' && typeof c.at === 'string'

/** One fixed order and the size limits, so two devices holding the same things write the same file. */
function tidy(widgets: AnyWidget[], history: Change[]): WidgetFile {
  const drop = new Set(widgets.filter((w) => w.removed === true).sort((a, b) => byTime(b, a, 'removedAt')).slice(KEEP_REMOVED).map((w) => w.id))
  return {
    v: 1,
    widgets: widgets.filter((w) => !drop.has(w.id)).sort((a, b) => byTime(a, b, 'created')),
    history: history.sort((a, b) => byTime(a, b, 'at')).slice(-KEEP_HISTORY),
  }
}

/** Join this device's widgets with another copy. Nothing on either side is lost. */
export function mergeFile(a: WidgetFile, b: WidgetFile | null): WidgetFile {
  const widgets = new Map<string, AnyWidget>()
  for (const raw of [...(a.widgets ?? []), ...(b?.widgets ?? [])]) {
    const w = withId(raw)
    const had = widgets.get(w.id)
    widgets.set(w.id, had ? mergeWidget(had, w) : w)
  }
  const history = new Map<string, Change>()
  for (const c of [...(a.history ?? []), ...(b?.history ?? [])]) {
    if (!changeLike(c)) continue
    const had = history.get(c.id)
    history.set(c.id, had ? bigger(had, c) : c)
  }
  return tidy([...widgets.values()], [...history.values()])
}

// ---------- reading ----------

/** The page a record belongs to. One with a damaged page shows on the Portfolio page, so it is never lost. */
const pageOf = (w: AnyWidget) => (isTicker(w.ticker) && w.ticker !== PORTFOLIO ? w.ticker : null)
const orderOf = (w: AnyWidget) => (typeof w.order === 'number' && Number.isFinite(w.order) ? w.order : 1e9)

/** What a page shows, in order: null = the Portfolio page. */
export function widgetsOn(f: WidgetFile, ticker: string | null): AnyWidget[] {
  return f.widgets.filter((w) => w.removed !== true && pageOf(w) === ticker).sort((a, b) => orderOf(a) - orderOf(b) || byTime(a, b, 'created'))
}

/** Has this change been taken back (and not put back again since)? */
export const isUndone = (f: WidgetFile, id: string): boolean => f.history.some((c) => c.undoes === id && !isUndone(f, c.id))

/** The fields a change altered: "size", "title", "settings.range". */
function fieldsOf(c: Change): string[] {
  const before = obj(c.before) ? c.before : {}
  const named = Object.keys(before).flatMap((k) => (k === 'settings' && obj(before.settings) ? Object.keys(before.settings).map((x) => `settings.${x}`) : [k]))
  return [...named, ...(Array.isArray(c.unset) ? c.unset.filter((x) => typeof x === 'string') : [])]
}
const overlap = (a: string, b: string) => a === b || a.startsWith(`${b}.`) || b.startsWith(`${a}.`)

/**
 * The latest change still in effect that altered one of the same fields after this one, if any. It has to be undone
 * first: putting the older value back now would throw that change away, and undoing it later would bring this one back.
 * A later change that was itself taken back since does not count, and neither does the undo that did it.
 */
export function changedAgain(f: WidgetFile, id: string): Change | undefined {
  const at = f.history.findIndex((c) => c.id === id)
  if (at < 0) return undefined
  const mine = fieldsOf(f.history[at])
  const later = f.history.slice(at + 1).filter((c) => c.widget === f.history[at].widget)
  return later.findLast((c) => !isUndone(f, c.id) && !later.some((x) => x.id === c.undoes) && fieldsOf(c).some((x) => mine.some((y) => overlap(x, y))))
}

/** A page's history, newest first. `waits` = a later change to the same thing has to be undone before this one. */
export function historyOf(f: WidgetFile, ticker: string | null): { change: Change; title: string; undone: boolean; waits: boolean }[] {
  const mine = new Map(f.widgets.filter((w) => pageOf(w) === ticker).map((w) => [w.id, w]))
  return f.history
    .filter((c) => mine.has(c.widget) && Object.hasOwn(PARTS, c.part))
    .map((change) => {
      const undone = isUndone(f, change.id)
      return { change, title: titleOf(mine.get(change.widget)!), undone, waits: !undone && !!changedAgain(f, change.id) }
    })
    .reverse()
}
export const titleOf = (w: AnyWidget) => (typeof w.title === 'string' && w.title.trim() ? w.title.slice(0, 80) : 'Widget')

/** The last change that can still be taken back (undos themselves are skipped, so undo steps further back each time). */
export const lastChange = (f: WidgetFile, widget?: string): Change | undefined =>
  f.history.findLast((c) => c.action !== 'undo' && (!widget || c.widget === widget) && !isUndone(f, c.id) && !changedAgain(f, c.id) && f.widgets.some((w) => w.id === c.widget))

// ---------- edits (each returns a new file; a refused one throws in plain words) ----------

export interface Who {
  by: By
  now: string
  /** a new random id for the history line */
  id: string
}

/** One field, by path: "size" or "settings.range". */
function readField(w: Record<string, unknown>, path: string): { has: boolean; value: unknown } {
  const [top, key] = path.split('.')
  const from = key === undefined ? w : obj(w[top]) ? w[top] : {}
  const k = key ?? top
  return { has: Object.hasOwn(from, k) && from[k] !== undefined, value: from[k] }
}
function writeField(w: Record<string, unknown>, path: string, value: unknown): void {
  const [top, key] = path.split('.')
  const into = key === undefined ? w : (w[top] = obj(w[top]) ? { ...w[top] } : {})
  if (value === undefined) delete (into as Record<string, unknown>)[key ?? top]
  else (into as Record<string, unknown>)[key ?? top] = value
}

/** `to`: field path → its new value; undefined takes the field away. */
function edit(f: WidgetFile, id: string, part: Part, action: Action, to: [string, unknown][], who: Who, undoes?: string): WidgetFile {
  const w = f.widgets.find((x) => x.id === id)
  if (!w) throw new Error('That widget is no longer kept.')
  const { stamp, keys } = PARTS[part]
  const fields = to.filter(([path]) => keys.includes(path.split('.')[0]))
  // a record that was never removed has no `removed` field: the same as false
  const old = (path: string) => (path === 'removed' ? { has: true, value: w.removed === true } : readField(w, path))
  const altered = fields.filter(([path, v]) => (v === undefined ? old(path).has : text(old(path).value) !== text(v)))
  // an undo is always written down, even if the widget already looks that way (two devices), or it could never be passed
  if (!altered.length && !undoes) return f // nothing to do
  const next: AnyWidget = { ...w }
  for (const [path, v] of altered) writeField(next, path, v)
  const before: Record<string, unknown> = {}
  const unset: string[] = []
  for (const [path] of undoes ? fields : altered) {
    const { has, value } = old(path)
    if (has) writeField(before, path, value)
    else unset.push(path)
  }
  if (altered.length) next[stamp] = typeof w[stamp] === 'string' && time(w[stamp]) ? stampAfter(w[stamp] as string, who.now) : who.now
  // a broken record may still be moved or removed, but a change never makes a good one bad
  if (altered.length && (part === 'content' || okWidget(w))) {
    const bad = problem(next)
    if (bad) throw new Error(`${undoes ? 'Can’t undo that on its own' : 'Not saved'}: ${bad}.`)
  }
  // always after the widget's earlier lines, even on a device with a slow clock: undo relies on the order
  const last = f.history.reduce((m, c) => (c.widget === id && time(c.at) > time(m) ? c.at : m), '')
  const line: Change = { id: who.id, widget: id, at: last ? stampAfter(last, who.now) : who.now, by: who.by, action, part, before, ...(unset.length ? { unset } : {}), ...(undoes ? { undoes } : {}) }
  return tidy(f.widgets.map((x) => (x.id === id ? next : x)), [...f.history, line])
}

/** Settings one by one, or all of them when the record has no proper settings to change one in. */
const settingFields = (w: AnyWidget | undefined, s: unknown): [string, unknown][] => (obj(s) && obj(w?.settings) ? Object.entries(s).map(([k, v]) => [`settings.${k}`, v]) : [['settings', s]])

export interface NewWidget {
  id: string
  ticker: string | null
  kind: string
  title: string
  settings: Record<string, unknown>
  size: Size
}

/** `jitter` (0 to 1) keeps two devices that add at the same moment from landing on exactly the same place. */
export function addWidget(f: WidgetFile, n: NewWidget, who: Who, jitter = Math.random()): WidgetFile {
  const live = f.widgets.filter((w) => w.removed !== true)
  if (live.length >= MAX_LIVE) throw new Error(`There are already ${MAX_LIVE} widgets, which is the most. Remove one first.`)
  const last = widgetsOn(f, n.ticker).reduce((m, w) => (orderOf(w) < 1e9 ? Math.max(m, orderOf(w)) : m), 0)
  const w = { ...n, title: typeof n.title === 'string' ? n.title.trim() : n.title, order: Math.floor(last) + 1 + jitter / 2, by: who.by, created: who.now, updated: who.now, placed: who.now }
  const bad = problem(w)
  if (bad) throw new Error(`Not saved: ${bad}.`)
  const line: Change = { id: who.id, widget: n.id, at: who.now, by: who.by, action: 'add', part: 'shown', before: { removed: true } }
  return tidy([...f.widgets, w], [...f.history, line])
}

/** New title and/or settings; settings that aren't named stay as they are. */
export function changeWidget(f: WidgetFile, id: string, to: { title?: string; settings?: Record<string, unknown> }, who: Who): WidgetFile {
  const w = f.widgets.find((x) => x.id === id)
  return edit(f, id, 'content', 'change', [...(to.title !== undefined ? [['title', to.title.trim()] as [string, unknown]] : []), ...(to.settings ? settingFields(w, to.settings) : [])], who)
}
export const resizeWidget = (f: WidgetFile, id: string, size: Size, who: Who) => edit(f, id, 'place', 'resize', [['size', size]], who)
export const removeWidget = (f: WidgetFile, id: string, who: Who) => edit(f, id, 'shown', 'remove', [['removed', true]], who)

/** Put a widget at a place on its page (0 = first). Only the moved record changes. */
export function moveWidget(f: WidgetFile, id: string, index: number, who: Who): WidgetFile {
  const w = f.widgets.find((x) => x.id === id)
  if (!w) return f
  const page = widgetsOn(f, pageOf(w))
  const others = page.filter((x) => x.id !== id)
  const at = Math.max(0, Math.min(others.length, index))
  if (page.findIndex((x) => x.id === id) === at) return f
  const before = others[at - 1] && orderOf(others[at - 1])
  const after = others[at] && orderOf(others[at])
  const order = before === undefined ? (after ?? 1) - 1 : after === undefined ? before + 1 : (before + after) / 2
  return edit(f, id, 'place', 'move', [['order', order]], who)
}

/** Take one change back: the fields it altered go back to what they were, and nothing else. */
export function undoChange(f: WidgetFile, changeId: string, who: Who): WidgetFile {
  const c = f.history.find((x) => x.id === changeId)
  if (!c || !Object.hasOwn(PARTS, c.part) || !obj(c.before)) throw new Error('That change is no longer in the history.')
  if (isUndone(f, c.id)) throw new Error('That change was already undone.')
  if (changedAgain(f, c.id)) throw new Error('The same thing was changed again after that. Undo the later change first.')
  const w = f.widgets.find((x) => x.id === c.widget)
  const { settings, ...rest } = c.before
  const back: [string, unknown][] = [
    ...Object.entries(rest),
    ...(settings !== undefined ? settingFields(w, settings) : []),
    ...fieldsOf({ ...c, before: {} }).map((path): [string, unknown] => [path, undefined]),
  ]
  return edit(f, c.widget, c.part, 'undo', back, who, c.id)
}
