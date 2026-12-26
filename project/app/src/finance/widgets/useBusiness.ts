// Fetch what a "business" widget needs (yearly accounts, insiders' trades) through the app's own calls. US companies
// come from the SEC, which goes back much further; everyone else, and any the SEC can't give, from Yahoo (four years).
import { useEffect } from 'react'
import { apiData, fetchApi, peekApi, useApiTick } from '../../lib/live'
import { fromSec, fromYahoo, type Business } from '../business'
import type { Company } from '../fundamentals'
import { feedFile } from '../feedFile'
import type { InvestorFile } from '../investors'
import { isUSListing } from '../stockResearch'
import type { Accounts } from '../value'
import type { SettingsOf } from './core'
import type { Sources } from './useValue'

const HOUR = 3600_000
const secUrl = (s: string) => `/api/sec/company?ticker=${encodeURIComponent(s)}`
const yahooUrl = (s: string) => `/api/accounts?s=${encodeURIComponent(s)}`
export const insidersUrl = (s: string) => `/api/sec/insiders?ticker=${encodeURIComponent(s)}`

type Api = Sources['api']
export interface Loaded {
  symbol: string
  business: Business | null
  /** why there is nothing; 'loading' while waiting */
  why: string | null
  /** why it is Yahoo's few years and not the SEC's many */
  note: string | null
  stale: boolean
}

export function loadBusiness(symbol: string, api: Api, today = Date.now()): Loaded {
  const none = { symbol, business: null, note: null, stale: false }
  let note: string | null = null
  if (isUSListing(symbol)) {
    const sec = api<Company>(secUrl(symbol))
    if (!sec.data && !sec.error) return { ...none, why: 'loading' }
    const business = sec.data && fromSec(sec.data, today)
    if (business) return { ...none, business, why: null, stale: sec.stale }
    note = sec.data ? 'The SEC has no recent yearly accounts for it in a readable form.' : `The SEC gave no accounts (${sec.error}).`
  }
  const y = api<Accounts>(yahooUrl(symbol))
  if (!y.data) return { ...none, note, why: y.error ? (y.error === 'unknown route' ? 'the price service is older than this app: try again after its next update' : y.error) : 'loading' }
  return { symbol, business: fromYahoo(y.data), why: null, note, stale: y.stale }
}

/** The addresses to ask for, given what has answered so far: Yahoo only once the SEC can't serve. */
export function accountUrls(symbol: string, api: Api, today = Date.now()): string[] {
  if (!isUSListing(symbol)) return [yahooUrl(symbol)]
  const sec = api<Company>(secUrl(symbol))
  const gave = sec.data && fromSec(sec.data, today)
  return gave || (!sec.data && !sec.error) ? [secUrl(symbol)] : [secUrl(symbol), yahooUrl(symbol)]
}

const api: Api = <T,>(url: string) => {
  const a = peekApi(url)
  return { data: apiData<T>(url), error: a?.error ?? null, stale: !!a?.stale }
}

function useFetched(urls: string) {
  useApiTick()
  useEffect(() => {
    if (!urls) return
    const run = () => urls.split(' ').forEach((u) => void fetchApi(u, 6 * HOUR))
    run()
    const t = window.setInterval(() => document.visibilityState === 'visible' && run(), HOUR / 4)
    return () => window.clearInterval(t)
  }, [urls])
}

/** The company, then its rivals. */
export function useBusiness(s: SettingsOf['business']): Loaded[] {
  const symbols = [s.symbol, ...(s.rivals ?? [])]
  useApiTick()
  useFetched(symbols.flatMap((x) => accountUrls(x, api)).join(' '))
  return symbols.map((x) => loadBusiness(x, api))
}

export function useInsiderReports(symbol: string) {
  const url = isUSListing(symbol) ? insidersUrl(symbol) : ''
  useFetched(url)
  return url ? api<InsiderReports>(url) : null
}
export interface InsiderReports {
  rows: import('../insiders').LiveRow[]
  read?: number
  unread?: number
  asOf: string
}

/** The big investors' file the research job writes: built from his holdings and watchlist, so only his copy asks. */
export const useFunds = feedFile<InvestorFile>('research/investors.json', 'jarvis.investors.v1', 'big investors').use
