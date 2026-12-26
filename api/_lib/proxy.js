// Jarvis price + filings proxy (00-core B2 "live prices: Yahoo Finance via our own function, 60 s cache").
// Runs as the Vercel function api/price.js at /api/* (behind the site password lock in
// middleware.js, so it is not an open proxy), inside the Vite dev server on the Mac, and inside
// jarvis-mcp. Plain code, no model. Caching: the in-memory memo below plus Vercel's CDN
// (api/price.js copies each answer's max-age); `ttl` on fetches is kept as the intended lifetime.
//
// Rules (skill market-data-integrity): every figure carries source + asOf; a bad quote is
// rejected, never patched; nothing is interpolated. Upstreams are fixed hosts only.

import SEC_TICKERS, { SEC_TICKERS_DATE } from './sec-tickers.js'
import { parseForm4, readForm4, secUserAgent } from './form4.js'

export { parseForm4 }

const YAHOO = 'https://query2.finance.yahoo.com/v8/finance/chart/'
const YAHOO_SEARCH = 'https://query2.finance.yahoo.com/v1/finance/search?'
const FRANKFURTER = 'https://api.frankfurter.dev/v1/'
const SEC_DATA = 'https://data.sec.gov/'
const SEC_WWW = 'https://www.sec.gov/'
const SEC_EFTS = 'https://efts.sec.gov/LATEST/search-index?'
const HOUSE = 'https://disclosures-clerk.house.gov/public_disc/financial-pdfs/'
// Map layers that stay live while the map is open (allow-list; fixed hosts)
const MAP_LIVE = {
  quakes: { url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson', source: 'USGS' },
  mil: { url: 'https://api.adsb.lol/v2/mil', source: 'adsb.lol (ODbL)' },
}
const AC_FIELDS = ['hex', 'flight', 'r', 't', 'lat', 'lon', 'alt_baro', 'gs', 'track', 'seen', 'seen_pos']
// SEC asks automated clients to identify themselves: a generic name, plus the contact address from the
// SEC_CONTACT setting when the site has one (never in the code).
const SEC_UA = secUserAgent()
// Yahoo answers a plain 'Mozilla/5.0' but rate-limits (429) a full desktop-browser string.
const BROWSER_UA = 'Mozilla/5.0'

export const SYMBOL = /^[A-Za-z0-9.^=-]{1,20}$/
const SEARCH_TEXT = /^[\p{L}\p{N} .&'^=-]{1,40}$/u
const SEARCH_KINDS = new Set(['EQUITY', 'ETF', 'INDEX', 'MUTUALFUND', 'CRYPTOCURRENCY', 'CURRENCY']) // not futures or options
const RANGES = { '1d': '5m', '5d': '30m', '1mo': '1d', '6mo': '1d', '1y': '1d', '5y': '1wk', max: '1mo' }

// ---------- tiny in-memory cache (per isolate / per dev server) ----------
const memo = new Map()
async function cached(key, ttlSec, fn) {
  const hit = memo.get(key)
  if (hit && hit.until > Date.now()) return hit.value
  const value = await fn()
  memo.set(key, { value, until: Date.now() + ttlSec * 1000 })
  if (memo.size > 500) memo.delete(memo.keys().next().value)
  return value
}
export function clearCache() {
  memo.clear()
}

class Upstream extends Error {
  constructor(message, status = 502) {
    super(message)
    this.status = status
  }
}

async function getJson(url, { ua = BROWSER_UA, ttl = 60 } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': ua, Accept: 'application/json' } })
  if (res.status === 404) throw new Upstream('not found', 404)
  if (!res.ok) throw new Upstream(`upstream ${res.status}`)
  return res.json()
}
async function getText(url, { ua = SEC_UA, ttl = 3600 } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': ua } })
  if (!res.ok) throw new Upstream(`upstream ${res.status}`, res.status === 404 ? 404 : 502)
  return res.text()
}

// ---------- Yahoo chart -> one clean shape ----------

/**
 * Yesterday's close, from the most trustworthy field Yahoo gives:
 * 1. `previousClose` (only on a 1-day range);
 * 2. `chartPreviousClose` on a 1-day range;
 * 3. price − `fulldayChange`, but not when it is exactly 0: Yahoo sends 0 for many US stocks
 *    around the close (RTX showed 0.00% on a +1.17% day, 27 Nov 2026);
 * 4. daily bars: the bar before today's (today = the day of regularMarketTime at the exchange);
 * otherwise null, shown as [NO DATA] rather than a made-up 0.00%.
 */
export function previousClose(m, ts, closes, price) {
  if (typeof m.previousClose === 'number' && m.previousClose > 0) return m.previousClose
  if (m.range === '1d' && typeof m.chartPreviousClose === 'number' && m.chartPreviousClose > 0) return m.chartPreviousClose
  if (typeof m.fulldayChange === 'number' && m.fulldayChange !== 0) return round(price - m.fulldayChange, 6)
  if (m.dataGranularity === '1d' && typeof m.regularMarketTime === 'number') {
    let tz = 'UTC'
    try {
      tz = new Intl.DateTimeFormat('en-CA', { timeZone: m.exchangeTimezoneName ?? 'UTC' }).resolvedOptions().timeZone
    } catch {
      /* unknown zone: UTC */
    }
    const day = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t * 1000))
    const today = day(m.regularMarketTime)
    for (let i = ts.length - 1; i >= 0; i--) {
      const c = closes[i]
      if (typeof c === 'number' && c > 0 && day(ts[i]) < today) return round(c, 6)
    }
  }
  return null
}

/**
 * US shares and ETFs trade outside 9:30am-4pm too (23 hours a day since Dec 2026). Yahoo puts the newest price of
 * any session in `fulldayPrice`, without its trade time (`fetched` says when we looked). Kept apart from `price`,
 * which stays the official one. Null when there is nothing newer, or the gap is too big to trust.
 */
export function extendedPrice(m) {
  const us = m.exchangeTimezoneName === 'America/New_York' && m.hasPrePostMarketData === true && /^(EQUITY|ETF)$/.test(m.instrumentType ?? '')
  const p = m.fulldayPrice
  const base = m.regularMarketPrice
  if (!us || !(typeof p === 'number' && Number.isFinite(p) && p > 0) || !(base > 0) || p === base) return null
  const changePct = round(((p - base) / base) * 100, 4)
  return Math.abs(changePct) > 60 ? null : { price: p, change: round(p - base, 6), changePct }
}

/** Turn Yahoo's chart JSON into {quote, points}. Rejects impossible quotes instead of guessing. */
export function normaliseChart(raw, symbol, now = Date.now()) {
  const r = raw?.chart?.result?.[0]
  if (!r?.meta) throw new Upstream(raw?.chart?.error?.description ?? 'no data', 404)
  const m = r.meta
  const price = m.regularMarketPrice
  if (!(typeof price === 'number' && price > 0)) throw new Upstream('price missing or not positive')
  const q = r.indicators?.quote?.[0] ?? {}
  const ts = r.timestamp ?? []
  const prev = previousClose(m, ts, q.close ?? [], price)
  const change = prev ? round(price - prev, 6) : null
  const changePct = prev ? round(((price - prev) / prev) * 100, 4) : null
  const suspect = changePct !== null && Math.abs(changePct) > 60
  const points = []
  for (let i = 0; i < ts.length; i++) {
    const c = q.close?.[i]
    if (typeof c !== 'number' || !(c > 0)) continue // gap stays a gap (no interpolation)
    const px = (x) => (typeof x === 'number' ? round(x, 4) : round(c, 4))
    points.push({ t: ts[i], o: px(q.open?.[i]), h: px(q.high?.[i]), l: px(q.low?.[i]), c: round(c, 4), v: q.volume?.[i] ?? null })
  }
  const ext = extendedPrice(m)
  const asx = m.exchangeName === 'ASX' || /\.AX$/i.test(symbol)
  return {
    quote: {
      symbol: m.symbol ?? symbol,
      name: m.longName ?? m.shortName ?? null,
      exchange: m.fullExchangeName ?? m.exchangeName ?? null,
      currency: m.currency ?? null,
      price,
      prevClose: prev,
      change,
      changePct,
      dayHigh: m.regularMarketDayHigh ?? null,
      dayLow: m.regularMarketDayLow ?? null,
      volume: m.regularMarketVolume ?? null,
      high52: m.fiftyTwoWeekHigh ?? null,
      low52: m.fiftyTwoWeekLow ?? null,
      tz: m.exchangeTimezoneName ?? null,
      type: m.instrumentType ?? null,
      asOf: new Date((m.regularMarketTime ?? now / 1000) * 1000).toISOString(),
      fetched: new Date(now).toISOString(),
      source: 'Yahoo Finance',
      delayed: asx,
      suspect,
      ...(ext && { ext }),
    },
    points,
  }
}

const round = (x, dp) => Math.round(x * 10 ** dp) / 10 ** dp

async function chart(symbol, range) {
  const interval = RANGES[range]
  return cached(`chart:${symbol}:${range}`, range === '1d' ? 60 : 900, async () =>
    normaliseChart(await getJson(`${YAHOO}${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&includePrePost=false`), symbol),
  )
}

// ---------- dividends (Yahoo dividend history; works for ASX and US, no key) ----------
/** Sum of dividends paid in the last 365 days, from Yahoo's chart `events.dividends`. */
export function normaliseDividends(raw, symbol, now = Date.now()) {
  const r = raw?.chart?.result?.[0]
  if (!r?.meta) throw new Upstream(`no data for ${symbol}`, 404)
  const all = Object.values(r.events?.dividends ?? {})
    .filter((d) => typeof d?.amount === 'number' && d.amount > 0 && typeof d?.date === 'number')
    .sort((a, b) => a.date - b.date)
  const yearAgo = now / 1000 - 365 * 86400
  const ttm = all.filter((d) => d.date > yearAgo)
  const day = (t) => new Date(t * 1000).toISOString().slice(0, 10)
  return {
    symbol,
    currency: r.meta.currency ?? null,
    trailing12: ttm.length ? round(ttm.reduce((s, d) => s + d.amount, 0), 6) : null,
    count12: ttm.length,
    last: all.length ? { date: day(all.at(-1).date), amount: all.at(-1).amount } : null,
    payments: all.slice(-12).map((d) => ({ date: day(d.date), amount: d.amount })),
    source: 'Yahoo Finance dividend history (cash paid per share, before tax; franking not included)',
    asOf: new Date(now).toISOString(),
  }
}

async function dividends(symbol) {
  return cached(`div:${symbol}`, 6 * 3600, async () =>
    normaliseDividends(await getJson(`${YAHOO}${encodeURIComponent(symbol)}?range=2y&interval=1mo&events=div&includePrePost=false`), symbol),
  )
}

// ---------- daily history for finance maths (Yahoo, adjusted for dividends and splits) ----------
/**
 * Five years of daily closes, adjusted for dividends and splits, plus the splits themselves so the maths can check
 * the adjusting was done. A day with no close stays out. Today's bar is left out until half an hour after the close
 * (ASX prices are ~20 min late): before that it is a live price.
 */
export function normaliseHistory(raw, symbol, now = Date.now(), window = null) {
  const r = raw?.chart?.result?.[0]
  const closes = r?.indicators?.adjclose?.[0]?.adjclose
  // inside a set of dates, nothing is an answer: the share wasn't listed then
  if (!window && (!r?.meta || !Array.isArray(r.timestamp) || !Array.isArray(closes))) throw new Upstream(`no daily price history for ${symbol}`, 404)
  const m = r?.meta ?? {}
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: m.exchangeTimezoneName ?? 'UTC' })
  const day = (t) => local.format(new Date(t * 1000))
  const session = m.currentTradingPeriod?.regular
  const live = session && now / 1000 < session.end + 1800 ? session.start : Infinity
  // a currency's next day starts before Yahoo moves the session on: that newer bar is a live price too
  const lastDay = session ? day(session.end) : '9999'
  const days = []
  ;(r?.timestamp ?? []).forEach((t, i) => {
    const c = closes?.[i]
    if (typeof c === 'number' && c > 0 && t < live && day(t) <= lastDay) days.push([day(t), round(c, 6)])
  })
  return {
    symbol: m.symbol ?? symbol,
    name: m.longName ?? m.shortName ?? null,
    currency: m.currency ?? null,
    days,
    splits: Object.values(r?.events?.splits ?? {})
      .filter((s) => typeof s?.date === 'number' && s.numerator > 0 && s.denominator > 0)
      .map((s) => ({ date: day(s.date), ratio: s.numerator / s.denominator })),
    source: 'Yahoo Finance daily closes, adjusted for dividends and splits',
    asOf: new Date(now).toISOString(),
    // the dates asked for, so the app can tell these from the usual five years
    ...(window ? { window } : {}),
  }
}

/** The last 5 years, or (for the crash tests) the closes between two days, from a few days before the first. */
async function history(symbol, window) {
  if (!window) {
    return cached(`history:${symbol}`, 3600, async () =>
      normaliseHistory(await getJson(`${YAHOO}${encodeURIComponent(symbol)}?range=5y&interval=1d&events=div%2Csplit&includePrePost=false`), symbol),
    )
  }
  return cached(`history:${symbol}:${window.from}:${window.to}`, 6 * 3600, async () => {
    const at = (day, plus) => Math.floor(Date.parse(day) / 1000) + plus * 86400
    const res = await fetch(`${YAHOO}${encodeURIComponent(symbol)}?period1=${at(window.from, -10)}&period2=${at(window.to, 1)}&interval=1d&events=div%2Csplit&includePrePost=false`, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } })
    if (res.status === 404) throw new Upstream('not found', 404)
    const body = await res.json().catch(() => null)
    // Yahoo answers 400 for dates from before a share was listed
    const early = res.status === 400 && /data doesn't exist/i.test(body?.chart?.error?.description ?? '')
    if (!res.ok && !early) throw new Upstream(`upstream ${res.status}`)
    return normaliseHistory(early ? null : body, symbol, Date.now(), window)
  })
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (d) => DAY.test(d) && !Number.isNaN(Date.parse(d))

// ---------- yearly accounts for the value widgets (Yahoo) ----------
// The same figures, names and rules as the assistant's calculator (Roamies, sahaj-finance-accounts.mjs yearlyAccounts),
// so both work from the same numbers: ours → Yahoo's names, first one that has data wins.
const YAHOO_ACCOUNTS = 'https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/'
const ACCOUNT_FIELDS = {
  sales: ['OperatingRevenue'], cogs: ['CostOfRevenue'], sga: ['SellingGeneralAndAdministration'], ebit: ['EBIT'], netIncome: ['NetIncomeCommonStockholders', 'NetIncome'],
  receivables: ['AccountsReceivable', 'Receivables'], inventory: ['Inventory'], currentAssets: ['CurrentAssets'], ppe: ['NetPPE'], securities: ['InvestmentsAndAdvances'],
  totalAssets: ['TotalAssets'], currentLiabilities: ['CurrentLiabilities'], longTermDebt: ['LongTermDebt'], totalLiabilities: ['TotalLiabilitiesNetMinorityInterest'],
  retainedEarnings: ['RetainedEarnings'], equity: ['StockholdersEquity'], totalDebt: ['TotalDebt'], cash: ['CashCashEquivalentsAndShortTermInvestments', 'CashAndCashEquivalents'],
  depreciation: ['ReconciledDepreciation', 'DepreciationAndAmortization'], freeCashFlow: ['FreeCashFlow'], capex: ['CapitalExpenditure'], operatingCashFlow: ['OperatingCashFlow'],
  stockPay: ['StockBasedCompensation'], shares: ['OrdinarySharesNumber'],
}
const ACCOUNT_TYPES = [...new Set(Object.values(ACCOUNT_FIELDS).flat())]
// ours only, left out of the currency check so that stays the assistant's: profit without one-offs, as Yahoo works it out,
// and Yahoo's own multiples, which show when the share count doesn't belong to this price (value.ts shareCheck)
const EXTRA_FIELDS = { steadyProfit: 'NormalizedIncome', steadyEbitda: 'NormalizedEBITDA', yahooPb: 'PbRatio', yahooPs: 'PsRatio' }
// what the widgets use; the others are only asked for so the currency check sees the same figures
const SENT_FIELDS = ['sales', 'cogs', 'ebit', 'netIncome', 'currentAssets', 'equity', 'totalDebt', 'cash', 'depreciation', 'freeCashFlow', 'shares', 'totalAssets', 'currentLiabilities', 'longTermDebt', 'capex', 'operatingCashFlow']

/** The last four yearly accounts, oldest first, in the currency the company reports in. A figure Yahoo doesn't have is left out. */
export function normaliseAccounts(raw, symbol) {
  const rows = raw?.timeseries?.result ?? []
  const typeOf = (row) => String(row?.meta?.type?.[0] ?? '')
  const extras = new Set(Object.values(EXTRA_FIELDS).map((t) => `annual${t}`))
  // the odd figure comes labelled in another currency: only the main currency's are used
  const count = {}
  for (const row of rows) if (!extras.has(typeOf(row))) for (const v of row?.[typeOf(row)] ?? []) if (v?.currencyCode) count[v.currencyCode] = (count[v.currencyCode] ?? 0) + 1
  const currency = Object.entries(count).sort((x, y) => y[1] - x[1])[0]?.[0] ?? null
  const got = new Map()
  for (const row of rows)
    for (const v of row?.[typeOf(row)] ?? [])
      if (Number.isFinite(v?.reportedValue?.raw) && DAY.test(v.asOfDate) && (!v.currencyCode || v.currencyCode === currency)) {
        if (!got.has(v.asOfDate)) got.set(v.asOfDate, {})
        got.get(v.asOfDate)[typeOf(row).slice(6)] = v.reportedValue.raw
      }
  const years = [...got]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .filter(([, r]) => r.TotalAssets !== undefined || r.OperatingRevenue !== undefined)
    .map(([year, r]) => {
      const y = { year }
      for (const ours of SENT_FIELDS) {
        const n = ACCOUNT_FIELDS[ours].find((t) => r[t] !== undefined)
        if (n) y[ours] = r[n]
      }
      for (const [ours, t] of Object.entries(EXTRA_FIELDS)) if (r[t] !== undefined) y[ours] = r[t]
      return y
    })
  if (!years.length) throw new Upstream(`no yearly accounts for ${symbol}`, 404)
  if (Object.entries(count).some(([c, n]) => c !== currency && n > count[currency] / 4)) throw new Upstream(`the accounts of ${symbol} mix currencies, so they can't be used safely`, 404)
  return { currency, years: years.slice(-4) }
}

/** The close (not adjusted for dividends) on a day, or the last one in the week before it; null when there is none. */
export function closesOn(raw, days) {
  const r = raw?.chart?.result?.[0]
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: r?.meta?.exchangeTimezoneName ?? 'UTC' })
  const all = (r?.timestamp ?? []).map((t, i) => [local.format(new Date(t * 1000)), r.indicators?.quote?.[0]?.close?.[i]]).filter(([, c]) => typeof c === 'number' && c > 0)
  return days.map((d) => {
    const at = all.findLast(([x]) => x <= d)
    return at && Date.parse(d) - Date.parse(at[0]) <= 7 * 86400_000 ? round(at[1], 6) : null
  })
}

const fiveYears = (symbol) => cached(`years:${symbol}`, 3600, () => getJson(`${YAHOO}${encodeURIComponent(symbol)}?range=5y&interval=1d&events=div%2Csplit&includePrePost=false`))

/** Yearly accounts, with the share price and exchange rate at each year end so past multiples can be worked out. */
async function accounts(symbol) {
  const a = await cached(`accounts:${symbol}`, 6 * 3600, async () => {
    const types = [...ACCOUNT_TYPES, ...Object.values(EXTRA_FIELDS)].map((n) => `annual${n}`).join(',')
    return normaliseAccounts(await getJson(`${YAHOO_ACCOUNTS}${encodeURIComponent(symbol)}?symbol=${encodeURIComponent(symbol)}&type=${types}&period1=1400000000&period2=${Math.floor(Date.now() / 1000)}`), symbol)
  })
  // needed, not extra: without the price at each year end nothing shows whether the share count fits the price
  const past = await fiveYears(symbol)
  const r = past?.chart?.result?.[0]
  const priced = r?.meta?.currency ?? null
  const days = a.years.map((y) => y.year)
  const closes = closesOn(past, days)
  const same = priced === a.currency
  const rates = same || !/^[A-Z]{3}$/.test(priced ?? '') || !a.currency ? null : await fiveYears(`${a.currency}${priced}=X`)
  const fx = closesOn(rates, days)
  const last = days.at(-1)
  return {
    symbol,
    currency: a.currency,
    years: a.years.map((y, i) => ({ ...y, close: closes[i], fx: same ? 1 : fx[i] })),
    // a split after the accounts would make their share count wrong for today's price
    splits: Object.values(r?.events?.splits ?? {})
      .filter((s) => typeof s?.date === 'number' && s.numerator > 0 && s.denominator > 0)
      .map((s) => ({ date: new Date(s.date * 1000).toISOString().slice(0, 10), ratio: s.numerator / s.denominator }))
      .filter((s) => s.date > last),
    source: 'Yahoo Finance yearly accounts',
    asOf: new Date().toISOString(),
  }
}

// ---------- private companies: SEC Form D (money raised without a stock-market listing) ----------
// forms=D already returns D and D/A (amendments); "D,D/A" narrows it to amendments only (checked 10 Dec 2026)
const VEHICLE = /\b(series|llc|l\.l\.c|fund|spv|vc|capital|partners|lp|l\.p|ventures|investors|holdings|opportunit(y|ies)|a series of)\b/i
/** SEC full-text search hits → Form D rows; funds named after the company are marked as such. */
export function normaliseFormD(raw, q, now = Date.now()) {
  const hits = raw?.hits?.hits ?? []
  const rows = hits.slice(0, 25).map((h) => {
    const src = h?._source ?? {}
    const name = String(src.display_names?.[0] ?? '').replace(/\s*\(CIK \d+\)\s*$/, '').trim()
    const cik = String(src.ciks?.[0] ?? '').replace(/^0+/, '')
    const [acc, file] = String(h?._id ?? '').split(':')
    const url = cik && /^\d{10}-\d{2}-\d{6}$/.test(acc ?? '') ? `${SEC_WWW}Archives/edgar/data/${cik}/${acc.replace(/-/g, '')}/${acc}-index.htm` : null
    return { name, cik, date: src.file_date ?? null, form: src.form ?? null, location: src.biz_locations?.[0] ?? null, url, vehicle: VEHICLE.test(name.replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '')) }
  }).filter((r) => r.name && r.date).sort((a, b) => b.date.localeCompare(a.date))
  return { q, rows, total: raw?.hits?.total?.value ?? rows.length, source: 'SEC EDGAR full-text search, Form D', asOf: new Date(now).toISOString() }
}

async function formD(q) {
  return cached(`formd:${q}`, 6 * 3600, async () =>
    normaliseFormD(await getJson(`${SEC_EFTS}q=${encodeURIComponent(`"${q}"`)}&forms=D`, { ua: SEC_UA, ttl: 6 * 3600 }), q),
  )
}

// ---------- ticker / company search (Yahoo, forgives typos: "nvidea" finds NVDA) ----------
export function normaliseSearch(raw, now = Date.now()) {
  const results = (raw?.quotes ?? [])
    .filter((r) => SEARCH_KINDS.has(r?.quoteType) && typeof r.symbol === 'string' && SYMBOL.test(r.symbol))
    .slice(0, 8)
    .map((r) => ({ symbol: r.symbol, name: r.longname ?? r.shortname ?? null, exchange: r.exchDisp ?? r.exchange ?? null, type: r.quoteType }))
  return { results, source: 'Yahoo Finance search', asOf: new Date(now).toISOString() }
}

async function search(q) {
  return cached(`search:${q.toLowerCase()}`, 3600, async () =>
    normaliseSearch(await getJson(`${YAHOO_SEARCH}q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0&listsCount=0&enableFuzzyQuery=true`)),
  )
}

// ---------- FX (Frankfurter, ECB reference rates) ----------
async function fx(base, to, date) {
  const path = date === 'latest' ? 'latest' : date
  return cached(`fx:${base}:${to}:${path}`, date === 'latest' ? 3600 : 86400 * 30, async () => {
    const j = await getJson(`${FRANKFURTER}${path}?base=${base}&symbols=${to}`, { ttl: 3600 })
    const rate = j?.rates?.[to]
    if (!(typeof rate === 'number' && rate > 0)) throw new Upstream('no rate')
    // Frankfurter returns the last business day on/before the date asked: say which day it is.
    return { base, to, rate, date: j.date, asked: path, source: 'Frankfurter (ECB reference rate)' }
  })
}

/** Daily rates from a start date to today: [{date, rate}], business days only (weekends carry Friday). */
async function fxSeries(base, to, from, end = '') {
  return cached(`fxs:${base}:${to}:${from}:${end}`, 3600, async () => {
    const j = await getJson(`${FRANKFURTER}${from}..${end}?base=${base}&symbols=${to}`, { ttl: 3600 })
    const rates = Object.entries(j?.rates ?? {})
      .map(([date, r]) => ({ date, rate: r?.[to] }))
      .filter((x) => typeof x.rate === 'number' && x.rate > 0)
      .sort((a, b) => (a.date < b.date ? -1 : 1))
    if (!rates.length) throw new Upstream('no rates')
    return { base, to, rates, source: 'Frankfurter (ECB reference rates)' }
  })
}

// ---------- SEC EDGAR ----------
/**
 * Ticker -> CIK. First the list saved in the code (sec-tickers.js): www.sec.gov refuses Jarvis
 * (403, it wants a contact email in every request) while data.sec.gov still answers. Only a ticker
 * missing from that list (a new listing) asks www.sec.gov, and a refusal is said in plain words.
 */
async function cikFor(ticker) {
  const t = ticker.toUpperCase().replace(/\.US$/, '')
  const saved = SEC_TICKERS[t] ?? SEC_TICKERS[t.replace(/-/g, '.')] ?? SEC_TICKERS[t.replace(/\./g, '-')]
  if (saved) return { cik: String(saved).padStart(10, '0'), name: null }
  let all
  try {
    all = await cached('sec:tickers', 86400, () => getJson(`${SEC_WWW}files/company_tickers.json`, { ua: SEC_UA, ttl: 86400 }))
  } catch (e) {
    if (e instanceof Upstream && e.status !== 404) throw new Upstream(`${t} is not in Jarvis's saved SEC list (${SEC_TICKERS_DATE}) and SEC refused the live lookup; refresh the list with jobs/sec-tickers.mjs`)
    throw e
  }
  for (const k in all) if (all[k].ticker === t) return { cik: String(all[k].cik_str).padStart(10, '0'), name: all[k].title }
  return null
}

// Only the facts the stock page uses (companyfacts is many MB).
export const CONCEPTS = {
  'us-gaap': [
    'Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'SalesRevenueNet',
    'GrossProfit', 'OperatingIncomeLoss', 'NetIncomeLoss',
    'EarningsPerShareDiluted', 'EarningsPerShareBasic',
    'Assets', 'Liabilities', 'AssetsCurrent', 'LiabilitiesCurrent', 'StockholdersEquity',
    'CashAndCashEquivalentsAtCarryingValue', 'InventoryNet', 'LongTermDebtNoncurrent', 'LongTermDebt',
    'NetCashProvidedByUsedInOperatingActivities', 'PaymentsToAcquirePropertyPlantAndEquipment',
    'WeightedAverageNumberOfDilutedSharesOutstanding',
    'CostOfRevenue', 'CostOfGoodsAndServicesSold', 'CostOfGoodsSold', 'PaymentsToAcquireProductiveAssets', 'LongTermDebtAndCapitalLeaseObligations',
  ],
  dei: ['EntityCommonStockSharesOutstanding'],
}

export function slimFacts(raw) {
  const out = {}
  for (const [ns, list] of Object.entries(CONCEPTS)) {
    for (const c of list) {
      const units = raw?.facts?.[ns]?.[c]?.units
      if (!units) continue
      const [unit, rows] = Object.entries(units)[0]
      out[c] = {
        unit,
        rows: rows
          .filter((r) => /^(10-K|10-Q|20-F|40-F|10-K\/A|10-Q\/A)$/.test(r.form))
          .map((r) => ({ start: r.start ?? null, end: r.end, val: r.val, fy: r.fy, fp: r.fp, form: r.form, filed: r.filed, accn: r.accn })),
      }
    }
  }
  return out
}

const FORMS = /^(10-K|10-Q|8-K|20-F|6-K|4|S-1|DEF 14A|SC 13G|SC 13D|SC 13G\/A|SC 13D\/A|13F-HR)$/
export function slimFilings(sub, cik) {
  const r = sub?.filings?.recent
  if (!r) return []
  const out = []
  const n = Math.min(r.form?.length ?? 0, 400)
  for (let i = 0; i < n && out.length < 80; i++) {
    if (!FORMS.test(r.form[i])) continue
    const acc = r.accessionNumber[i].replace(/-/g, '')
    out.push({
      form: r.form[i],
      date: r.filingDate[i],
      report: r.reportDate?.[i] || null,
      desc: r.primaryDocDescription?.[i] || null,
      url: `${SEC_WWW}Archives/edgar/data/${Number(cik)}/${acc}/${r.primaryDocument[i]}`,
      xml: r.form[i] === '4' ? `${SEC_WWW}Archives/edgar/data/${Number(cik)}/${acc}/${String(r.primaryDocument[i]).replace(/^xsl[^/]+\//, '')}` : undefined,
    })
  }
  return out
}

async function company(ticker) {
  return cached(`sec:co:${ticker}`, 6 * 3600, async () => {
    const id = await cikFor(ticker)
    if (!id) throw new Upstream('not an SEC filer (non-US companies are not in EDGAR)', 404)
    const [facts, sub] = await Promise.all([
      getJson(`${SEC_DATA}api/xbrl/companyfacts/CIK${id.cik}.json`, { ua: SEC_UA, ttl: 6 * 3600 }),
      getJson(`${SEC_DATA}submissions/CIK${id.cik}.json`, { ua: SEC_UA, ttl: 3600 }),
    ])
    return {
      ticker: ticker.toUpperCase(),
      cik: id.cik,
      name: sub?.name ?? id.name,
      sic: sub?.sicDescription ?? null,
      fiscalYearEnd: sub?.fiscalYearEnd ?? null,
      facts: slimFacts(facts),
      filings: slimFilings(sub, id.cik),
      asOf: new Date().toISOString(),
      source: 'SEC EDGAR (XBRL company facts + submissions)',
    }
  })
}

// ---------- past results days (SEC 8-K, item 2.02 "results of operations") ----------
const EASTERN = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** The results reports in one list of SEC filings, with the New York day and time the SEC got each one. */
export function resultsReports(filings) {
  const out = []
  ;(filings?.form ?? []).forEach((form, i) => {
    const at = Date.parse(filings.acceptanceDateTime?.[i])
    if (form !== '8-K' || !String(filings.items?.[i] ?? '').split(',').includes('2.02') || Number.isNaN(at)) return
    const p = Object.fromEntries(EASTERN.formatToParts(at).map((x) => [x.type, x.value]))
    out.push({ date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` })
  })
  return out
}
/** Newest first; a second report within a few days (a correction, a late exhibit) is the same results. */
const oncePerResults = (all) => {
  const out = []
  for (const r of [...all].sort((a, b) => (`${a.date}${a.time}` < `${b.date}${b.time}` ? -1 : 1)))
    if (!out.length || Date.parse(r.date) - Date.parse(out.at(-1).date) > 5 * 86400_000) out.push(r)
  return out.reverse()
}
/** Enough for the eight the app shows, plus any too new to have a price after them. */
const RESULTS_WANTED = 10

async function results(ticker) {
  return cached(`sec:results:${ticker}`, 6 * 3600, async () => {
    const id = await cikFor(ticker)
    if (!id) throw new Upstream('not an SEC filer (non-US companies are not in EDGAR)', 404)
    const sub = await getJson(`${SEC_DATA}submissions/CIK${id.cik}.json`, { ua: SEC_UA, ttl: 3600 })
    let found = resultsReports(sub?.filings?.recent)
    // a bank files so much that its recent list covers only weeks: read a few older pages too
    const older = [...(sub?.filings?.files ?? [])].filter((f) => /^CIK\d{10}-submissions-\d+\.json$/.test(f?.name)).sort((a, b) => String(b.filingTo).localeCompare(String(a.filingTo)))
    for (const f of older.slice(0, 3)) {
      if (oncePerResults(found).length >= RESULTS_WANTED) break
      found = found.concat(resultsReports(await getJson(`${SEC_DATA}submissions/${f.name}`, { ua: SEC_UA, ttl: 6 * 3600 })))
    }
    return { ticker: ticker.toUpperCase(), reports: oncePerResults(found).slice(0, RESULTS_WANTED), asOf: new Date().toISOString(), source: 'SEC EDGAR 8-K results reports' }
  })
}

/** The company's last 15 Form 4 filings, 5 at a time. Filings SEC would not hand over are counted, not hidden. */
async function insiders(ticker) {
  const key = `sec:ins:${ticker}`
  const out = await cached(key, 6 * 3600, async () => {
    const co = await company(ticker)
    const form4 = co.filings.filter((f) => f.form === '4').slice(0, 15)
    const got = new Array(form4.length).fill(null)
    let next = 0
    const worker = async () => {
      while (next < form4.length) {
        const i = next++
        const f = form4[i]
        try {
          const r = readForm4(await getText(f.xml))
          got[i] = r.rows.map((t) => ({ ...t, group: r.group, filed: f.date, url: f.url }))
        } catch {
          /* counted below, never guessed */
        }
      }
    }
    await Promise.all(Array.from({ length: 5 }, worker))
    const unread = got.filter((g) => g === null).length
    if (unread && unread === form4.length) throw new Upstream('SEC refused the insider reports just now; try again later')
    return { ticker: co.ticker, cik: Number(co.cik), rows: got.flatMap((g) => g ?? []), read: form4.length - unread, unread, asOf: new Date().toISOString(), source: 'SEC EDGAR Form 4' }
  })
  if (out.unread) memo.delete(key) // incomplete: ask again next time
  return out
}

// ---------- router ----------
const json = (body, status = 200, maxAge = 30) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': status === 200 ? `private, max-age=${maxAge}` : 'no-store' },
  })

export async function handle(request) {
  const url = new URL(request.url)
  const path = url.pathname.replace(/^\/api/, '')
  const p = (k) => url.searchParams.get(k) ?? ''
  try {
    if (path === '/chart') {
      const s = p('s')
      const range = p('range') || '1d'
      if (!SYMBOL.test(s) || !(range in RANGES)) return json({ error: 'bad symbol or range' }, 400)
      return json(await chart(s, range), 200, range === '1d' ? 30 : 300)
    }
    if (path === '/quotes') {
      const list = p('s').split(',').filter(Boolean).slice(0, 40)
      if (!list.length || !list.every((s) => SYMBOL.test(s))) return json({ error: 'bad symbols' }, 400)
      const out = {}
      await Promise.all(
        list.map(async (s) => {
          try {
            const c = await chart(s, '1d')
            out[s] = { ...c.quote, spark: c.points.map((x) => [x.t, x.c]) }
          } catch (e) {
            out[s] = { error: e.message }
          }
        }),
      )
      return json(out)
    }
    if (path === '/dividends') {
      const s = p('s')
      if (!SYMBOL.test(s)) return json({ error: 'bad symbol' }, 400)
      return json(await dividends(s), 200, 6 * 3600)
    }
    if (path === '/history') {
      const s = p('s')
      if (!SYMBOL.test(s)) return json({ error: 'bad symbol' }, 400)
      const [from, to] = [p('from'), p('to')]
      // a crash test asks for set dates: at most 3 years of them
      const dated = from || to
      if (dated && !(isDay(from) && isDay(to) && from >= '1990-01-01' && to > from && Date.parse(to) - Date.parse(from) <= 1100 * 86400_000)) return json({ error: 'bad dates' }, 400)
      return json(await history(s, dated ? { from, to } : null), 200, 3600)
    }
    if (path === '/accounts') {
      const s = p('s')
      if (!SYMBOL.test(s)) return json({ error: 'bad symbol' }, 400)
      return json(await accounts(s), 200, 3600)
    }
    if (path === '/search') {
      const q = p('q').trim()
      if (!SEARCH_TEXT.test(q)) return json({ error: 'bad search text' }, 400)
      return json(await search(q), 200, 3600)
    }
    if (path === '/fx') {
      const base = p('base').toUpperCase()
      const to = p('to').toUpperCase()
      const date = p('date') || 'latest'
      if (!/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(to) || !(date === 'latest' || /^\d{4}-\d{2}-\d{2}$/.test(date)))
        return json({ error: 'bad fx query' }, 400)
      if (base === to) return json({ base, to, rate: 1, date, asked: date, source: 'same currency' })
      return json(await fx(base, to, date), 200, 3600)
    }
    if (path === '/fxseries') {
      const base = p('base').toUpperCase()
      const to = p('to').toUpperCase()
      const from = p('from')
      const end = p('end')
      if (!/^[A-Z]{3}$/.test(base) || !/^[A-Z]{3}$/.test(to) || !DAY.test(from) || (end && !DAY.test(end))) return json({ error: 'bad fx query' }, 400)
      return json(await fxSeries(base, to, from, end), 200, 3600)
    }
    if (path === '/map/live') {
      const layer = p('layer')
      const src = MAP_LIVE[layer]
      if (!src) return json({ error: 'unknown layer' }, 400)
      const body = await cached(`map:${layer}`, 60, async () => {
        const j = await getJson(src.url, { ttl: 60 })
        // aircraft: only the fields the map shows (smaller, and nothing unexpected passes through)
        if (layer === 'mil') return { now: j?.now ?? Date.now(), ac: (j?.ac ?? []).slice(0, 600).map((a) => Object.fromEntries(AC_FIELDS.filter((k) => k in a).map((k) => [k, a[k]]))) }
        return { type: 'FeatureCollection', features: (j?.features ?? []).slice(0, 1500) }
      })
      return json({ ...body, asOf: new Date().toISOString(), source: src.source }, 200, 60)
    }
    if (path === '/house/fd') {
      // US House financial-disclosure index for one year (a small ZIP holding an XML list).
      // Passed through as bytes: the app unzips and reads it, so the Worker does no heavy work.
      const year = Number(p('year'))
      if (!(year >= 2012 && year <= new Date().getUTCFullYear())) return json({ error: 'bad year' }, 400)
      const res = await fetch(`${HOUSE}${year}FD.zip`)
      if (!res.ok) return json({ error: `upstream ${res.status}` }, 502)
      return new Response(res.body, { headers: { 'Content-Type': 'application/zip', 'Cache-Control': 'private, max-age=3600', 'X-Source': 'US House Clerk financial disclosures' } })
    }
    if (path === '/sec/company') {
      const t = p('ticker')
      if (!/^[A-Za-z.-]{1,10}$/.test(t)) return json({ error: 'bad ticker' }, 400)
      return json(await company(t), 200, 3600)
    }
    if (path === '/sec/formd') {
      const q = p('q').trim()
      if (!SEARCH_TEXT.test(q) || q.length < 3) return json({ error: 'bad company name' }, 400)
      return json(await formD(q), 200, 6 * 3600)
    }
    if (path === '/sec/results') {
      const t = p('ticker')
      if (!/^[A-Za-z.-]{1,10}$/.test(t)) return json({ error: 'bad ticker' }, 400)
      return json(await results(t), 200, 3600)
    }
    if (path === '/sec/insiders') {
      const t = p('ticker')
      if (!/^[A-Za-z.-]{1,10}$/.test(t)) return json({ error: 'bad ticker' }, 400)
      const r = await insiders(t)
      return json(r, 200, r.unread ? 60 : 3600)
    }
    return json({ error: 'unknown route' }, 404)
  } catch (e) {
    const status = e instanceof Upstream ? e.status : 502
    return json({ error: e.message ?? 'failed' }, status)
  }
}
