// Fetch what a "value" widget needs (yearly accounts, live prices, exchange rates, dividends) through the app's own
// calls and hand it to finance/value.ts. Accounts are kept on this device, so a failed refresh shows the last ones, marked stale.
import { useEffect } from 'react'
import { apiData, fetchApi, peekApi, useApiTick, useQuotes } from '../../lib/live'
import type { Quote } from '../../lib/market'
import { companyNow, inputsOf, mismatch, refusal, type Accounts, type Compared, type Input } from '../value'
import type { SettingsOf } from './core'

const HOUR = 3600_000
const accountsUrl = (s: string) => `/api/accounts?s=${encodeURIComponent(s)}`
const dividendsUrl = (s: string) => `/api/dividends?s=${encodeURIComponent(s)}`

export interface Sources {
  api: <T>(url: string) => { data: T | null; error: string | null; stale: boolean }
  quote: (symbol: string) => { quote: Quote | null; error: string | null }
}
interface Company {
  accounts: Accounts
  quote: Quote
  /** the price's currency for one unit of the reporting one; null = not here */
  fx: number | null
  fxWhy: string | null
  dividends: number | null
}
export interface Rival {
  symbol: string
  company: Compared | null
  why: string | null
}
export interface ValueAnswer {
  /** why there is nothing to show; 'loading' while waiting */
  why: string | null
  /** a cash-flow value would mislead for this company: says why and what to use instead */
  refused: string | null
  company: Company | null
  inputs: Input[]
  rivals: Rival[]
  /** the oldest price or rate in it */
  asOf: string | null
  stale: boolean
}

const tooOld = (error: string) => (error === 'unknown route' ? 'the price service is older than this app: try again after its next update' : error)

/** The rate a company needs, once its accounts and price are both here: "USDAUD=X"; null = one currency, or not known yet. */
export function rateFor(symbol: string, from: Sources): string | null {
  const a = from.api<Accounts>(accountsUrl(symbol)).data
  const q = from.quote(symbol).quote
  return a?.currency && q && a.currency !== q.currency && /^[A-Z]{3}$/.test(q.currency ?? '') ? `${a.currency}${q.currency}=X` : null
}

/** One company's figures, or why they aren't here. */
function company(symbol: string, from: Sources, seen: { asOf: string[]; stale: boolean }): Company | { why: string } {
  const a = from.api<Accounts>(accountsUrl(symbol))
  const q = from.quote(symbol)
  if (!a.data) return { why: a.error ? tooOld(a.error) : 'loading' }
  if (!q.quote) return { why: q.error ?? 'loading' }
  const live = { price: q.quote.price, currency: q.quote.currency ?? null }
  const bad = mismatch(a.data, live)
  if (bad) return { why: bad }
  seen.asOf.push(q.quote.asOf)
  seen.stale ||= a.stale || !!q.quote.stale
  const pair = rateFor(symbol, from)
  const rate = pair ? from.quote(pair) : null
  if (rate?.quote) {
    seen.asOf.push(rate.quote.asOf)
    seen.stale ||= !!rate.quote.stale
  }
  const d = from.api<{ trailing12: number | null; currency: string | null }>(dividendsUrl(symbol)).data
  return {
    accounts: a.data,
    quote: q.quote,
    fx: pair ? rate?.quote?.price ?? null : 1,
    fxWhy: pair && !rate?.quote ? rate?.error ?? 'loading' : null,
    dividends: d && d.currency === q.quote.currency ? d.trailing12 : null,
  }
}

export function workOut(s: SettingsOf['value'], from: Sources): ValueAnswer {
  const none = { why: null, refused: null, company: null, inputs: [], rivals: [], asOf: null, stale: false }
  const seen = { asOf: [] as string[], stale: false }
  const c = company(s.symbol, from, seen)
  if ('why' in c) return { ...none, why: c.why }
  const refused = s.measure === 'multiples' ? null : refusal(c.accounts)
  if (refused) return { ...none, refused, company: c }
  // never a sum that mixes two currencies: no rate, no value
  if (c.fx === null && s.fx === undefined) return { ...none, why: c.fxWhy === 'loading' ? 'loading' : `no exchange rate for ${c.accounts.currency} to ${c.quote.currency} (${c.fxWhy})` }
  const inputs = inputsOf(s, c.accounts, { price: c.quote.price, currency: c.quote.currency ?? null }, c.fx)
  const rivals = (s.rivals ?? []).map((symbol): Rival => {
    const r = company(symbol, from, seen)
    if ('why' in r) return { symbol, company: null, why: r.why }
    if (r.fx === null) return { symbol, company: null, why: r.fxWhy === 'loading' ? 'loading' : 'no exchange rate' }
    return { symbol, company: companyNow(r.accounts, { price: r.quote.price, currency: r.quote.currency ?? null }, r.fx, r.dividends), why: null }
  })
  return { why: null, refused: null, company: c, inputs, rivals, asOf: seen.asOf.sort()[0] ?? null, stale: seen.stale }
}

const api: Sources['api'] = <T,>(url: string) => {
  const a = peekApi(url)
  return { data: apiData<T>(url), error: a?.error ?? null, stale: !!a?.stale }
}

export function useValue(s: SettingsOf['value']): ValueAnswer {
  const symbols = [s.symbol, ...(s.rivals ?? [])]
  const prices = useQuotes(symbols)
  useApiTick()
  const of = (all: typeof prices) => (x: string) => all[x] ?? { quote: null, error: null }
  const rates = useQuotes([...new Set(symbols.flatMap((x) => rateFor(x, { api, quote: of(prices) }) ?? []))].sort())
  const urls = symbols.flatMap((x) => (s.measure === 'multiples' ? [accountsUrl(x), dividendsUrl(x)] : [accountsUrl(x)])).join(' ')
  useEffect(() => {
    const run = () => urls.split(' ').forEach((u) => void fetchApi(u, 6 * HOUR))
    run()
    const t = window.setInterval(() => document.visibilityState === 'visible' && run(), HOUR / 4)
    return () => window.clearInterval(t)
  }, [urls])
  return workOut(s, { api, quote: (x) => (x.endsWith('=X') && rates[x] ? rates[x] : of(prices)(x)) })
}
